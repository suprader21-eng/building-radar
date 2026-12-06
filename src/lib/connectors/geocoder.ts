/**
 * Géocodage via la Géoplateforme (BAN) : unitaire (recherche d'adresse) et en lot (CSV).
 * Repli : centroïde de parcelle via API Carto Cadastre.
 */
import Papa from "papaparse";
import type { Feature, FeatureCollection } from "geojson";
import { sql } from "@/lib/server/db";
import { fetchJson, fetchWithRetry } from "@/lib/http";
import { markSourceSync } from "./store";
import { chunk, type SyncContext } from "./types";

export const GEOCODER = "https://data.geopf.fr/geocodage";
export const APICARTO = "https://apicarto.ign.fr/api/cadastre";

export interface GeocodeHit {
  label: string;
  score: number;
  lon: number;
  lat: number;
  type: string;
  banId: string | null;
  citycode: string | null;
  postcode: string | null;
  city: string | null;
}

export async function searchAddress(q: string, opts: { limit?: number; type?: string; citycode?: string } = {}): Promise<GeocodeHit[]> {
  const params = new URLSearchParams({ q, limit: String(opts.limit ?? 5) });
  if (opts.type) params.set("type", opts.type);
  if (opts.citycode) params.set("citycode", opts.citycode);
  const data = await fetchJson<{ features: { geometry: { coordinates: [number, number] }; properties: Record<string, unknown> }[] }>(
    `${GEOCODER}/search?${params}`,
    { timeoutMs: 15_000, retries: 2 },
  );
  return data.features.map((f) => ({
    label: String(f.properties.label),
    score: Number(f.properties.score),
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
    type: String(f.properties.type),
    banId: (f.properties.id as string) ?? null,
    citycode: (f.properties.citycode as string) ?? null,
    postcode: (f.properties.postcode as string) ?? null,
    city: (f.properties.city as string) ?? null,
  }));
}

interface CsvGeocodeResult {
  rid: string;
  longitude: string;
  latitude: string;
  result_score: string;
  result_label: string;
  result_type: string;
  result_id: string;
}

/** Géocode en lot les autorisations d'urbanisme non localisées. */
export async function geocodeUrbanPlanning(communeCodes: string[], ctx: Pick<SyncContext, "log">) {
  const pending = await sql<{ id: string; address: string | null; commune_code: string; parcel_refs: string[] }[]>`
    select id, address, commune_code, parcel_refs from urban_planning_records
     where commune_code = any(${communeCodes}) and geocoded_at is null`;
  if (!pending.length) return { geocoded: 0, viaParcel: 0, failed: 0 };
  let geocoded = 0;
  let viaParcel = 0;
  const lowQuality: { id: string; address: string | null; commune_code: string; parcel_refs: string[] }[] = [];
  try {
    for (const batch of chunk(pending.filter((p) => p.address), 2000)) {
      // Adresse sans code postal/ville : le citycode contraint la recherche
      const csv = Papa.unparse(batch.map((p) => ({ rid: p.id, adresse: p.address!.split(",")[0], citycode: p.commune_code })));
      const form = new FormData();
      form.append("data", new Blob([csv], { type: "text/csv" }), "batch.csv");
      form.append("columns", "adresse");
      form.append("citycode", "citycode");
      const res = await fetchWithRetry(`${GEOCODER}/search/csv`, { method: "POST", body: form, timeoutMs: 180_000 });
      const parsed = Papa.parse<CsvGeocodeResult>(await res.text(), { header: true, skipEmptyLines: true });
      const updates: { id: string; lon: number; lat: number; score: number; label: string; ban: string | null }[] = [];
      for (const r of parsed.data) {
        const score = Number(r.result_score);
        // On n'accepte que des résultats au numéro ou à la voie avec un score suffisant
        if (r.longitude && score >= 0.6 && (r.result_type === "housenumber" || r.result_type === "street")) {
          updates.push({ id: r.rid, lon: Number(r.longitude), lat: Number(r.latitude), score, label: r.result_label, ban: r.result_type === "housenumber" ? r.result_id : null });
        } else {
          const p = batch.find((b) => b.id === r.rid);
          if (p) lowQuality.push(p);
        }
      }
      if (updates.length) {
        await sql`
          update urban_planning_records u set location = st_setsrid(st_makepoint(x.lon, x.lat), 4326), geocode_score = x.score,
                 geocode_label = x.label, ban_id = x.ban, geocoded_at = now()
            from jsonb_to_recordset(${sql.json(updates as never)}) as x(id uuid, lon float8, lat float8, score numeric, label text, ban text)
           where u.id = x.id`;
        geocoded += updates.length;
      }
    }
    await markSourceSync("geoplateforme_geocodage", { ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    ctx.log("warn", `Géocodage BAN interrompu : ${msg}`);
    await markSourceSync("geoplateforme_geocodage", { ok: false, error: msg });
  }
  // Repli parcelle cadastrale (API Carto) pour les adresses absentes ou mal géocodées
  const fallback = [...pending.filter((p) => !p.address), ...lowQuality].filter((p) => p.parcel_refs.length).slice(0, 300);
  let parcelErrors = 0;
  let parcelLastError: string | undefined;
  for (const p of fallback) {
    try {
      const pt = await parcelCentroid(p.parcel_refs[0]);
      if (pt) {
        await sql`update urban_planning_records set location = st_setsrid(st_makepoint(${pt[0]}, ${pt[1]}), 4326),
                    geocode_score = null, geocode_label = ${"Centroïde parcelle " + p.parcel_refs[0]}, geocoded_at = now()
                  where id = ${p.id}`;
        viaParcel++;
      }
    } catch (e) {
      // Erreur réseau / service (une parcelle introuvable renvoie null, pas une exception)
      parcelErrors++;
      parcelLastError = e instanceof Error ? e.message : String(e);
    }
  }
  if (fallback.length) await markSourceSync("apicarto_cadastre", { ok: parcelErrors < fallback.length, error: parcelErrors ? `${parcelErrors} appel(s) en échec : ${parcelLastError}` : undefined });
  // Les autres sont marqués comme traités (non localisés) pour ne pas être retentés à chaque synchronisation
  await sql`update urban_planning_records set geocoded_at = now() where commune_code = any(${communeCodes}) and geocoded_at is null`;
  const failed = pending.length - geocoded - viaParcel;
  ctx.log("info", `Géocodage : ${geocoded} via BAN, ${viaParcel} via parcelle, ${failed} non localisés`);
  return { geocoded, viaParcel, failed };
}

/**
 * Géocodage en lot d'adresses complètes (CSV Géoplateforme). Ne retient que les résultats
 * au numéro ou à la voie, de score suffisant et dans le code postal attendu.
 */
export async function geocodeBatch(items: { id: string; address: string; postcode: string | null }[]): Promise<Map<string, { citycode: string; lon: number; lat: number }>> {
  const out = new Map<string, { citycode: string; lon: number; lat: number }>();
  if (!items.length) return out;
  const csv = Papa.unparse(items.map((i) => ({ rid: i.id, adresse: i.address, postcode: i.postcode ?? "" })));
  const form = new FormData();
  form.append("data", new Blob([csv], { type: "text/csv" }), "batch.csv");
  form.append("columns", "adresse");
  form.append("postcode", "postcode");
  const res = await fetchWithRetry(`${GEOCODER}/search/csv`, { method: "POST", body: form, timeoutMs: 180_000 });
  const parsed = Papa.parse<CsvGeocodeResult & { result_citycode: string }>(await res.text(), { header: true, skipEmptyLines: true });
  for (const r of parsed.data) {
    const score = Number(r.result_score);
    if (r.longitude && r.result_citycode && score >= 0.5 && (r.result_type === "housenumber" || r.result_type === "street" || r.result_type === "locality")) {
      out.set(r.rid, { citycode: r.result_citycode, lon: Number(r.longitude), lat: Number(r.latitude) });
    }
  }
  await markSourceSync("geoplateforme_geocodage", { ok: true });
  return out;
}

/** Découpe un identifiant de parcelle 14 caractères pour API Carto. */
export function splitParcelId(id: string) {
  return { code_insee: id.slice(0, 5), com_abs: id.slice(5, 8), section: id.slice(8, 10), numero: id.slice(10, 14) };
}

export async function parcelGeometry(id: string): Promise<Feature | null> {
  const p = splitParcelId(id);
  const params = new URLSearchParams({ code_insee: p.code_insee, section: p.section, numero: p.numero });
  if (p.com_abs !== "000") params.set("com_abs", p.com_abs);
  const fc = await fetchJson<FeatureCollection>(`${APICARTO}/parcelle?${params}`, { timeoutMs: 20_000, retries: 2 });
  return fc.features[0] ?? null;
}

export async function parcelCentroid(id: string): Promise<[number, number] | null> {
  const f = await parcelGeometry(id);
  if (!f) return null;
  const r = await sql<{ x: number; y: number }[]>`
    select st_x(c) as x, st_y(c) as y from (select st_pointonsurface(st_setsrid(st_geomfromgeojson(${JSON.stringify(f.geometry)}), 4326)) c) s`;
  return r[0] ? [r[0].x, r[0].y] : null;
}

/**
 * Connecteur DPE Logements existants (ADEME) — API data-fair.
 * Un DPE récent est un signal indirect (vente / location / travaux probables), jamais une preuve.
 */
import { sql } from "@/lib/server/db";
import { fetchJson } from "@/lib/http";
import { addressKey } from "@/lib/geo/address";
import { upsertRawRecords, markSourceSync } from "./store";
import { chunk, emptyStats, monthsAgo, type Connector, type ConnectorStats, type SyncContext } from "./types";

export const DPE_API = "https://data.ademe.fr/data-fair/api/v1/datasets/dpe03existant/lines";
const FIELDS = [
  "numero_dpe", "date_etablissement_dpe", "etiquette_dpe", "etiquette_ges", "type_batiment", "annee_construction",
  "periode_construction", "surface_habitable_logement", "type_energie_principale_chauffage", "type_installation_chauffage",
  "adresse_ban", "code_postal_ban", "code_insee_ban", "identifiant_ban", "score_ban", "numero_voie_ban", "nom_rue_ban",
  "_geopoint", "numero_dpe_remplace",
];
const MAX_PER_RUN = 60_000;

export type DpeLine = Record<string, string | number | null | undefined>;

export interface DiagnosticInput {
  externalId: string;
  date: string;
  energyLabel: string | null;
  ghgLabel: string | null;
  buildingType: string | null;
  constructionYear: number | null;
  constructionPeriod: string | null;
  livingArea: number | null;
  heatingEnergy: string | null;
  heatingSystem: string | null;
  address: string | null;
  postalCode: string | null;
  banId: string | null;
  banScore: number | null;
  streetNumber: string | null;
  streetName: string | null;
  communeCode: string;
  lon: number | null;
  lat: number | null;
}

const s = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const nb = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** Fonction pure : ligne API → enregistrement normalisé. */
export function normalizeDpe(line: DpeLine): DiagnosticInput | null {
  const id = s(line.numero_dpe);
  const date = s(line.date_etablissement_dpe);
  const insee = s(line.code_insee_ban);
  if (!id || !date || !insee) return null;
  let lon: number | null = null;
  let lat: number | null = null;
  const gp = s(line._geopoint);
  if (gp) {
    const [la, lo] = gp.split(",").map(Number);
    if (Number.isFinite(la) && Number.isFinite(lo)) {
      lat = la;
      lon = lo;
    }
  }
  const year = nb(line.annee_construction);
  return {
    externalId: id,
    date,
    energyLabel: s(line.etiquette_dpe),
    ghgLabel: s(line.etiquette_ges),
    buildingType: s(line.type_batiment),
    constructionYear: year && year > 1000 && year <= new Date().getFullYear() ? year : null,
    constructionPeriod: s(line.periode_construction),
    livingArea: nb(line.surface_habitable_logement),
    heatingEnergy: s(line.type_energie_principale_chauffage),
    heatingSystem: s(line.type_installation_chauffage),
    address: s(line.adresse_ban),
    postalCode: s(line.code_postal_ban),
    banId: s(line.identifiant_ban),
    banScore: nb(line.score_ban),
    streetNumber: s(line.numero_voie_ban),
    streetName: s(line.nom_rue_ban),
    communeCode: insee,
    lon,
    lat,
  };
}

export async function storeDiagnostics(items: DiagnosticInput[], rawIds: Map<string, number>, changed: Set<string>) {
  for (const batch of chunk(items.filter((i) => changed.has(i.externalId)), 1000)) {
    const payload = batch.map((d) => ({
      external_id: d.externalId, raw_record_id: rawIds.get(d.externalId) ?? null, diagnostic_date: d.date, energy_label: d.energyLabel,
      ghg_label: d.ghgLabel, building_type: d.buildingType, construction_year: d.constructionYear, construction_period: d.constructionPeriod,
      living_area: d.livingArea, heating_energy: d.heatingEnergy, heating_system: d.heatingSystem, address: d.address,
      postal_code: d.postalCode, ban_id: d.banId, commune_code: d.communeCode,
      address_key: addressKey(d.communeCode, d.streetNumber, d.streetName),
      // un géocodage BAN de faible confiance n'est pas utilisé pour localiser le bien
      lon: (d.banScore ?? 1) >= 0.5 ? d.lon : null, lat: (d.banScore ?? 1) >= 0.5 ? d.lat : null,
    }));
    await sql`
      insert into energy_diagnostics (source_id, external_id, raw_record_id, diagnostic_date, energy_label, ghg_label, building_type,
        construction_year, construction_period, living_area, heating_energy, heating_system, address, postal_code, ban_id, commune_code, location, address_key)
      select 'ademe_dpe', external_id, raw_record_id, diagnostic_date, energy_label, ghg_label, building_type, construction_year,
        construction_period, living_area, heating_energy, heating_system, address, postal_code, ban_id, commune_code,
        case when lon is not null and lat is not null then st_setsrid(st_makepoint(lon, lat), 4326) end, address_key
      from jsonb_to_recordset(${sql.json(payload as never)}) as t(external_id text, raw_record_id bigint, diagnostic_date date,
        energy_label text, ghg_label text, building_type text, construction_year int, construction_period text, living_area numeric,
        heating_energy text, heating_system text, address text, postal_code text, ban_id text, commune_code text, lon float8, lat float8, address_key text)
      on conflict (source_id, external_id) do update set
        raw_record_id = excluded.raw_record_id, diagnostic_date = excluded.diagnostic_date, energy_label = excluded.energy_label,
        ghg_label = excluded.ghg_label, building_type = excluded.building_type, construction_year = excluded.construction_year,
        construction_period = excluded.construction_period, living_area = excluded.living_area, heating_energy = excluded.heating_energy,
        heating_system = excluded.heating_system, address = excluded.address, postal_code = excluded.postal_code, ban_id = excluded.ban_id,
        location = excluded.location, address_key = excluded.address_key`;
  }
}

export const dpeConnector: Connector = {
  id: "ademe_dpe",
  label: "DPE ADEME (diagnostics énergétiques)",
  async run(ctx: SyncContext): Promise<ConnectorStats> {
    const stats = emptyStats();
    const since = monthsAgo(ctx.now, ctx.dpeLookbackMonths);
    try {
      const items: DiagnosticInput[] = [];
      for (const group of chunk(ctx.communes.map((c) => c.code), 20)) {
        let url: string | null =
          `${DPE_API}?size=2500&code_insee_ban_in=${group.join(",")}&date_etablissement_dpe_gte=${since}` +
          `&select=${FIELDS.join(",")}&sort=-date_etablissement_dpe`;
        while (url && items.length < MAX_PER_RUN) {
          const page: { total: number; next?: string; results: DpeLine[] } = await fetchJson(url, { timeoutMs: 120_000 });
          for (const l of page.results) {
            const d = normalizeDpe(l);
            if (d) items.push(d);
          }
          url = page.results.length ? page.next ?? null : null;
        }
      }
      if (items.length >= MAX_PER_RUN) ctx.log("warn", `DPE : plafond de ${MAX_PER_RUN} diagnostics atteint, réduire la fenêtre ou la zone`);
      stats.fetched = items.length;
      const rawRes = await upsertRawRecords("ademe_dpe", items.map((d) => ({ externalId: d.externalId, data: d })));
      stats.inserted = rawRes.inserted;
      stats.updated = rawRes.updated;
      stats.unchanged = rawRes.unchanged;
      await storeDiagnostics(items, rawRes.ids, rawRes.changed);
      ctx.log("info", `DPE : ${items.length} diagnostics depuis ${since}`);
      await markSourceSync("ademe_dpe", { ok: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      stats.errors.push(msg);
      ctx.log("error", `DPE : ${msg}`);
      await markSourceSync("ademe_dpe", { ok: false, error: msg });
    }
    return stats;
  },
};

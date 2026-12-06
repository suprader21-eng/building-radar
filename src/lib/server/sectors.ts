/**
 * Création / résolution d'un secteur géographique : la zone est convertie en liste de communes
 * (périmètre de collecte) et, pour les modes rayon et polygone, en géométrie effective (filtre fin).
 */
import { z } from "zod";
import { sql } from "./db";
import { HttpError } from "./api";

export const MAX_COMMUNES = 120;

export const alertConfigSchema = z.object({
  enabled: z.boolean(),
  minScore: z.number().int().min(0).max(100),
  events: z.array(z.enum(["new_opportunity", "high_score", "new_permit", "new_dp", "new_construction", "new_sale", "multi_units", "status_change", "score_up"])),
});

export const sectorFiltersSchema = z.object({
  permitsLookbackMonths: z.number().int().min(6).max(60).optional(),
  transactionsLookbackMonths: z.number().int().min(6).max(60).optional(),
  dpeLookbackMonths: z.number().int().min(3).max(36).optional(),
  businessesLookbackMonths: z.number().int().min(1).max(24).optional(),
});

const point = z.object({ lon: z.number().min(-180).max(180), lat: z.number().min(-90).max(90), label: z.string().max(300).optional() });
const polygon = z.object({ type: z.literal("Polygon"), coordinates: z.array(z.array(z.tuple([z.number(), z.number()])).min(4)).min(1) });

export const sectorInputSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("communes"), communeCodes: z.array(z.string().regex(/^[0-9AB]{5}$/)).min(1).max(MAX_COMMUNES) }),
  z.object({ mode: z.literal("department"), departmentCode: z.string().regex(/^(\d{2,3}|2A|2B)$/) }),
  z.object({ mode: z.literal("postal_codes"), postalCodes: z.array(z.string().regex(/^\d{5}$/)).min(1).max(40) }),
  z.object({ mode: z.literal("radius"), center: point, radiusKm: z.number().min(0.5).max(50) }),
  z.object({ mode: z.literal("polygon"), polygon }),
]);
export type SectorInput = z.infer<typeof sectorInputSchema>;

export interface ResolvedZone {
  communeCodes: string[];
  departmentCode: string | null;
  postalCodes: string[];
  center: { lon: number; lat: number } | null;
  centerLabel: string | null;
  radiusM: number | null;
  geometry: string | null; // GeoJSON
}

export async function resolveZone(input: SectorInput): Promise<ResolvedZone> {
  const base: ResolvedZone = { communeCodes: [], departmentCode: null, postalCodes: [], center: null, centerLabel: null, radiusM: null, geometry: null };
  switch (input.mode) {
    case "communes": {
      const rows = await sql<{ code: string }[]>`select code from communes where code = any(${input.communeCodes})`;
      return { ...base, communeCodes: rows.map((r) => r.code) };
    }
    case "department": {
      const rows = await sql<{ code: string }[]>`select code from communes where dep_code = ${input.departmentCode} order by population desc nulls last`;
      if (rows.length > MAX_COMMUNES)
        throw new HttpError(422, `Ce département compte ${rows.length} communes : la limite par secteur est de ${MAX_COMMUNES} (quotas des API publiques). Découpez-le en plusieurs secteurs ou utilisez un rayon.`);
      return { ...base, departmentCode: input.departmentCode, communeCodes: rows.map((r) => r.code) };
    }
    case "postal_codes": {
      const rows = await sql<{ code: string }[]>`select code from communes where postal_codes && ${input.postalCodes}::text[]`;
      return { ...base, postalCodes: input.postalCodes, communeCodes: rows.map((r) => r.code) };
    }
    case "radius": {
      const radiusM = Math.round(input.radiusKm * 1000);
      const [g] = await sql<{ geojson: string }[]>`
        select st_asgeojson(st_buffer(st_setsrid(st_makepoint(${input.center.lon}, ${input.center.lat}), 4326)::geography, ${radiusM})::geometry) geojson`;
      const codes = await communesInGeometry(g.geojson);
      return { ...base, center: input.center, centerLabel: input.center.label ?? null, radiusM, geometry: g.geojson, communeCodes: codes };
    }
    case "polygon": {
      const geojson = JSON.stringify(input.polygon);
      const [v] = await sql<{ ok: boolean; km2: number }[]>`
        select st_isvalid(g) ok, st_area(g::geography) / 1e6 km2 from (select st_setsrid(st_geomfromgeojson(${geojson}), 4326) g) x`;
      if (!v.ok) throw new HttpError(422, "Polygone invalide (contour qui se recoupe ?)");
      if (v.km2 > 2500) throw new HttpError(422, "Zone trop grande (> 2 500 km²)");
      return { ...base, geometry: geojson, communeCodes: await communesInGeometry(geojson) };
    }
  }
}

/** Communes dont le chef-lieu est dans la zone ou à moins de 3 km (une commune peut déborder de son centroïde). */
async function communesInGeometry(geojson: string) {
  const rows = await sql<{ code: string }[]>`
    select code from communes
     where st_dwithin(centroid::geography, st_setsrid(st_geomfromgeojson(${geojson}), 4326)::geography, 3000)
     order by st_distance(centroid::geography, st_centroid(st_setsrid(st_geomfromgeojson(${geojson}), 4326))::geography)
     limit ${MAX_COMMUNES + 1}`;
  if (rows.length > MAX_COMMUNES) throw new HttpError(422, `Zone trop étendue : plus de ${MAX_COMMUNES} communes.`);
  return rows.map((r) => r.code);
}

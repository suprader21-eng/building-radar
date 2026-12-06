/**
 * Filtres combinables des opportunités (liste, carte, export CSV, API).
 * Toutes les requêtes s'exécutent sous RLS (withUser) : seules les opportunités de l'utilisateur sont visibles.
 */
import { z } from "zod";
import type { Tx } from "./db";

const list = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []));
const num = z.coerce.number().optional().catch(undefined);

export const filtersSchema = z.object({
  q: z.string().max(200).optional(),
  sector: z.string().uuid().optional().catch(undefined),
  commune: z.string().max(10).optional(),
  postal: z.string().max(10).optional(),
  dep: z.string().max(3).optional(),
  lat: num,
  lon: num,
  km: num,
  zone: z.string().max(200_000).optional(), // GeoJSON (polygone dessiné)
  ptype: list,
  project: list,
  admin: list,
  period: z.enum(["1d", "7d", "30d", "3m", "6m", "12m", "custom"]).optional().catch(undefined),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  priority: list,
  category: list,
  surface: z.enum(["lt50", "50-100", "100-200", "gt200"]).optional().catch(undefined),
  crm: list,
  minScore: num,
  cancelled: z.enum(["0", "1"]).optional().catch(undefined),
  sort: z.enum(["score", "recent", "detected", "estimate"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});
export type OpportunityFilters = z.infer<typeof filtersSchema>;

export function parseFilters(sp: URLSearchParams | Record<string, string | string[] | undefined>): OpportunityFilters {
  const obj: Record<string, string> = {};
  if (sp instanceof URLSearchParams) sp.forEach((v, k) => (obj[k] = v));
  else for (const [k, v] of Object.entries(sp)) if (typeof v === "string") obj[k] = v;
  return filtersSchema.parse(obj);
}

const PERIOD_DAYS: Record<string, number> = { "1d": 1, "7d": 7, "30d": 30, "3m": 91, "6m": 182, "12m": 365 };

/** Fragment SQL `where` (alias o = opportunities, p = properties). */
export function whereFragment(tx: Tx, f: OpportunityFilters) {
  const parts = [tx`true`];
  if (f.cancelled !== "1") parts.push(tx`not o.is_cancelled`);
  if (f.q) {
    for (const word of f.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6)) parts.push(tx`o.search_text ilike ${"%" + word + "%"}`);
  }
  if (f.sector) parts.push(tx`o.sector_ids @> array[${f.sector}::uuid]`);
  if (f.commune) parts.push(tx`p.commune_code = ${f.commune}`);
  if (f.postal) parts.push(tx`p.postal_code = ${f.postal}`);
  if (f.dep) parts.push(tx`exists (select 1 from communes c where c.code = p.commune_code and c.dep_code = ${f.dep})`);
  if (f.lat !== undefined && f.lon !== undefined && f.km)
    parts.push(tx`st_dwithin(p.location::geography, st_setsrid(st_makepoint(${f.lon}, ${f.lat}), 4326)::geography, ${Math.min(f.km, 100) * 1000})`);
  if (f.zone) parts.push(tx`st_intersects(p.location, st_setsrid(st_geomfromgeojson(${f.zone}), 4326))`);
  if (f.ptype.length) parts.push(tx`p.property_type = any(${f.ptype})`);
  if (f.project.length) parts.push(tx`string_to_array(o.project_type, ',') && ${f.project}::text[]`);
  if (f.admin.length) {
    const statuses = f.admin.filter((s) => s !== "unknown");
    const unknown = f.admin.includes("unknown");
    parts.push(tx`(
      ${statuses.length ? tx`exists (select 1 from urban_planning_records u where u.property_id = o.property_id and u.status = any(${statuses}))` : tx`false`}
      or ${unknown ? tx`not exists (select 1 from urban_planning_records u where u.property_id = o.property_id)` : tx`false`})`);
  }
  if (f.period && f.period !== "custom") parts.push(tx`o.last_event_date >= current_date - ${PERIOD_DAYS[f.period]}::int`);
  if (f.period === "custom" || (!f.period && (f.from || f.to))) {
    if (f.from) parts.push(tx`o.last_event_date >= ${f.from}::date`);
    if (f.to) parts.push(tx`o.last_event_date <= ${f.to}::date`);
  }
  if (f.priority.length) parts.push(tx`o.priority = any(${f.priority})`);
  if (f.category.length) parts.push(tx`o.category = any(${f.category})`);
  if (f.surface === "lt50") parts.push(tx`p.surface < 50`);
  if (f.surface === "50-100") parts.push(tx`p.surface >= 50 and p.surface < 100`);
  if (f.surface === "100-200") parts.push(tx`p.surface >= 100 and p.surface < 200`);
  if (f.surface === "gt200") parts.push(tx`p.surface >= 200`);
  if (f.crm.length) parts.push(tx`o.status = any(${f.crm})`);
  if (f.minScore) parts.push(tx`o.score >= ${f.minScore}`);
  return parts.reduce((acc, p) => tx`${acc} and ${p}`);
}

export function orderFragment(tx: Tx, f: OpportunityFilters) {
  switch (f.sort) {
    case "recent":
      return tx`o.last_event_date desc nulls last, o.score desc`;
    case "detected":
      return tx`o.first_detected_at desc, o.score desc`;
    case "estimate":
      return tx`o.estimated_max desc nulls last, o.score desc`;
    default:
      return tx`o.pinned desc, o.score desc, o.last_event_date desc nulls last`;
  }
}

export interface OpportunityListRow {
  id: string;
  title: string;
  score: number;
  priority: string;
  category: string;
  project_type: string;
  status: string;
  confidence: string;
  estimated_min: number | null;
  estimated_max: number | null;
  last_event_date: string | null;
  first_detected_at: string;
  tags: string[];
  pinned: boolean;
  address: string | null;
  city: string | null;
  postal_code: string | null;
  property_type: string | null;
  surface: number | null;
  needs: string[];
  sources: string[];
  lon: number | null;
  lat: number | null;
}

export async function listOpportunities(tx: Tx, f: OpportunityFilters, limit = 50) {
  const page = f.page ?? 1;
  const where = whereFragment(tx, f);
  const rows = await tx<OpportunityListRow[]>`
    select o.id, o.title, o.score, o.priority, o.category, o.project_type, o.status, o.confidence, o.estimated_min, o.estimated_max,
           o.last_event_date::text, o.first_detected_at::text, o.tags, o.pinned, o.needs, p.address, p.city, p.postal_code,
           p.property_type, p.surface::float8 as surface, coalesce(array(select jsonb_array_elements_text(o.analysis->'sources')), '{}') as sources,
           st_x(p.location) lon, st_y(p.location) lat
      from opportunities o join properties p on p.id = o.property_id
     where ${where}
     order by ${orderFragment(tx, f)}
     limit ${limit} offset ${(page - 1) * limit}`;
  const [{ total }] = await tx<{ total: number }[]>`select count(*)::int total from opportunities o join properties p on p.id = o.property_id where ${where}`;
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

/** Fragment : enregistrements publics situés dans les secteurs de l'utilisateur (alias de table passé en `alias`). */
export function inUserSectors(tx: Tx, alias: string, sectorId?: string) {
  const t = tx(alias);
  return tx`exists (select 1 from sectors z where ${t}.commune_code = any(z.commune_codes)
              and (z.geometry is null or (${t}.location is not null and st_intersects(${t}.location, z.geometry)))
              ${sectorId ? tx`and z.id = ${sectorId}` : tx``})`;
}

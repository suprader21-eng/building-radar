/** Requêtes du métier « Création de site web » (liste filtrée, fiche, export). */
import { z } from "zod";
import type { Tx } from "@/lib/server/db";
import { WEB_PROFILES, buildClaudeCodePrompt, estimatePrice, type PriceEstimate, type ScoreLine, type WebProfile } from "@/lib/engine/web";

export { LEAD_STATUS, leadLabel } from "@/lib/labels";

export const businessFiltersSchema = z.object({
  q: z.string().trim().max(100).optional(),
  sector: z.string().uuid().optional(),
  profile: z.string().max(40).optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  status: z.string().max(20).optional(),
  event: z.enum(["creation", "takeover", "rebrand", "move", "activity"]).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type BusinessFilters = z.infer<typeof businessFiltersSchema>;

export function parseBusinessFilters(sp: URLSearchParams | Record<string, string | string[] | undefined>): BusinessFilters {
  const obj: Record<string, string> = {};
  const entries = sp instanceof URLSearchParams ? [...sp.entries()] : Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]);
  for (const [k, v] of entries) if (k && typeof v === "string" && v !== "") obj[k] = v;
  const r = businessFiltersSchema.safeParse(obj);
  return r.success ? r.data : { page: 1 };
}

export interface BusinessRow {
  siren: string;
  name: string;
  legal_name: string | null;
  legal_form: string | null;
  is_individual: boolean;
  activity: string | null;
  naf_code: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  commune: string | null;
  created_on: string | null;
  employees_band: string | null;
  capital_eur: string | null;
  score: number;
  score_band: string;
  profile: string;
  lines: ScoreLine[];
  last_event_label: string | null;
  last_event_on: string | null;
  last_event_url: string | null;
  status: string;
  quote_eur: string | null;
  lon: number | null;
  lat: number | null;
}

const SELECT = (tx: Tx) => tx`
  b.siren, b.name, b.legal_name, b.legal_form, b.is_individual, b.activity, b.naf_code, b.address, b.postal_code, b.city,
  c.name as commune, b.created_on, b.employees_band, b.capital_eur, b.score, b.score_band,
  coalesce(b.score_details->>'profile', 'autre') as profile, coalesce(b.score_details->'lines', '[]') as lines,
  ev.label as last_event_label, ev.published_on as last_event_on, ev.url as last_event_url,
  coalesce(l.status, 'new') as status, l.quote_eur,
  st_x(b.location) as lon, st_y(b.location) as lat`;

const JOINS = (tx: Tx) => tx`
  left join communes c on c.code = b.commune_code
  left join business_leads l on l.siren = b.siren
  left join lateral (select label, published_on, url from business_events e where e.siren = b.siren order by published_on desc limit 1) ev on true`;

/** Entreprises situées dans les communes des secteurs de l'utilisateur. */
const inSectors = (tx: Tx, sectorId?: string) =>
  tx`exists (select 1 from sectors z where b.commune_code = any(z.commune_codes)
              and (z.geometry is null or b.location is null or st_intersects(b.location, z.geometry))
              ${sectorId ? tx`and z.id = ${sectorId}` : tx``})`;

export async function listBusinesses(tx: Tx, f: BusinessFilters, limit = 40) {
  const where = tx`
    ${inSectors(tx, f.sector)} and b.diffusible and b.score_band <> 'excluded'
    ${f.q ? tx`and (b.name ilike ${"%" + f.q + "%"} or b.activity ilike ${"%" + f.q + "%"} or b.siren = ${f.q.replace(/\s/g, "")})` : tx``}
    ${f.profile ? tx`and b.score_details->>'profile' = ${f.profile}` : tx``}
    ${f.minScore !== undefined ? tx`and b.score >= ${f.minScore}` : tx``}
    ${f.status ? tx`and coalesce(l.status, 'new') = ${f.status}` : tx`and coalesce(l.status, 'new') <> 'ignored'`}
    ${f.event ? tx`and exists (select 1 from business_events e2 where e2.siren = b.siren and e2.details->>'topic' = ${f.event})` : tx``}`;
  const [{ total }] = await tx<{ total: number }[]>`select count(*)::int total from businesses b left join business_leads l on l.siren = b.siren where ${where}`;
  const rows = await tx<BusinessRow[]>`
    select ${SELECT(tx)} from businesses b ${JOINS(tx)}
     where ${where}
     order by b.score desc, b.last_event_on desc nulls last, b.siren
     limit ${limit} offset ${(f.page - 1) * limit}`;
  return { rows: rows.map(fix), total, page: f.page, pages: Math.max(1, Math.ceil(total / limit)) };
}

export async function getBusiness(tx: Tx, siren: string) {
  const [row] = await tx<(BusinessRow & { note: string | null; diffusible: boolean; active: boolean; exclusion: string | null; sectors_ok: boolean })[]>`
    select ${SELECT(tx)}, l.note, b.diffusible, b.active, b.score_details->>'exclusionReason' as exclusion, ${inSectors(tx)} as sectors_ok
      from businesses b ${JOINS(tx)}
     where b.siren = ${siren}`;
  if (!row || !row.sectors_ok || !row.diffusible) return null;
  const events = await tx<{ id: string; kind: string; label: string; published_on: string; effective_on: string | null; url: string | null; details: Record<string, unknown> }[]>`
    select id, kind, label, published_on, effective_on, url, details from business_events where siren = ${siren} order by published_on desc`;
  return { ...fix(row), events };
}

function fix<T extends BusinessRow>(r: T): T {
  return { ...r, lon: r.lon === null ? null : Number(r.lon), lat: r.lat === null ? null : Number(r.lat) };
}

export function profileOf(r: Pick<BusinessRow, "profile">): WebProfile {
  return WEB_PROFILES[r.profile] ?? WEB_PROFILES.autre;
}

/** Date SQL (objet Date ou chaîne) → JJ/MM/AAAA. */
export function frDate(d: unknown): string | null {
  if (!d) return null;
  const iso = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
  const [y, m, day] = iso.split("-");
  return y && m && day ? `${day}/${m}/${y}` : null;
}

export function offerFor(r: BusinessRow): { profile: WebProfile; price: PriceEstimate; prompt: string } {
  const profile = profileOf(r);
  const price = estimatePrice({ isIndividual: r.is_individual, capitalEur: r.capital_eur === null ? null : Number(r.capital_eur), employeesBand: r.employees_band }, profile);
  const prompt = buildClaudeCodePrompt(
    {
      name: r.name, legalName: r.legal_name, legalForm: r.legal_form, siren: r.siren, activity: r.activity, address: r.address,
      city: r.commune ?? r.city, createdOn: frDate(r.created_on),
      lastEventLabel: r.last_event_label, lastEventDate: frDate(r.last_event_on),
    },
    profile,
    price,
  );
  return { profile, price, prompt };
}

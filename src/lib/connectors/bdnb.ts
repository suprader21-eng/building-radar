/**
 * Enrichissement BDNB (CSTB) : année de construction par parcelle.
 * API open : 120 requêtes / minute sans clé (respecté par le limiteur de lib/http).
 */
import { sql } from "@/lib/server/db";
import { env } from "@/lib/env";
import { fetchJson } from "@/lib/http";
import { markSourceSync } from "./store";
import { chunk, type SyncContext } from "./types";

const BDNB_API = "https://api.bdnb.io/v1/bdnb/donnees/batiment_groupe_complet/parcelle";

interface BdnbRow {
  parcelle_id: string;
  annee_construction: number | null;
  nb_log: number | null;
  usage_niveau_1_txt: string | null;
  surface_emprise_sol: number | null;
}

/** Choisit le bâtiment principal d'une parcelle (plus grande emprise avec une année connue). */
export function pickMainBuilding(rows: BdnbRow[]): BdnbRow | null {
  const withYear = rows.filter((r) => r.annee_construction && r.annee_construction > 1000);
  if (!withYear.length) return null;
  return withYear.sort((a, b) => (b.surface_emprise_sol ?? 0) - (a.surface_emprise_sol ?? 0))[0];
}

export async function enrichWithBdnb(propertyIds: string[], ctx: Pick<SyncContext, "log">, maxProperties = 1500) {
  const targets = await sql<{ id: string; parcel_refs: string[] }[]>`
    select id, parcel_refs from properties
     where id = any(${propertyIds}) and construction_year is null and enriched_at is null and cardinality(parcel_refs) > 0
     limit ${maxProperties}`;
  if (!targets.length) return { enriched: 0, queried: 0 };
  const byParcel = new Map<string, string>();
  for (const t of targets) byParcel.set(t.parcel_refs[0], t.id);
  let enriched = 0;
  let queried = 0;
  const headers: Record<string, string> = env().BDNB_API_KEY ? { "x-api-key": env().BDNB_API_KEY } : {};
  try {
    for (const group of chunk([...byParcel.keys()], 40)) {
      const url = `${BDNB_API}?parcelle_id=in.(${group.join(",")})&select=parcelle_id,annee_construction,nb_log,usage_niveau_1_txt,surface_emprise_sol`;
      const rows = await fetchJson<BdnbRow[]>(url, { headers, timeoutMs: 60_000 });
      queried += group.length;
      const grouped = new Map<string, BdnbRow[]>();
      for (const r of rows) grouped.set(r.parcelle_id, [...(grouped.get(r.parcelle_id) ?? []), r]);
      const updates = group.map((p) => {
        const main = pickMainBuilding(grouped.get(p) ?? []);
        return { id: byParcel.get(p)!, year: main?.annee_construction ?? null };
      });
      enriched += updates.filter((u) => u.year).length;
      await sql`
        update properties p set
          construction_year = coalesce(p.construction_year, u.year),
          construction_year_source = case when p.construction_year is null and u.year is not null then 'bdnb' else p.construction_year_source end,
          enriched_at = now()
        from jsonb_to_recordset(${sql.json(updates as never)}) as u(id uuid, year int)
        where p.id = u.id`;
    }
    await markSourceSync("bdnb", { ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    ctx.log("warn", `BDNB : enrichissement interrompu — ${msg}`);
    await markSourceSync("bdnb", { ok: false, error: msg });
  }
  ctx.log("info", `BDNB : ${enriched} années de construction trouvées sur ${queried} parcelles interrogées`);
  return { enriched, queried };
}

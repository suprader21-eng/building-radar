import { sql } from "@/lib/server/db";
import { SOURCE_CATALOG } from "./catalog";
import { TRADES } from "@/lib/engine/trades";

/** Recopie la documentation des sources et des métiers en base (sans écraser l'état de synchronisation). */
export async function seedReferenceData() {
  for (const s of SOURCE_CATALOG) {
    await sql`
      insert into data_sources (id, name, category, url, access_type, data_available, coverage, update_frequency, limitations, terms,
                                license, status, sync_frequency)
      values (${s.id}, ${s.name}, ${s.category}, ${s.url}, ${s.accessType}, ${s.dataAvailable}, ${s.coverage}, ${s.updateFrequency},
              ${s.limitations}, ${s.terms}, ${s.license}, ${s.implemented ? "not_connected" : s.defaultStatus}, ${s.syncFrequency})
      on conflict (id) do update set name = excluded.name, category = excluded.category, url = excluded.url,
        access_type = excluded.access_type, data_available = excluded.data_available, coverage = excluded.coverage,
        update_frequency = excluded.update_frequency, limitations = excluded.limitations, terms = excluded.terms,
        license = excluded.license, sync_frequency = excluded.sync_frequency,
        status = case when ${s.implemented} then data_sources.status else excluded.status end,
        updated_at = now()`;
  }
  for (const t of TRADES) {
    await sql`
      insert into trades (code, name, enabled, config)
      values (${t.code}, ${t.name}, ${t.enabled}, ${sql.json({ description: t.description, minScore: t.minScore, factors: t.factors, ratios: t.ratios, workCategories: t.workCategories } as never)})
      on conflict (code) do update set name = excluded.name, enabled = excluded.enabled, config = excluded.config, updated_at = now()`;
  }
}

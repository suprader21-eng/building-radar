import { createHash } from "node:crypto";
import { sql } from "@/lib/server/db";

/** Hash stable (clés triées) d'un enregistrement brut : sert à détecter les modifications. */
export function contentHash(obj: unknown): string {
  return createHash("sha1").update(stableStringify(obj)).digest("hex");
}
function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + stableStringify(o[k])).join(",")}}`;
}

export interface RawUpsertResult {
  /** external_id → id du raw_record */
  ids: Map<string, number>;
  /** external_ids nouveaux ou dont le contenu a changé */
  changed: Set<string>;
  inserted: number;
  updated: number;
  unchanged: number;
}

/**
 * Enregistre les données brutes d'une source. Seuls les enregistrements nouveaux ou modifiés
 * sont réécrits ; les autres voient seulement `last_seen_at` mis à jour.
 */
export async function upsertRawRecords(sourceId: string, records: { externalId: string; data: unknown }[]): Promise<RawUpsertResult> {
  const result: RawUpsertResult = { ids: new Map(), changed: new Set(), inserted: 0, updated: 0, unchanged: 0 };
  // dédoublonnage dans le lot (dernier gagnant)
  const byId = new Map(records.map((r) => [r.externalId, r]));
  const all = [...byId.values()];
  for (let i = 0; i < all.length; i += 1000) {
    const batch = all.slice(i, i + 1000);
    const extIds = batch.map((r) => r.externalId);
    const existing = await sql<{ id: number; external_id: string; content_hash: string }[]>`
      select id, external_id, content_hash from raw_records where source_id = ${sourceId} and external_id = any(${extIds})`;
    const existingMap = new Map(existing.map((e) => [e.external_id, e]));
    const toWrite: { source_id: string; external_id: string; raw_data: unknown; content_hash: string }[] = [];
    const unchangedIds: number[] = [];
    for (const r of batch) {
      const h = contentHash(r.data);
      const ex = existingMap.get(r.externalId);
      if (ex && ex.content_hash === h) {
        unchangedIds.push(Number(ex.id));
        result.ids.set(r.externalId, Number(ex.id));
        result.unchanged++;
      } else {
        toWrite.push({ source_id: sourceId, external_id: r.externalId, raw_data: r.data, content_hash: h });
        result.changed.add(r.externalId);
        if (ex) result.updated++;
        else result.inserted++;
      }
    }
    if (unchangedIds.length) await sql`update raw_records set last_seen_at = now() where id = any(${unchangedIds})`;
    if (toWrite.length) {
      const rows = await sql<{ id: number; external_id: string }[]>`
        insert into raw_records (source_id, external_id, raw_data, content_hash)
        select source_id, external_id, raw_data, content_hash
          from jsonb_to_recordset(${sql.json(toWrite as never)}) as t(source_id text, external_id text, raw_data jsonb, content_hash text)
        on conflict (source_id, external_id) do update
          set raw_data = excluded.raw_data, content_hash = excluded.content_hash, last_seen_at = now(), imported_at = now()
        returning id, external_id`;
      for (const r of rows) result.ids.set(r.external_id, Number(r.id));
    }
  }
  return result;
}

export async function markSourceSync(sourceId: string, outcome: { ok: boolean; error?: string; configuration?: Record<string, unknown> }) {
  const err = outcome.error ? outcome.error.slice(0, 2000) : null;
  await sql`
    update data_sources set
      last_sync_at = now(),
      last_success_at = case when ${outcome.ok} then now() else last_success_at end,
      last_error = ${outcome.ok ? null : err},
      status = case when ${outcome.ok} then 'connected' else (case when last_success_at is null then 'error' else 'degraded' end) end,
      configuration = configuration || ${sql.json((outcome.configuration ?? {}) as never)},
      records_count = (select count(*) from raw_records where source_id = ${sourceId}),
      updated_at = now()
    where id = ${sourceId}`;
}

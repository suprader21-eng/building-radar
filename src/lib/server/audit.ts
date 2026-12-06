import type { Tx } from "./db";

/** Journal d'audit (exécuté dans la transaction utilisateur : soumis à la RLS). */
export async function audit(tx: Tx, userId: string, action: string, details: Record<string, unknown> = {}, opts: { entityType?: string; entityId?: string; opportunityId?: string } = {}) {
  await tx`insert into audit_logs (user_id, action, entity_type, entity_id, opportunity_id, details)
           values (${userId}, ${action}, ${opts.entityType ?? null}, ${opts.entityId ?? null}, ${opts.opportunityId ?? null}, ${tx.json(details as never)})`;
}

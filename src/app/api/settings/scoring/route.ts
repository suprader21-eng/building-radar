import { z } from "zod";
import { route, body } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { getBoss, QUEUES } from "@/lib/jobs/queue";

/** Pondérations personnalisées du scoring ; déclenche un re-scoring (worker) sans recollecte. */
const schema = z.object({
  weights: z.record(z.string().regex(/^[a-z0-9_]{2,40}$/), z.number().int().min(-100).max(100)),
  minScore: z.number().int().min(0).max(100).optional(),
  ratios: z.record(z.string().regex(/^[a-z0-9_]{2,40}$/), z.tuple([z.number().min(0), z.number().min(0)])).optional(),
});

export const PUT = route(async ({ req, userId }) => {
  const p = await body(req, schema.nullable());
  await withUser(userId, async (tx) => {
    await tx`update user_settings set scoring_overrides = ${tx.json((p ?? {}) as never)}, updated_at = now()`;
    await audit(tx, userId, p ? "scoring.update" : "scoring.reset", { weights: p ? Object.keys(p.weights).length : 0 });
  });
  await (await getBoss()).send(QUEUES.rescore, { userId });
  return { ok: true, rescoring: true };
}, { limit: 20 });

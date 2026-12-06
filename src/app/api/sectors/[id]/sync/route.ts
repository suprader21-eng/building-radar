import { route, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { enqueueSectorSync, requestSectorSync } from "@/lib/jobs/queue";
import { rateLimit } from "@/lib/server/rate-limit";

/** Synchronisation manuelle : la requête ne fait qu'enfiler un job (traitement par le worker). */
export const POST = route<{ id: string }>(async ({ userId, params }) => {
  if (!(await rateLimit(`sync:${userId}`, 10, 3600))) throw new HttpError(429, "Limite de 10 synchronisations manuelles par heure atteinte.");
  const run = await withUser(userId, async (tx) => {
    const [s] = await tx`select id from sectors where id = ${params.id}`;
    if (!s) throw new HttpError(404, "Secteur introuvable");
    const r = await requestSectorSync(tx, params.id, userId, "manual");
    await audit(tx, userId, "sector.sync", { alreadyQueued: r.alreadyQueued }, { entityType: "sector", entityId: params.id });
    return r;
  });
  if (!run.alreadyQueued) await enqueueSectorSync(run.runId, params.id);
  return run;
});

import { z } from "zod";
import { route, body, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";

export const PATCH = route<{ id: string }>(async ({ req, userId, params }) => {
  const p = await body(req, z.object({ status: z.enum(["todo", "done", "cancelled"]) }));
  return withUser(userId, async (tx) => {
    const [t] = await tx<{ opportunity_id: string | null }[]>`update crm_tasks set status = ${p.status}, completed_at = ${p.status === "done" ? tx`now()` : null}
      where id = ${params.id} returning opportunity_id`;
    if (!t) throw new HttpError(404, "Tâche introuvable");
    await audit(tx, userId, "task.update", { status: p.status }, { entityType: "task", entityId: params.id, opportunityId: t.opportunity_id ?? undefined });
    return { ok: true };
  });
});

export const DELETE = route<{ id: string }>(async ({ userId, params }) =>
  withUser(userId, async (tx) => {
    const r = await tx`delete from crm_tasks where id = ${params.id} returning id`;
    if (!r.length) throw new HttpError(404, "Tâche introuvable");
    return { ok: true };
  }),
);

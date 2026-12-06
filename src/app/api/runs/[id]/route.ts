import { route, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";

export const GET = route<{ id: string }>(async ({ userId, params }) =>
  withUser(userId, async (tx) => {
    const [r] = await tx`select id, sector_id, kind, trigger, status, stats, steps, error, queued_at, started_at, finished_at from sync_runs where id = ${params.id}`;
    if (!r) throw new HttpError(404, "Exécution introuvable");
    return r;
  }),
);

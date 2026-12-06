/**
 * File d'attente persistante (pg-boss, stockée dans PostgreSQL : pas de Redis à opérer).
 * Le web ne fait qu'ENFILER ; les traitements lourds sont exécutés par le worker (worker/index.ts).
 */
import { PgBoss } from "pg-boss";
import { env } from "@/lib/env";

export const QUEUES = {
  sectorSync: "sector-sync",
  listingsImport: "listings-import",
  scheduler: "scheduler",
  digests: "digests",
  maintenance: "maintenance",
  rescore: "rescore",
} as const;

const g = globalThis as unknown as { __brBoss?: Promise<PgBoss> };

/**
 * `web` : envoi de jobs uniquement (aucune maintenance ni planification) — adapté aux fonctions serverless.
 * `worker` : supervision, maintenance et tâches planifiées (un seul processus long).
 */
export function getBoss(role: "web" | "worker" = "web"): Promise<PgBoss> {
  g.__brBoss ??= (async () => {
    const boss = new PgBoss(
      role === "worker"
        ? { connectionString: env().DATABASE_URL, max: 3 }
        : { connectionString: env().DATABASE_URL, max: 2, supervise: false, schedule: false },
    );
    boss.on("error", (e) => console.error("[pg-boss]", e));
    await boss.start();
    for (const q of Object.values(QUEUES)) {
      if (!(await boss.getQueue(q))) await boss.createQueue(q, { retryLimit: 3, retryDelay: 60, retryBackoff: true, expireInSeconds: 3 * 3600 });
    }
    return boss;
  })();
  return g.__brBoss;
}

export async function enqueueSectorSync(runId: string, sectorId: string) {
  const boss = await getBoss();
  return boss.send(QUEUES.sectorSync, { runId, sectorId });
}

/** Crée un run et l'enfile, sauf si une synchronisation est déjà en file ou en cours pour ce secteur. */
export async function requestSectorSync(sql: import("@/lib/server/db").Tx | typeof import("@/lib/server/db").sql, sectorId: string, userId: string, trigger: "manual" | "schedule") {
  const [pending] = await sql<{ id: string }[]>`
    select id from sync_runs where sector_id = ${sectorId} and status in ('queued','running') and queued_at > now() - interval '3 hours' limit 1`;
  if (pending) return { runId: pending.id, alreadyQueued: true };
  const [run] = await sql<{ id: string }[]>`
    insert into sync_runs (user_id, sector_id, kind, trigger, status) values (${userId}, ${sectorId}, 'sector_sync', ${trigger}, 'queued') returning id`;
  return { runId: run.id, alreadyQueued: false };
}

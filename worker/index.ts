/**
 * Worker Building Radar : exécute les traitements longs hors des requêtes web.
 *   npm run worker
 * Déploiement : processus Node séparé (Railway, Render, Fly.io, VM…) pointant sur la même base.
 */
import "../scripts/load-env";
import { sql } from "@/lib/server/db";
import { getBoss, QUEUES, enqueueSectorSync, requestSectorSync } from "@/lib/jobs/queue";
import { runSectorSync } from "@/lib/pipeline/sync-sector";
import { processListingImport } from "@/lib/connectors/listings";
import { seedReferenceData } from "@/lib/connectors/seed";
import { importCommunes } from "@/lib/connectors/communes";
import { scoreSector, type SectorRow } from "@/lib/engine/opportunities";
import { linkCommune } from "@/lib/engine/matching";
import { sendDigests, sendTaskReminders } from "@/lib/notifications/email";
import { runRetention } from "@/lib/jobs/retention";

async function main() {
  await seedReferenceData();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int n from communes`;
  if (n === 0) {
    console.log("Import du référentiel des communes…");
    console.log(`${await importCommunes()} communes importées`);
  }
  const boss = await getBoss("worker");

  await boss.work<{ runId: string; sectorId: string }>(QUEUES.sectorSync, { localConcurrency: 2 }, async (jobs) => {
    for (const job of jobs) {
      console.log(`[sync] secteur ${job.data.sectorId} (run ${job.data.runId})`);
      await runSectorSync(job.data.runId);
    }
  });

  await boss.work<{ importId: string; communeCodes?: string[] }>(QUEUES.listingsImport, async (jobs) => {
    for (const job of jobs) {
      await processListingImport(job.data.importId);
      const codes = await sql<{ commune_code: string }[]>`select distinct commune_code from real_estate_listings where property_id is null and commune_code is not null`;
      for (const c of codes) await linkCommune(c.commune_code);
      // Re-scoring des secteurs de l'utilisateur pour intégrer les annonces importées
      const sectors = await sql<SectorRow[]>`
        select id, user_id, name, commune_codes, geometry is not null as has_geometry, trade_codes, filters, alert_config, last_sync_at
          from sectors where user_id = (select user_id from listing_imports where id = ${job.data.importId})`;
      for (const s of sectors) await scoreSector(s);
    }
  });

  // Re-scoring sans recollecte (après modification des pondérations par l'utilisateur)
  await boss.work<{ userId: string }>(QUEUES.rescore, async (jobs) => {
    for (const job of jobs) {
      const sectors = await sql<SectorRow[]>`
        select id, user_id, name, commune_codes, geometry is not null as has_geometry, trade_codes, filters, alert_config, last_sync_at
          from sectors where user_id = ${job.data.userId}`;
      for (const s of sectors) await scoreSector(s);
    }
  });

  // Planificateur : synchronisation quotidienne des secteurs en mode automatique.
  // Les sources ont leurs propres rythmes (Sitadel mensuel, DVF semestriel, DPE ~hebdomadaire) :
  // un passage quotidien ne réécrit que ce qui a changé (hash de contenu).
  await boss.work(QUEUES.scheduler, async () => {
    const due = await sql<{ id: string; user_id: string }[]>`
      select id, user_id from sectors where auto_sync and (last_sync_at is null or last_sync_at < now() - interval '20 hours')`;
    for (const s of due) {
      const { runId, alreadyQueued } = await requestSectorSync(sql, s.id, s.user_id, "schedule");
      if (!alreadyQueued) await enqueueSectorSync(runId, s.id);
    }
    console.log(`[scheduler] ${due.length} secteur(s) planifié(s)`);
  });
  await boss.work<{ frequency: "daily" | "weekly" }>(QUEUES.digests, async (jobs) => {
    for (const job of jobs) console.log(`[digest ${job.data.frequency}]`, await sendDigests(job.data.frequency));
  });
  await boss.work<{ task: "reminders" | "retention" }>(QUEUES.maintenance, async (jobs) => {
    for (const job of jobs) {
      if (job.data.task === "reminders") await sendTaskReminders();
      else console.log("[retention]", await runRetention());
    }
  });

  await boss.schedule(QUEUES.scheduler, "0 5 * * *", null, { tz: "Europe/Paris" });
  await boss.schedule(QUEUES.digests, "30 7 * * *", { frequency: "daily" }, { tz: "Europe/Paris", key: "daily" });
  await boss.schedule(QUEUES.digests, "30 7 * * 1", { frequency: "weekly" }, { tz: "Europe/Paris", key: "weekly" });
  await boss.schedule(QUEUES.maintenance, "*/15 * * * *", { task: "reminders" }, { key: "reminders" });
  await boss.schedule(QUEUES.maintenance, "0 3 * * *", { task: "retention" }, { tz: "Europe/Paris", key: "retention" });

  console.log("Worker Building Radar démarré.");
  const stop = async () => {
    console.log("Arrêt du worker…");
    await boss.stop({ graceful: true, timeout: 30_000 });
    await sql.end();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

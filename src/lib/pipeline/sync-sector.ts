/**
 * Pipeline de synchronisation d'un secteur :
 *  1. récupération des données (connecteurs)   2. normalisation (dans les connecteurs)
 *  3. géolocalisation                          4. détection des doublons / rapprochement
 *  5. enrichissement (BDNB)                     6. croisement des sources (bundles)
 *  7. analyse et scoring                        8. création / mise à jour des opportunités
 *  9. synthèse IA (optionnelle)                10. alertes
 * Chaque étape est journalisée dans sync_runs.steps (page « Historique des analyses »).
 */
import { sql } from "@/lib/server/db";
import { CONNECTORS } from "@/lib/connectors/registry";
import { geocodeUrbanPlanning } from "@/lib/connectors/geocoder";
import { enrichWithBdnb } from "@/lib/connectors/bdnb";
import { linkCommune } from "@/lib/engine/matching";
import { scoreSector, type SectorRow } from "@/lib/engine/opportunities";
import { summarizeTopOpportunities } from "@/lib/engine/ai";
import { syncBusinesses } from "@/lib/connectors/businesses";
import { deliverPendingEmails } from "@/lib/notifications/email";
import type { CommuneRef, LogLevel, SyncContext } from "@/lib/connectors/types";

interface Step {
  at: string;
  level: LogLevel;
  message: string;
  data?: Record<string, unknown>;
}

export async function runSectorSync(runId: string): Promise<void> {
  const [run] = await sql<{ id: string; sector_id: string }[]>`
    update sync_runs set status = 'running', started_at = now() where id = ${runId} and status in ('queued','running') returning id, sector_id`;
  if (!run) return;
  const steps: Step[] = [];
  const stats: Record<string, unknown> = {};
  let flushing = Promise.resolve();
  const flush = () => {
    flushing = flushing.then(() => sql`update sync_runs set steps = ${sql.json(steps as never)}, stats = ${sql.json(stats as never)} where id = ${runId}`.then(() => undefined));
    return flushing;
  };
  const log = (level: LogLevel, message: string, data?: Record<string, unknown>) => {
    steps.push({ at: new Date().toISOString(), level, message, data });
    void flush();
  };
  let hadErrors = false;

  try {
    const [sector] = await sql<(SectorRow & { geometry_geojson: string | null })[]>`
      select id, user_id, name, commune_codes, geometry is not null as has_geometry, trade_codes, filters, alert_config, last_sync_at,
             st_asgeojson(geometry) as geometry_geojson
        from sectors where id = ${run.sector_id}`;
    if (!sector) throw new Error("Secteur introuvable");
    const communes = await sql<CommuneRef[]>`
      select code, name, dep_code as "depCode" from communes where code = any(${sector.commune_codes}) order by name`;
    if (!communes.length) throw new Error("Aucune commune dans ce secteur");
    log("info", `Secteur « ${sector.name} » : ${communes.length} commune(s)`, { communes: communes.map((c) => c.name) });

    const ctx: SyncContext = {
      communes,
      permitsLookbackMonths: sector.filters.permitsLookbackMonths ?? 36,
      transactionsLookbackMonths: sector.filters.transactionsLookbackMonths ?? 24,
      dpeLookbackMonths: sector.filters.dpeLookbackMonths ?? 12,
      now: new Date(),
      log,
    };

    // 1-2. Collecte + normalisation
    const connectorStats: Record<string, unknown> = {};
    for (const c of CONNECTORS) {
      log("info", `Collecte : ${c.label}…`);
      const t0 = Date.now();
      const s = await c.run(ctx);
      connectorStats[c.id] = { ...s, ms: Date.now() - t0 };
      if (s.errors.length) hadErrors = true;
      log(s.errors.length ? "warn" : "info", `${c.label} : ${s.fetched} reçus, ${s.inserted} nouveaux, ${s.updated} modifiés, ${s.unchanged} inchangés`, { errors: s.errors.slice(0, 5) });
    }
    stats.connectors = connectorStats;
    await flush();

    // 3. Géolocalisation
    log("info", "Géolocalisation des autorisations d'urbanisme…");
    stats.geocoding = await geocodeUrbanPlanning(communes.map((c) => c.code), ctx);

    // 4. Rapprochement / dédoublonnage
    log("info", "Rapprochement des événements par bien (parcelle, adresse BAN, proximité)…");
    const touched: string[] = [];
    let created = 0, merged = 0, linked = 0;
    for (const c of communes) {
      const r = await linkCommune(c.code);
      touched.push(...r.touched);
      created += r.created;
      merged += r.merged;
      linked += r.linked;
    }
    stats.matching = { linked, propertiesCreated: created, duplicatesMerged: merged, propertiesTouched: touched.length };
    log("info", `Rapprochement : ${linked} événements rattachés, ${created} nouveaux biens, ${merged} doublons fusionnés`);

    // 5. Enrichissement
    stats.enrichment = await enrichWithBdnb(touched, ctx);

    // 6-8. Croisement, scoring, opportunités, alertes in-app
    log("info", "Analyse et scoring des biens du secteur…");
    const opp = await scoreSector(sector);
    stats.opportunities = { ...opp, newOpportunityIds: undefined };
    log("info", `Opportunités : ${opp.analyzed} biens analysés, ${opp.created} créées, ${opp.updated} mises à jour, ${opp.notifications} alertes`);

    // 8 bis. Métier « Création de site web » : entreprises du secteur (BODACC + SIRENE)
    log("info", "Entreprises : annonces légales BODACC et vérification SIRENE…");
    const biz = await syncBusinesses(communes, ctx, sector.filters.businessesLookbackMonths ?? 12);
    stats.businesses = biz;
    if (biz.errors.length) hadErrors = true;

    // 9. Synthèse IA (si clé configurée)
    stats.ai = await summarizeTopOpportunities(sector.user_id, 15, log);

    // 10. Alertes e-mail immédiates
    stats.emails = await deliverPendingEmails(sector.user_id);

    await sql`update sectors set last_sync_at = now() where id = ${sector.id}`;
    await flush();
    await sql`update sync_runs set status = ${hadErrors ? "partial" : "success"}, finished_at = now() where id = ${runId}`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log("error", msg);
    await flush();
    await sql`update sync_runs set status = 'failed', error = ${msg}, finished_at = now() where id = ${runId}`;
    throw e;
  }
}

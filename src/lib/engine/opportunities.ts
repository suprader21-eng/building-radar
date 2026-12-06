/**
 * Génération et mise à jour des opportunités d'un secteur, puis création des alertes.
 * Une opportunité est unique par (utilisateur, bien, métier) : relancer l'analyse met à jour
 * l'existante (score, analyse) sans jamais toucher aux données CRM saisies par l'utilisateur.
 */
import { sql } from "@/lib/server/db";
import { analyzeBundle } from "./scoring";
import { effectiveTrade, tradeByCode, type ScoringOverrides } from "./trades";
import type { PropertyBundle } from "./types";
import { chunk } from "@/lib/connectors/types";

export interface SectorRow {
  id: string;
  user_id: string;
  name: string;
  commune_codes: string[];
  has_geometry: boolean;
  trade_codes: string[];
  filters: { permitsLookbackMonths?: number; transactionsLookbackMonths?: number; dpeLookbackMonths?: number; businessesLookbackMonths?: number; minScore?: number };
  alert_config: { enabled?: boolean; minScore?: number; events?: string[] };
  last_sync_at: Date | null;
}

/** Biens situés dans un secteur (communes + éventuelle géométrie) ayant au moins un événement. */
export async function propertyIdsInSector(sectorId: string): Promise<string[]> {
  const rows = await sql<{ id: string }[]>`
    select p.id from properties p
      join sectors s on s.id = ${sectorId}
     where p.commune_code = any(s.commune_codes)
       and (s.geometry is null or (p.location is not null and st_intersects(p.location, s.geometry)))`;
  return rows.map((r) => r.id);
}

export async function loadBundles(propertyIds: string[]): Promise<PropertyBundle[]> {
  if (!propertyIds.length) return [];
  const [props, permits, history, txs, dpes, listings] = await Promise.all([
    sql`select p.id, p.commune_code, p.city, p.address, p.postal_code, p.property_type, p.surface::float8 as surface, p.construction_year,
               p.construction_year_source, p.parcel_refs, p.location is not null as has_location, p.location_source
          from properties p where p.id = any(${propertyIds})`,
    sql`select id, source_id, external_id, dataset, authorization_type, status, submission_date::text, decision_date::text,
               works_start_date::text, completion_date::text, description, project_nature, is_new_construction, is_extension,
               is_elevation, adds_levels, housing_units_created, housing_type, surface_created::float8, surface_before::float8,
               land_area::float8, has_pool, has_garage, has_veranda, is_social_housing, applicant_name, applicant_siren,
               match_method, geocode_score::float8, property_id
          from urban_planning_records where property_id = any(${propertyIds})`,
    sql`select h.record_id, h.old_status, h.new_status, h.detected_at::text from urban_planning_status_history h
          join urban_planning_records u on u.id = h.record_id where u.property_id = any(${propertyIds})`,
    sql`select id, source_id, external_id, transaction_date::text, nature, transaction_price::float8, property_type,
               built_surface::float8, land_surface::float8, rooms, match_method, property_id
          from real_estate_transactions where property_id = any(${propertyIds})`,
    sql`select id, source_id, external_id, diagnostic_date::text, energy_label, building_type, construction_year, construction_period,
               living_area::float8, heating_energy, match_method, property_id
          from energy_diagnostics where property_id = any(${propertyIds})`,
    sql`select id, source_id, external_id, listing_date::text, listing_price::float8, property_type, surface::float8, description,
               source_url, availability_status, construction_year, match_method, property_id
          from real_estate_listings where property_id = any(${propertyIds})`,
  ]);
  const group = <T extends { property_id: string }>(rows: readonly T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.property_id, [...(m.get(r.property_id) ?? []), r]);
    return m;
  };
  const hist = new Map<string, { old: string | null; new: string; at: string }[]>();
  for (const h of history) hist.set(h.record_id, [...(hist.get(h.record_id) ?? []), { old: h.old_status, new: h.new_status, at: h.detected_at }]);
  const P = group(permits as never as { property_id: string }[]);
  const T = group(txs as never as { property_id: string }[]);
  const D = group(dpes as never as { property_id: string }[]);
  const L = group(listings as never as { property_id: string }[]);
  /* eslint-disable @typescript-eslint/no-explicit-any */
  return props.map((p: any) => ({
    property: {
      id: p.id, communeCode: p.commune_code, city: p.city, address: p.address, postalCode: p.postal_code, propertyType: p.property_type,
      surface: p.surface, constructionYear: p.construction_year, constructionYearSource: p.construction_year_source,
      parcelRefs: p.parcel_refs, hasLocation: p.has_location, locationSource: p.location_source,
    },
    permits: (P.get(p.id) ?? []).map((r: any) => ({
      id: r.id, sourceId: r.source_id, externalId: r.external_id, dataset: r.dataset, authorizationType: r.authorization_type,
      status: r.status, submissionDate: r.submission_date, decisionDate: r.decision_date, worksStartDate: r.works_start_date,
      completionDate: r.completion_date, description: r.description, projectNature: r.project_nature,
      isNewConstruction: r.is_new_construction, isExtension: r.is_extension, isElevation: r.is_elevation, addsLevels: r.adds_levels,
      housingUnitsCreated: r.housing_units_created, housingType: r.housing_type, surfaceCreated: r.surface_created,
      surfaceBefore: r.surface_before, landArea: r.land_area, hasPool: r.has_pool, hasGarage: r.has_garage, hasVeranda: r.has_veranda,
      isSocialHousing: r.is_social_housing, applicantName: r.applicant_name, applicantSiren: r.applicant_siren,
      matchMethod: r.match_method, geocodeScore: r.geocode_score, statusChanges: hist.get(r.id) ?? [],
    })),
    transactions: (T.get(p.id) ?? []).map((r: any) => ({
      id: r.id, sourceId: r.source_id, externalId: r.external_id, date: r.transaction_date, nature: r.nature, price: r.transaction_price,
      propertyType: r.property_type, builtSurface: r.built_surface, landSurface: r.land_surface, rooms: r.rooms, matchMethod: r.match_method,
    })),
    diagnostics: (D.get(p.id) ?? []).map((r: any) => ({
      id: r.id, sourceId: r.source_id, externalId: r.external_id, date: r.diagnostic_date, energyLabel: r.energy_label,
      buildingType: r.building_type, constructionYear: r.construction_year, constructionPeriod: r.construction_period,
      livingArea: r.living_area, heatingEnergy: r.heating_energy, matchMethod: r.match_method,
    })),
    listings: (L.get(p.id) ?? []).map((r: any) => ({
      id: r.id, sourceId: r.source_id, externalId: r.external_id, date: r.listing_date, price: r.listing_price, propertyType: r.property_type,
      surface: r.surface, description: r.description, sourceUrl: r.source_url, availability: r.availability_status,
      constructionYear: r.construction_year, matchMethod: r.match_method,
    })),
  }));
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

export interface OpportunityStats {
  analyzed: number;
  created: number;
  updated: number;
  belowThreshold: number;
  notifications: number;
  newOpportunityIds: string[];
}

export async function scoreSector(sector: SectorRow, now = new Date()): Promise<OpportunityStats> {
  const stats: OpportunityStats = { analyzed: 0, created: 0, updated: 0, belowThreshold: 0, notifications: 0, newOpportunityIds: [] };
  const [settings] = await sql<{ scoring_overrides: ScoringOverrides }[]>`select scoring_overrides from user_settings where user_id = ${sector.user_id}`;
  const ids = await propertyIdsInSector(sector.id);
  const alert = { enabled: true, minScore: 60, events: [] as string[], ...sector.alert_config };

  for (const trade of sector.trade_codes) {
    const def = effectiveTrade(tradeByCode(trade), settings?.scoring_overrides);
    const minScore = sector.filters.minScore ?? def.minScore;
    for (const batch of chunk(ids, 400)) {
      const bundles = await loadBundles(batch);
      const results = bundles.map((b) => ({ b, a: analyzeBundle(b, def, now) }));
      stats.analyzed += results.length;
      const existing = await sql<{ id: string; property_id: string; score: number }[]>`
        select id, property_id, score from opportunities
         where user_id = ${sector.user_id} and trade_code = ${trade} and property_id = any(${batch})`;
      const exMap = new Map(existing.map((e) => [e.property_id, e]));
      // On met à jour les opportunités existantes même sous le seuil (le score peut baisser), on n'en crée que au-dessus.
      const keep = results.filter(({ b, a }) => a.score >= minScore || exMap.has(b.property.id));
      stats.belowThreshold += results.length - keep.length;
      if (!keep.length) continue;
      const payload = keep.map(({ b, a }) => ({
        property_id: b.property.id,
        score: a.score,
        priority: a.priority,
        category: a.category,
        project_type: a.projectTypes.join(","),
        title: a.title,
        needs: a.needs,
        estimated_min: a.estimate?.min ?? null,
        estimated_max: a.estimate?.max ?? null,
        estimate_basis: a.estimate?.basis ?? null,
        confidence: a.confidence,
        analysis: a,
        last_event_date: a.lastEventDate,
        is_cancelled: a.isCancelled,
        search_text: [a.title, b.property.address, b.property.city, b.property.postalCode, a.category, ...a.needs, ...b.permits.map((p) => p.externalId), ...b.permits.map((p) => p.applicantName ?? "")].join(" ").toLowerCase(),
      }));
      const rows = await sql<{ id: string; property_id: string; inserted: boolean; score: number; priority: string }[]>`
        insert into opportunities (user_id, property_id, trade_code, sector_ids, score, priority, category, project_type, title, needs,
          estimated_min, estimated_max, estimate_basis, confidence, analysis, last_event_date, is_cancelled, search_text, analysis_updated_at)
        select ${sector.user_id}::uuid, property_id, ${trade}, array[${sector.id}::uuid], score, priority, category, project_type, title, needs,
          estimated_min, estimated_max, estimate_basis, confidence, analysis, last_event_date, is_cancelled, search_text, now()
          from jsonb_to_recordset(${sql.json(payload as never)}) as t(property_id uuid, score int, priority text, category text,
            project_type text, title text, needs text[], estimated_min int, estimated_max int, estimate_basis text, confidence text,
            analysis jsonb, last_event_date date, is_cancelled boolean, search_text text)
        on conflict (user_id, property_id, trade_code) do update set
          sector_ids = (select array(select distinct unnest(opportunities.sector_ids || excluded.sector_ids))),
          score = excluded.score, priority = excluded.priority, category = excluded.category, project_type = excluded.project_type,
          title = excluded.title, needs = excluded.needs, estimated_min = excluded.estimated_min, estimated_max = excluded.estimated_max,
          estimate_basis = excluded.estimate_basis, confidence = excluded.confidence, analysis = excluded.analysis,
          last_event_date = excluded.last_event_date, is_cancelled = excluded.is_cancelled, search_text = excluded.search_text,
          analysis_updated_at = now(),
          -- la synthèse IA est invalidée si l'analyse a changé de score
          ai_summary = case when opportunities.score = excluded.score then opportunities.ai_summary end
        returning id, property_id, (xmax = 0) as inserted, score, priority`;
      const changed = rows.filter((r) => r.inserted || exMap.get(r.property_id)?.score !== r.score);
      if (changed.length) {
        await sql`insert into opportunity_score_history (opportunity_id, user_id, score, priority)
                  select id, ${sector.user_id}::uuid, score, priority from jsonb_to_recordset(${sql.json(changed.map((c) => ({ id: c.id, score: c.score, priority: c.priority })) as never)})
                  as t(id uuid, score int, priority text)`;
      }
      for (const r of rows) {
        if (r.inserted) {
          stats.created++;
          stats.newOpportunityIds.push(r.id);
        } else stats.updated++;
      }
      // ------------------------------------------------------------- alertes
      if (alert.enabled) {
        const notifs: { opportunity_id: string; type: string; title: string; body: string; dedupe_key: string }[] = [];
        const byProp = new Map(keep.map((k) => [k.b.property.id, k]));
        const isFirstSync = !sector.last_sync_at;
        for (const r of rows) {
          const k = byProp.get(r.property_id)!;
          const a = k.a;
          const signalCodes = new Set(a.factors.map((f) => f.code));
          const recent = a.lastEventDate && (now.getTime() - new Date(a.lastEventDate).getTime()) / 86_400_000 <= 120;
          const where = k.b.property.city ?? "";
          const push = (type: string, title: string, key: string) =>
            notifs.push({ opportunity_id: r.id, type, title, body: `${a.title} — score ${a.score}/100`, dedupe_key: `${type}:${r.id}:${key}` });
          // Au premier passage d'un secteur, on n'alerte que sur les opportunités récentes (évite une avalanche historique)
          if (r.inserted && (!isFirstSync || recent)) {
            if (a.score >= (alert.minScore ?? 60) && alert.events?.includes("high_score")) push("high_score", `Opportunité ${a.score >= 80 ? "très intéressante" : "intéressante"} à ${where}`, "new");
            else if (alert.events?.includes("new_opportunity") && a.score >= (alert.minScore ?? 60)) push("new_opportunity", `Nouvelle opportunité à ${where}`, "new");
            if (recent && signalCodes.has("permit_pc_authorized") && alert.events?.includes("new_permit")) push("new_permit", `Nouveau permis de construire accepté à ${where}`, "pc");
            if (recent && signalCodes.has("permit_dp_authorized") && alert.events?.includes("new_dp")) push("new_dp", `Nouvelle déclaration préalable à ${where}`, "dp");
            if (recent && signalCodes.has("new_construction") && alert.events?.includes("new_construction")) push("new_construction", `Nouveau projet de construction à ${where}`, "nc");
            if (recent && signalCodes.has("recent_transaction") && alert.events?.includes("new_sale")) push("new_sale", `Nouvelle vente enregistrée à ${where}`, "sale");
            if ((signalCodes.has("multi_units_large") || signalCodes.has("multi_units_small")) && alert.events?.includes("multi_units")) push("multi_units", `Projet de plusieurs logements à ${where}`, "units");
          }
          if (!r.inserted && signalCodes.has("status_changed_recently")) push("status_change", `Changement de statut d'un dossier à ${where}`, `status:${a.lastEventDate}`);
          if (!r.inserted && exMap.get(r.property_id) && exMap.get(r.property_id)!.score < 80 && r.score >= 80) push("score_up", `Opportunité passée en priorité très élevée à ${where}`, `up80`);
        }
        if (notifs.length) {
          const inserted = await sql`
            insert into notifications (user_id, opportunity_id, sector_id, type, title, body, dedupe_key)
            select ${sector.user_id}::uuid, opportunity_id, ${sector.id}::uuid, type, title, body, dedupe_key
              from jsonb_to_recordset(${sql.json(notifs as never)}) as t(opportunity_id uuid, type text, title text, body text, dedupe_key text)
            on conflict (user_id, dedupe_key) do nothing returning id`;
          stats.notifications += inserted.length;
        }
      }
    }
  }
  return stats;
}

/**
 * Synchronisation des entreprises d'un secteur (métier « Création de site web ») :
 *  1. annonces BODACC des codes postaux du secteur (créations, immatriculations, rachats, modifications)
 *  2. enrichissement SIRENE (NAF, effectif, état, statut de diffusion)
 *  3. géocodage de l'adresse publiée (Géoplateforme)
 *  4. score de besoin d'un site
 */
import { sql } from "@/lib/server/db";
import { normalizeText } from "@/lib/engine/keywords";
import { scoreBusiness, parsePurchasePrice, type EventTopic } from "@/lib/engine/web";
import { BODACC_FAMILIES, fetchBodacc, fetchJsonResilient, parseNotice, type ParsedNotice } from "./bodacc";
import { geocodeBatch } from "./geocoder";
import { markSourceSync, upsertRawRecords } from "./store";
import { monthsAgo, type CommuneRef, type SyncContext } from "./types";

export const SIRENE_API = "https://recherche-entreprises.api.gouv.fr/search";

interface SireneResult {
  siren: string;
  nature_juridique: string | null;
  activite_principale: string | null;
  tranche_effectif_salarie: string | null;
  categorie_entreprise: string | null;
  etat_administratif: string | null;
  statut_diffusion: string | null;
  date_creation: string | null;
  siege?: { latitude?: string | null; longitude?: string | null; statut_diffusion_etablissement?: string | null } | null;
}

export interface BusinessSyncStats {
  notices: number;
  businesses: number;
  newBusinesses: number;
  sireneChecked: number;
  excludedNonDiffusible: number;
  geocoded: number;
  scored: number;
  errors: string[];
}

export async function syncBusinesses(communes: CommuneRef[], ctx: Pick<SyncContext, "log" | "now">, lookbackMonths = 12): Promise<BusinessSyncStats> {
  const stats: BusinessSyncStats = { notices: 0, businesses: 0, newBusinesses: 0, sireneChecked: 0, excludedNonDiffusible: 0, geocoded: 0, scored: 0, errors: [] };
  const codes = communes.map((c) => c.code);
  const refs = await sql<{ code: string; name: string; postal_codes: string[] }[]>`
    select code, name, postal_codes from communes where code = any(${codes})`;
  const postalCodes = [...new Set(refs.flatMap((r) => r.postal_codes))];
  if (!postalCodes.length) return stats;
  const since = monthsAgo(ctx.now, lookbackMonths);

  // 1. BODACC
  const notices: ParsedNotice[] = [];
  let bodaccOk = true;
  for (const family of BODACC_FAMILIES) {
    try {
      const records = await fetchBodacc(postalCodes, family, since);
      const raw = await upsertRawRecords("bodacc", records.map((r) => ({ externalId: r.id, data: r })));
      let kept = 0;
      for (const r of records) {
        const n = parseNotice(r);
        if (n) {
          notices.push(n);
          kept++;
          (n.details as Record<string, unknown>).rawId = raw.ids.get(r.id) ?? null;
        }
      }
      ctx.log("info", `BODACC ${family} : ${records.length} annonces, ${kept} retenues`, { family, since });
    } catch (e) {
      bodaccOk = false;
      const msg = `BODACC ${family} : ${(e as Error).message}`;
      stats.errors.push(msg);
      ctx.log("warn", msg);
    }
  }
  stats.notices = notices.length;
  await markSourceSync("bodacc", { ok: bodaccOk, error: stats.errors.join(" | ") || undefined, configuration: { lookbackMonths } });
  if (!notices.length) return stats;

  // Regroupement par entreprise, annonce la plus récente en dernier
  notices.sort((a, b) => a.publishedOn.localeCompare(b.publishedOn));
  const bySiren = new Map<string, ParsedNotice[]>();
  for (const n of notices) bySiren.set(n.siren, [...(bySiren.get(n.siren) ?? []), n]);
  const sirens = [...bySiren.keys()];
  stats.businesses = sirens.length;

  // 2. Entreprises et événements (les champs enrichis par SIRENE sont conservés)
  for (const [siren, list] of bySiren) {
    const latest = list[list.length - 1];
    const withAddress = [...list].reverse().find((n) => n.address) ?? latest;
    const activity = [...list].reverse().find((n) => n.activity)?.activity ?? null;
    const capital = [...list].reverse().find((n) => n.capitalEur !== null)?.capitalEur ?? null;
    const [row] = await sql<{ inserted: boolean }[]>`
      insert into businesses (siren, name, legal_name, commercial_name, is_individual, legal_form, capital_eur, activity,
                              address, postal_code, city, last_event_on)
      values (${siren}, ${latest.name}, ${latest.legalName}, ${latest.commercialName}, ${latest.isIndividual}, ${latest.legalForm},
              ${capital}, ${activity}, ${withAddress.address}, ${withAddress.postalCode}, ${withAddress.city}, ${latest.publishedOn})
      on conflict (siren) do update set
        name = excluded.name, legal_name = excluded.legal_name, commercial_name = coalesce(excluded.commercial_name, businesses.commercial_name),
        is_individual = excluded.is_individual, legal_form = coalesce(excluded.legal_form, businesses.legal_form),
        capital_eur = coalesce(excluded.capital_eur, businesses.capital_eur), activity = coalesce(excluded.activity, businesses.activity),
        location = case when businesses.address is distinct from excluded.address then null else businesses.location end,
        commune_code = case when businesses.address is distinct from excluded.address then null else businesses.commune_code end,
        address = excluded.address, postal_code = excluded.postal_code, city = excluded.city,
        last_event_on = greatest(businesses.last_event_on, excluded.last_event_on), updated_at = now()
      returning (xmax = 0) as inserted`;
    if (row.inserted) stats.newBusinesses++;
    for (const n of list) {
      await sql`
        insert into business_events (id, siren, kind, published_on, effective_on, label, details, url, raw_record_id)
        values (${n.id}, ${siren}, ${n.kind}, ${n.publishedOn}, ${n.effectiveOn}, ${n.label},
                ${sql.json({ ...n.details, topic: n.topic, activity: n.activity } as never)}, ${n.url},
                ${(n.details.rawId as number | null) ?? null})
        on conflict (id) do update set label = excluded.label, details = excluded.details, effective_on = excluded.effective_on`;
    }
  }

  // 3. SIRENE (entreprises jamais vérifiées ou vérifiées il y a plus de 7 jours)
  const toCheck = await sql<{ siren: string }[]>`
    select siren from businesses where siren = any(${sirens})
      and (sirene_checked_at is null or sirene_checked_at < now() - interval '7 days' or (naf_code is null and sirene_checked_at < now() - interval '1 day'))`;
  let sireneOk = true;
  const queue = toCheck.map((r) => r.siren);
  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      try {
        const data = await fetchJsonResilient<{ results: SireneResult[] }>(`${SIRENE_API}?${new URLSearchParams({ q: s, page: "1", per_page: "1" })}`);
        const r = data.results.find((x) => x.siren === s);
        if (!r) {
          // Trop récente pour être indexée : on revérifiera à la prochaine synchronisation
          await sql`update businesses set sirene_checked_at = now() where siren = ${s}`;
        } else {
          const diffusible = r.statut_diffusion !== "P" && r.siege?.statut_diffusion_etablissement !== "P";
          if (!diffusible) stats.excludedNonDiffusible++;
          const lat = Number(r.siege?.latitude), lon = Number(r.siege?.longitude);
          const hasPt = diffusible && Number.isFinite(lat) && Number.isFinite(lon) && lat !== 0;
          await sql`
            update businesses set
              naf_code = ${r.activite_principale}, legal_form_code = ${r.nature_juridique},
              employees_band = ${r.tranche_effectif_salarie}, company_category = ${r.categorie_entreprise},
              active = ${r.etat_administratif !== "C"}, diffusible = ${diffusible},
              created_on = coalesce(${r.date_creation}::date, created_on),
              -- Données non diffusibles : on efface les informations nominatives et l'adresse
              name = case when ${diffusible} then name else 'Entrepreneur individuel (non diffusible)' end,
              legal_name = case when ${diffusible} then legal_name else null end,
              commercial_name = case when ${diffusible} then commercial_name else null end,
              address = case when ${diffusible} then address else null end,
              location = case when not ${diffusible} then null
                              when location is not null then location
                              when ${hasPt} then st_setsrid(st_makepoint(${hasPt ? lon : 0}, ${hasPt ? lat : 0}), 4326) end,
              sirene_checked_at = now(), updated_at = now()
            where siren = ${s}`;
        }
        stats.sireneChecked++;
      } catch (e) {
        sireneOk = false;
        if (stats.errors.length < 20) stats.errors.push(`SIRENE ${s} : ${(e as Error).message}`);
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await markSourceSync("sirene", { ok: sireneOk || stats.sireneChecked > 0, error: sireneOk ? undefined : "Certaines entreprises n'ont pas pu être vérifiées" });
  ctx.log(sireneOk ? "info" : "warn", `SIRENE : ${stats.sireneChecked} entreprises vérifiées, ${stats.excludedNonDiffusible} exclues (opposition à la diffusion)`);

  // 4. Commune et géolocalisation à partir de l'adresse publiée
  const byName = new Map(refs.map((r) => [normalizeText(r.name).replace(/[^a-z]/g, ""), r.code]));
  const toLocate = await sql<{ siren: string; address: string | null; postal_code: string | null; city: string | null }[]>`
    select siren, address, postal_code, city from businesses
     where siren = any(${sirens}) and diffusible and (commune_code is null)`;
  const located = new Map<string, { citycode: string; lon: number; lat: number }>();
  const withAddr = toLocate.filter((b) => b.address);
  for (let i = 0; i < withAddr.length; i += 1000) {
    try {
      const hits = await geocodeBatch(withAddr.slice(i, i + 1000).map((b) => ({ id: b.siren, address: b.address!, postcode: b.postal_code })));
      for (const [id, h] of hits) located.set(id, h);
    } catch (e) {
      ctx.log("warn", `Géocodage des entreprises interrompu : ${(e as Error).message}`);
    }
  }
  const updates: { siren: string; commune: string; lon: number | null; lat: number | null }[] = [];
  const known = new Set((await sql<{ code: string }[]>`select code from communes`).map((c) => c.code));
  for (const b of toLocate) {
    const hit = located.get(b.siren);
    let communeCode = hit?.citycode ?? null;
    if (!communeCode && b.city) communeCode = byName.get(normalizeText(b.city).replace(/[^a-z]/g, "")) ?? null;
    if (!communeCode || !known.has(communeCode)) continue;
    if (hit) stats.geocoded++;
    updates.push({ siren: b.siren, commune: communeCode, lon: hit?.lon ?? null, lat: hit?.lat ?? null });
  }
  if (updates.length) {
    await sql`
      update businesses b set commune_code = x.commune,
             location = case when x.lon is not null then st_setsrid(st_makepoint(x.lon, x.lat), 4326) else b.location end
        from jsonb_to_recordset(${sql.json(updates as never)}) as x(siren text, commune text, lon float8, lat float8)
       where b.siren = x.siren`;
  }

  // 5. Score
  stats.scored = await rescoreBusinesses(sirens, ctx.now);
  ctx.log("info", `Entreprises : ${stats.businesses} repérées (${stats.newBusinesses} nouvelles), ${stats.scored} analysées`);
  return stats;
}

export async function rescoreBusinesses(sirens: string[], now = new Date()): Promise<number> {
  const rows = await sql<{
    siren: string; name: string; is_individual: boolean; legal_form: string | null; capital_eur: string | null; naf_code: string | null;
    activity: string | null; employees_band: string | null; active: boolean; diffusible: boolean;
    events: { topic: EventTopic | null; label: string; published_on: string; origine: string | null }[];
  }[]>`
    select b.siren, b.name, b.is_individual, b.legal_form, b.capital_eur, b.naf_code, b.activity, b.employees_band, b.active, b.diffusible,
           coalesce(json_agg(json_build_object('topic', e.details->>'topic', 'label', e.label, 'published_on', e.published_on,
                                               'origine', e.details->>'origineFonds')) filter (where e.id is not null), '[]') events
      from businesses b left join business_events e on e.siren = b.siren
     where b.siren = any(${sirens})
     group by b.siren`;
  for (const r of rows) {
    const s = scoreBusiness(
      {
        name: r.name, isIndividual: r.is_individual, legalForm: r.legal_form, capitalEur: r.capital_eur === null ? null : Number(r.capital_eur),
        nafCode: r.naf_code, activity: r.activity, employeesBand: r.employees_band, active: r.active, diffusible: r.diffusible,
        events: r.events.filter((e) => e.topic).map((e) => ({
          topic: e.topic as EventTopic, label: e.label, publishedOn: e.published_on, purchasePriceEur: parsePurchasePrice(e.origine),
        })),
      },
      now,
    );
    await sql`
      update businesses set score = ${s.score}, score_band = ${s.band}, site_type = ${s.profile.siteType},
        score_details = ${sql.json({ profile: s.profile.key, lines: s.lines, exclusionReason: s.exclusionReason } as never)}
      where siren = ${r.siren}`;
  }
  return rows.length;
}

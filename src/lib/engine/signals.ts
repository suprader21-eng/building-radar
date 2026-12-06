/**
 * Détection des signaux factuels d'un bien, indépendante du métier.
 * Chaque signal porte ses preuves (enregistrement source). Les métiers attribuent
 * ensuite des points à ces signaux (voir trades.ts).
 */
import { analyzeText } from "./keywords";
import type { Evidence, PermitEvent, PropertyBundle, Signal } from "./types";

const DAY = 86_400_000;
export const daysBetween = (a: string | Date, b: Date) => Math.floor((b.getTime() - new Date(a).getTime()) / DAY);

export const ACTIVE_PERMIT_STATUSES = new Set(["authorized", "started", "filed", "under_review"]);

const permitEvidence = (p: PermitEvent): Evidence => ({
  sourceId: p.sourceId,
  table: "urban_planning_records",
  recordId: p.id,
  label: `${p.authorizationType} ${p.externalId.split(":").pop()}`,
});

export function permitDate(p: PermitEvent) {
  return p.decisionDate ?? p.submissionDate;
}

export function detectSignals(b: PropertyBundle, now: Date): { signals: Signal[]; keywords: string[]; lastEventDate: string | null } {
  const signals: Signal[] = [];
  const add = (s: Signal) => signals.push(s);
  const keywords: string[] = [];

  // ---------------------------------------------------------------- Urbanisme
  const permits = [...b.permits].sort((x, y) => (permitDate(y) ?? "").localeCompare(permitDate(x) ?? ""));
  const active = permits.filter((p) => ACTIVE_PERMIT_STATUSES.has(p.status));
  const pcs = active.filter((p) => p.authorizationType === "PC");
  const dps = active.filter((p) => p.authorizationType === "DP");

  if (pcs.length) add({ code: "permit_pc_authorized", detail: `Permis de construire ${pcs[0].status === "started" ? "accordé, chantier ouvert" : "accordé"} (${permitDate(pcs[0]) ?? "date inconnue"})`, evidence: pcs.map(permitEvidence) });
  if (dps.length) add({ code: "permit_dp_authorized", detail: `Déclaration préalable non contestée (${permitDate(dps[0]) ?? "date inconnue"})`, evidence: dps.map(permitEvidence) });
  const pa = active.filter((p) => p.authorizationType === "PA");
  if (pa.length) add({ code: "permit_pa", detail: "Permis d'aménager accordé (lotissement / division)", evidence: pa.map(permitEvidence) });
  const pd = permits.filter((p) => p.authorizationType === "PD" && p.status !== "cancelled");
  if (pd.length) add({ code: "permit_demolition", detail: "Permis de démolir accordé", evidence: pd.map(permitEvidence) });

  const constructive = active.filter((p) => p.authorizationType === "PC" || p.authorizationType === "DP");
  const newBuild = constructive.filter((p) => p.isNewConstruction);
  if (newBuild.length) {
    const surf = Math.max(...newBuild.map((p) => p.surfaceCreated ?? 0));
    add({ code: "new_construction", value: surf || undefined, detail: `Construction neuve${surf ? ` de ${surf} m²` : ""}`, evidence: newBuild.map(permitEvidence) });
  }
  const ext = constructive.filter((p) => !p.isNewConstruction && (p.isExtension || p.addsLevels || p.projectNature === "extension"));
  if (ext.length) {
    const surf = Math.max(...ext.map((p) => p.surfaceCreated ?? 0));
    add({ code: "extension", value: surf || undefined, detail: `Extension${surf ? ` de ${surf} m²` : ""}`, evidence: ext.map(permitEvidence) });
  }
  const elev = constructive.filter((p) => p.isElevation);
  if (elev.length) add({ code: "elevation", detail: "Surélévation", evidence: elev.map(permitEvidence) });
  const transfo = constructive.filter((p) => p.projectNature === "transformation");
  if (transfo.length) add({ code: "transformation", detail: "Transformation / changement de destination", evidence: transfo.map(permitEvidence) });

  const units = Math.max(0, ...constructive.map((p) => p.housingUnitsCreated ?? 0));
  if (units >= 10) add({ code: "multi_units_large", value: units, detail: `${units} logements créés`, evidence: constructive.filter((p) => (p.housingUnitsCreated ?? 0) >= 10).map(permitEvidence) });
  else if (units >= 2) add({ code: "multi_units_small", value: units, detail: `${units} logements créés`, evidence: constructive.filter((p) => (p.housingUnitsCreated ?? 0) >= 2).map(permitEvidence) });

  const commercial = constructive.filter((p) => p.dataset.includes("locaux") && (p.surfaceCreated ?? 0) > 0);
  if (commercial.length) add({ code: "commercial_premises", value: commercial[0].surfaceCreated ?? undefined, detail: `Locaux non résidentiels : ${commercial[0].housingType ?? "local"} (${commercial[0].surfaceCreated} m²)`, evidence: commercial.map(permitEvidence) });

  const started = active.filter((p) => p.status === "started");
  if (started.length) add({ code: "permit_started", detail: `Ouverture de chantier déclarée${started[0].worksStartDate ? ` le ${started[0].worksStartDate}` : ""}`, evidence: started.map(permitEvidence) });

  if (permits.length && !active.length) {
    const completed = permits.filter((p) => p.status === "completed");
    const cancelled = permits.filter((p) => p.status === "cancelled" || p.status === "refused" || p.status === "withdrawn");
    if (completed.length) add({ code: "permit_completed", detail: `Travaux déclarés achevés${completed[0].completionDate ? ` le ${completed[0].completionDate}` : ""}`, evidence: completed.map(permitEvidence) });
    else if (cancelled.length && !pd.length) add({ code: "permit_cancelled", detail: "Autorisation annulée / abandonnée", evidence: cancelled.map(permitEvidence) });
  }

  if (constructive.some((p) => p.hasPool)) add({ code: "pool", detail: "Piscine prévue au projet", evidence: constructive.filter((p) => p.hasPool).map(permitEvidence) });
  if (constructive.some((p) => p.hasGarage)) add({ code: "garage", detail: "Garage prévu au projet", evidence: constructive.filter((p) => p.hasGarage).map(permitEvidence) });
  if (constructive.some((p) => p.hasVeranda)) add({ code: "veranda", detail: "Véranda prévue au projet", evidence: constructive.filter((p) => p.hasVeranda).map(permitEvidence) });
  const legal = active.find((p) => p.applicantName);
  if (legal) add({ code: "legal_entity_applicant", detail: `Maître d'ouvrage personne morale : ${legal.applicantName}${legal.applicantSiren ? ` (SIREN ${legal.applicantSiren})` : ""}`, evidence: [permitEvidence(legal)] });
  const statusChanged = permits.filter((p) => p.statusChanges.some((c) => c.old !== null && daysBetween(c.at, now) <= 60));
  if (statusChanged.length) add({ code: "status_changed_recently", detail: "Changement de statut récent d'un dossier", evidence: statusChanged.map(permitEvidence) });

  // ---------------------------------------------------------------- Transactions (DVF)
  const txs = [...b.transactions].sort((x, y) => y.date.localeCompare(x.date));
  const lastTx = txs[0];
  if (lastTx) {
    const age = daysBetween(lastTx.date, now);
    const ev: Evidence = { sourceId: lastTx.sourceId, table: "real_estate_transactions", recordId: lastTx.id, label: `Vente du ${lastTx.date}` };
    const what = lastTx.propertyType ?? "bien";
    const price = lastTx.price ? ` pour ${Math.round(lastTx.price).toLocaleString("fr-FR")} €` : "";
    if (lastTx.nature.includes("futur d'achèvement")) add({ code: "vefa_sale", detail: `Vente en l'état futur d'achèvement (${lastTx.date})`, evidence: [ev] });
    else if (age <= 548) add({ code: "recent_transaction", detail: `${cap(what)} vendu(e) le ${lastTx.date}${price}`, evidence: [ev] });
    else if (age <= 1095) add({ code: "transaction_older", detail: `${cap(what)} vendu(e) le ${lastTx.date}${price}`, evidence: [ev] });
    if (lastTx.propertyType === "terrain" && age <= 1095) add({ code: "land_purchase", detail: `Terrain acheté le ${lastTx.date}${lastTx.landSurface ? ` (${lastTx.landSurface} m²)` : ""}`, evidence: [ev] });
    // Vente suivie d'un dépôt / d'une autorisation : enchaînement typique achat → travaux
    const after = constructive.find((p) => {
      const d = permitDate(p);
      if (!d) return false;
      const gap = (new Date(d).getTime() - new Date(lastTx.date).getTime()) / DAY;
      return gap >= 0 && gap <= 548;
    });
    if (after) add({ code: "sale_then_permit", detail: `Autorisation de travaux obtenue ${Math.round((new Date(permitDate(after)!).getTime() - new Date(lastTx.date).getTime()) / (DAY * 30))} mois après l'achat`, evidence: [ev, permitEvidence(after)] });
  }

  // ---------------------------------------------------------------- Bâti / énergie
  const year = b.property.constructionYear;
  const yearSource = b.property.constructionYearSource ?? "source inconnue";
  const propEv: Evidence = { sourceId: yearSource === "dpe" ? "ademe_dpe" : yearSource, table: "properties", recordId: b.property.id, label: `Année de construction (${yearSource})` };
  if (year && !newBuild.length) {
    if (year < 1975) add({ code: "old_building_pre1975", value: year, detail: `Construit en ${year} (avant 1975)`, evidence: [propEv] });
    else if (year < 1991) add({ code: "old_building_1975_1990", value: year, detail: `Construit en ${year}`, evidence: [propEv] });
  }
  const dpes = [...b.diagnostics].sort((x, y) => y.date.localeCompare(x.date));
  const lastDpe = dpes[0];
  if (lastDpe) {
    const ev: Evidence = { sourceId: lastDpe.sourceId, table: "energy_diagnostics", recordId: lastDpe.id, label: `DPE ${lastDpe.externalId}` };
    if (lastDpe.energyLabel === "F" || lastDpe.energyLabel === "G") add({ code: "poor_dpe", detail: `Étiquette énergie ${lastDpe.energyLabel} (logement énergivore)`, evidence: [ev] });
    if (daysBetween(lastDpe.date, now) <= 183) add({ code: "recent_dpe", detail: `DPE établi le ${lastDpe.date} (préalable courant à une vente ou une location)`, evidence: [ev] });
    if (!year && lastDpe.constructionPeriod && /^(avant 1948|1948-1974)$/.test(lastDpe.constructionPeriod))
      add({ code: "old_building_pre1975", detail: `Période de construction : ${lastDpe.constructionPeriod}`, evidence: [ev] });
    if (lastDpe.heatingEnergy?.toLowerCase().includes("lectricit") && ["E", "F", "G"].includes(lastDpe.energyLabel ?? ""))
      add({ code: "electric_heating_poor", detail: `Chauffage électrique et étiquette ${lastDpe.energyLabel}`, evidence: [ev] });
  }

  // ---------------------------------------------------------------- Annonces
  for (const l of b.listings) {
    const ev: Evidence = { sourceId: l.sourceId, table: "real_estate_listings", recordId: l.id, label: `Annonce ${l.externalId}` };
    if (l.availability === "available") add({ code: "listing_active", detail: `Annonce en ligne${l.date ? ` depuis le ${l.date}` : ""}`, evidence: [ev] });
    for (const k of analyzeText(l.description)) {
      keywords.push(`${k.label} : ${k.excerpt}`);
      const code = k.tag === "renovation_complete" ? "listing_full_renovation" : k.tag === "works_needed" ? "listing_works" : k.tag === "electrical_upgrade" ? "listing_electrical" : null;
      if (code && !signals.some((s) => s.code === code)) add({ code, detail: `${k.label} — ${k.excerpt}`, evidence: [ev] });
    }
  }

  // ---------------------------------------------------------------- Qualité des données
  const dates = [
    ...active.map((p) => p.worksStartDate ?? permitDate(p)),
    ...permits.map(permitDate),
    ...txs.map((t) => t.date),
    ...dpes.map((d) => d.date),
    ...b.listings.map((l) => l.date),
  ].filter((d): d is string => !!d);
  const lastEventDate = dates.sort().at(-1) ?? null;
  if (lastEventDate) {
    const age = daysBetween(lastEventDate, now);
    if (age <= 90) add({ code: "recency_90", detail: `Dernier événement il y a ${age} jours`, evidence: [] });
    else if (age <= 180) add({ code: "recency_180", detail: `Dernier événement il y a ${age} jours`, evidence: [] });
    else if (age > 1095) add({ code: "stale", detail: `Dernier événement il y a plus de 3 ans (${lastEventDate})`, evidence: [] });
  }
  if (!b.property.hasLocation) add({ code: "no_location", detail: "Bien non localisé précisément", evidence: [] });
  const allMethods = [...b.permits, ...b.transactions, ...b.diagnostics, ...b.listings].map((e) => e.matchMethod);
  if (allMethods.includes("proximity")) add({ code: "weak_match", detail: "Rapprochement d'au moins un événement par simple proximité géographique", evidence: [] });
  if (lastTx?.builtSurface && lastDpe?.livingArea && lastTx.propertyType === "maison") {
    const ratio = lastTx.builtSurface / lastDpe.livingArea;
    if (ratio < 0.6 || ratio > 1.6) add({ code: "inconsistent_data", detail: `Surfaces incohérentes entre DVF (${lastTx.builtSurface} m²) et DPE (${lastDpe.livingArea} m²)`, evidence: [] });
  }

  return { signals, keywords, lastEventDate };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

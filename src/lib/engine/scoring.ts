/**
 * Moteur de scoring explicable (0 à 100).
 *
 * Le score mesure la PROBABILITÉ QU'UN BESOIN EXISTE pour le métier — pas la probabilité
 * de signer un contrat. Chaque point est justifié par un facteur relié à un enregistrement source.
 */
import { detectSignals, permitDate } from "./signals";
import { CATEGORY_LABELS, hasSignal, type CategoryCode, type TradeDefinition } from "./trades";
import type { AnalysisResult, Confidence, Priority, PropertyBundle, ScoreFactor, Signal, VerifiedFact } from "./types";

export function priorityFromScore(score: number): Priority {
  if (score >= 80) return "very_high";
  if (score >= 60) return "high";
  if (score >= 40) return "medium";
  return "low";
}

export const PRIORITY_LABELS: Record<Priority, string> = {
  very_high: "Très intéressante",
  high: "Intéressante",
  medium: "À surveiller",
  low: "Faible potentiel",
};

const fmtEur = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;
const roundTo = (n: number, step = 100) => Math.round(n / step) * step;

export function categorize(signals: Signal[]): CategoryCode {
  const has = (c: string) => hasSignal(signals, c);
  if (has("permit_cancelled") && !has("recent_transaction")) return "vente";
  if (has("commercial_premises")) return "local_professionnel";
  if (has("new_construction")) return "construction_neuve";
  if (has("extension") || has("elevation") || has("transformation")) return "extension";
  if (has("permit_dp_authorized") || has("permit_pc_authorized")) {
    if (has("pool") || has("garage") || has("veranda")) return "installations_specifiques";
    return "extension";
  }
  if (has("permit_pa")) return "amenagement";
  if (has("permit_demolition")) return "demolition";
  if (has("land_purchase")) return "construction_neuve";
  if (
    has("old_building_pre1975") || has("old_building_1975_1990") || has("poor_dpe") || has("listing_works") ||
    has("listing_full_renovation") || has("listing_electrical")
  )
    return "renovation";
  return "vente";
}

function projectTypes(b: PropertyBundle, signals: Signal[], category: CategoryCode): string[] {
  const t = new Set<string>();
  const has = (c: string) => hasSignal(signals, c);
  if (has("new_construction") || category === "construction_neuve") t.add("construction");
  if (has("extension") || has("elevation")) t.add("extension");
  if (category === "renovation") t.add("renovation");
  if (has("permit_demolition")) t.add("demolition");
  if (has("transformation")) t.add("transformation");
  if (b.transactions.length) t.add("vente");
  if (b.permits.some((p) => p.authorizationType === "PC")) t.add("permis");
  if (b.permits.some((p) => p.authorizationType === "DP")) t.add("declaration");
  if (b.permits.some((p) => p.authorizationType === "PA")) t.add("amenagement");
  if (b.listings.length) t.add("annonce");
  return [...t];
}

function mainPermit(b: PropertyBundle) {
  const active = b.permits.filter((p) => ["authorized", "started", "filed", "under_review"].includes(p.status));
  return (active.length ? active : b.permits).sort((x, y) => (permitDate(y) ?? "").localeCompare(permitDate(x) ?? ""))[0];
}

function buildNeeds(trade: TradeDefinition, category: CategoryCode, signals: Signal[]): string[] {
  const has = (c: string) => hasSignal(signals, c);
  const n = trade.needs;
  const out: string[] = [];
  const push = (k: string) => out.push(...(n[k] ?? []));
  if (category === "construction_neuve") {
    if (has("multi_units_small") || has("multi_units_large")) push("construction_collective");
    else push("construction_neuve");
  } else if (category === "renovation") {
    if (has("old_building_pre1975") || has("old_building_1975_1990") || has("listing_electrical")) push("renovation_old");
    if (has("poor_dpe") || has("electric_heating_poor")) push("renovation_energy");
    if (!out.length) push("renovation");
  } else push(category);
  if (has("elevation")) push("elevation");
  if (has("transformation") && category !== "extension") push("transformation");
  if (has("pool")) push("pool");
  if (has("garage")) push("garage");
  if (has("veranda")) push("veranda");
  return [...new Set(out)];
}

function buildEstimate(trade: TradeDefinition, category: CategoryCode, signals: Signal[], b: PropertyBundle): AnalysisResult["estimate"] {
  const r = trade.ratios;
  const value = (c: string) => signals.find((s) => s.code === c)?.value;
  const has = (c: string) => hasSignal(signals, c);
  let min = 0;
  let max = 0;
  const basis: string[] = [];
  const addRange = (range: [number, number] | undefined, qty: number, label: string, unit: string) => {
    if (!range || !qty) return;
    min += range[0] * qty;
    max += range[1] * qty;
    basis.push(`${label} × ${range[0]}–${range[1]} ${unit}`);
  };
  const units = value("multi_units_large") ?? value("multi_units_small");
  if (category === "construction_neuve") {
    if (units && units >= 2) addRange(r.collective_unit, units, `${units} logements`, "€/logement");
    else if (value("new_construction")) addRange(r.new_house_m2, value("new_construction")!, `${value("new_construction")} m² créés`, "€/m²");
  } else if (category === "extension") {
    const s = value("extension");
    if (s) addRange(r.extension_m2, s, `${s} m² créés`, "€/m²");
  } else if (category === "local_professionnel") {
    const s = value("commercial_premises");
    if (s) addRange(r.commercial_m2, s, `${s} m² de locaux`, "€/m²");
  } else if (category === "renovation") {
    const surface = b.property.surface;
    if (surface && (has("old_building_pre1975") || has("listing_full_renovation"))) {
      addRange(r.renovation_full_m2, surface, `${surface} m² (si rénovation complète)`, "€/m²");
    } else if (r.renovation_partial) {
      min += r.renovation_partial[0];
      max += r.renovation_partial[1];
      basis.push(`forfait mise en sécurité / rénovation partielle ${r.renovation_partial[0]}–${r.renovation_partial[1]} €`);
    }
  } else if (category === "vente" && r.small_works) {
    min += r.small_works[0];
    max += r.small_works[1];
    basis.push(`forfait petits travaux ${r.small_works[0]}–${r.small_works[1]} €`);
  }
  for (const [sig, key, label] of [["pool", "pool", "piscine"], ["garage", "garage", "garage / IRVE"], ["veranda", "veranda", "véranda"]] as const) {
    if (has(sig) && r[key]) {
      min += r[key][0];
      max += r[key][1];
      basis.push(`${label} ${r[key][0]}–${r[key][1]} €`);
    }
  }
  if (!basis.length) return null;
  return {
    min: roundTo(min),
    max: roundTo(max),
    basis: `${basis.join(" + ")}. Fourchette indicative issue de ratios paramétrables, non contractuelle.`,
  };
}

function buildFacts(b: PropertyBundle): VerifiedFact[] {
  const facts: VerifiedFact[] = [];
  for (const p of b.permits) {
    const num = p.externalId.split(":").pop();
    facts.push({ label: `Dossier ${p.authorizationType} n° ${num}`, value: `${STATUS_LABELS[p.status] ?? p.status}${p.description ? ` — ${p.description}` : ""}`, sourceId: p.sourceId, date: permitDate(p) });
    if (p.worksStartDate) facts.push({ label: `Ouverture de chantier (${num})`, value: p.worksStartDate, sourceId: p.sourceId, date: p.worksStartDate });
    if (p.applicantName) facts.push({ label: "Demandeur (personne morale)", value: `${p.applicantName}${p.applicantSiren ? ` — SIREN ${p.applicantSiren}` : ""}`, sourceId: p.sourceId, date: permitDate(p) });
  }
  for (const t of b.transactions) {
    facts.push({
      label: `${t.nature} (${t.propertyType ?? "bien"})`,
      value: [t.price ? fmtEur(t.price) : null, t.builtSurface ? `${t.builtSurface} m² bâtis` : null, t.rooms ? `${t.rooms} pièces` : null, t.landSurface ? `terrain ${t.landSurface} m²` : null].filter(Boolean).join(" — ") || "montant non communiqué",
      sourceId: t.sourceId,
      date: t.date,
    });
  }
  for (const d of b.diagnostics) {
    facts.push({
      label: `DPE n° ${d.externalId}`,
      value: [`étiquette ${d.energyLabel ?? "?"}`, d.buildingType, d.livingArea ? `${d.livingArea} m²` : null, d.constructionYear ? `construit en ${d.constructionYear}` : d.constructionPeriod ? `période ${d.constructionPeriod}` : null, d.heatingEnergy ? `chauffage ${d.heatingEnergy}` : null].filter(Boolean).join(" — "),
      sourceId: d.sourceId,
      date: d.date,
    });
  }
  for (const l of b.listings) {
    facts.push({ label: "Annonce", value: [l.price ? fmtEur(l.price) : null, l.surface ? `${l.surface} m²` : null, l.availability].filter(Boolean).join(" — "), sourceId: l.sourceId, date: l.date });
  }
  if (b.property.constructionYear && b.property.constructionYearSource === "bdnb")
    facts.push({ label: "Année de construction", value: String(b.property.constructionYear), sourceId: "bdnb", date: null });
  if (b.property.parcelRefs.length) facts.push({ label: "Parcelle(s) cadastrale(s)", value: b.property.parcelRefs.join(", "), sourceId: "dvf", date: null });
  return facts;
}

export const STATUS_LABELS: Record<string, string> = {
  filed: "Déposé", under_review: "En instruction", authorized: "Accepté", refused: "Refusé", withdrawn: "Retiré",
  cancelled: "Annulé", started: "Accepté — chantier ouvert", completed: "Accepté — travaux achevés", unknown: "Inconnu",
};

function buildUnknowns(b: PropertyBundle, signals: Signal[]): string[] {
  const u = [
    "État réel de l'installation électrique (aucune source publique ne le renseigne ; jamais inspecté)",
    "Identité et coordonnées du propriétaire (non collectées — RGPD)",
    "Intention réelle du propriétaire de réaliser des travaux",
  ];
  if (!b.property.constructionYear && !hasSignal(signals, "new_construction")) u.push("Année de construction");
  if (!b.property.surface) u.push("Surface du bien");
  if (!b.permits.length) u.push("Existence d'un projet de travaux déclaré en mairie");
  const mp = mainPermit(b);
  if (mp && mp.status === "authorized") u.push("Date d'ouverture du chantier");
  if (mp && ["authorized", "started"].includes(mp.status)) u.push("Entreprises déjà retenues pour le lot électricité");
  if (!b.property.hasLocation) u.push("Localisation précise");
  if (b.transactions.length) u.push("Identité de l'acquéreur (non publiée par DVF)");
  return u;
}

function buildAction(b: PropertyBundle, signals: Signal[], category: CategoryCode): string {
  const has = (c: string) => hasSignal(signals, c);
  const mp = mainPermit(b);
  const parts: string[] = [];
  if (has("permit_cancelled")) return "Dossier annulé : aucune action, à surveiller en cas de nouveau dépôt.";
  if (has("permit_completed") && !has("recent_transaction")) return "Travaux achevés : potentiel résiduel faible (domotique, IRVE, éclairage extérieur).";
  if (mp && mp.status === "authorized") parts.push("Chantier autorisé non démarré : fenêtre idéale pour se positionner auprès du maître d'ouvrage, du constructeur ou de l'architecte.");
  if (mp && mp.status === "started") parts.push("Chantier ouvert : le gros œuvre précède le second œuvre — contacter rapidement l'entreprise générale ou le maître d'ouvrage.");
  const legal = b.permits.find((p) => p.applicantName);
  if (legal) parts.push(`Maître d'ouvrage professionnel : ${legal.applicantName}${legal.applicantSiren ? ` (SIREN ${legal.applicantSiren})` : ""} — prospection B2B possible via ses coordonnées professionnelles publiques.`);
  else if (b.permits.length) parts.push("Demandeur particulier non publié : prospection non nominative (courrier « au propriétaire », partenariats constructeurs / architectes), dans le respect du RGPD.");
  if (category === "renovation" || (has("recent_transaction") && !b.permits.length))
    parts.push("Bien récemment vendu ou diagnostiqué : les travaux interviennent souvent dans les mois qui suivent l'achat — prospection locale non intrusive, partenariats avec les agences et notaires du secteur.");
  if (has("permit_pa")) parts.push("Lotissement : se faire référencer auprès de l'aménageur et des constructeurs de maisons individuelles.");
  return parts.join(" ") || "Surveiller l'évolution du bien (nouveau permis, vente, annonce).";
}

function buildTitle(b: PropertyBundle, category: CategoryCode, signals: Signal[]): string {
  const v = (c: string) => signals.find((s) => s.code === c)?.value;
  const city = b.property.city ?? b.property.communeCode;
  const type = b.property.propertyType && b.property.propertyType !== "inconnu" ? b.property.propertyType : "bien";
  const units = v("multi_units_large") ?? v("multi_units_small");
  switch (category) {
    case "construction_neuve":
      if (units) return `Construction de ${units} logements — ${city}`;
      if (hasSignal(signals, "new_construction")) return `Construction neuve${v("new_construction") ? ` ${v("new_construction")} m²` : ""} — ${city}`;
      return `Terrain acheté, construction probable — ${city}`;
    case "extension":
      return `${hasSignal(signals, "elevation") ? "Surélévation" : hasSignal(signals, "transformation") ? "Transformation" : "Extension"}${v("extension") ? ` ${v("extension")} m²` : ""} — ${type} — ${city}`;
    case "local_professionnel":
      return `Locaux professionnels${v("commercial_premises") ? ` ${v("commercial_premises")} m²` : ""} — ${city}`;
    case "installations_specifiques":
      return `Travaux annexes (${["pool", "garage", "veranda"].filter((c) => hasSignal(signals, c)).map((c) => ({ pool: "piscine", garage: "garage", veranda: "véranda" })[c]).join(", ")}) — ${city}`;
    case "renovation": {
      const y = b.property.constructionYear;
      return `${type.charAt(0).toUpperCase() + type.slice(1)}${y ? ` de ${y}` : " ancien(ne)"}${b.property.surface ? `, ${b.property.surface} m²` : ""} — rénovation potentielle — ${city}`;
    }
    case "demolition":
      return `Démolition (reconstruction probable) — ${city}`;
    case "amenagement":
      return `Lotissement / aménagement — ${city}`;
    default:
      return `${type.charAt(0).toUpperCase() + type.slice(1)} vendu(e) — ${city}`;
  }
}

function buildConfidence(b: PropertyBundle, signals: Signal[]): { level: Confidence; reasons: string[] } {
  let pts = 0;
  const reasons: string[] = [];
  const official = b.permits.length > 0 || b.transactions.length > 0;
  if (official) {
    pts += 2;
    reasons.push("Au moins un acte officiel (autorisation d'urbanisme ou vente enregistrée)");
  } else {
    reasons.push("Uniquement des signaux indirects (DPE, annonce)");
  }
  const sources = new Set([...b.permits, ...b.transactions, ...b.diagnostics, ...b.listings].map((e) => e.sourceId));
  if (sources.size >= 2) {
    pts += 1;
    reasons.push(`${sources.size} sources concordantes`);
  }
  if (hasSignal(signals, "weak_match")) {
    pts -= 1;
    reasons.push("Rapprochement par proximité géographique uniquement");
  }
  if (hasSignal(signals, "no_location")) {
    pts -= 1;
    reasons.push("Localisation imprécise");
  }
  if (hasSignal(signals, "inconsistent_data")) {
    pts -= 1;
    reasons.push("Incohérences entre sources");
  }
  return { level: pts >= 3 ? "high" : pts >= 2 ? "medium" : "low", reasons };
}

/** Analyse complète d'un bien pour un métier. Fonction pure (testée unitairement). */
export function analyzeBundle(b: PropertyBundle, trade: TradeDefinition, now = new Date()): AnalysisResult {
  const { signals, keywords, lastEventDate } = detectSignals(b, now);
  const factors: ScoreFactor[] = [];
  for (const s of signals) {
    const def = trade.factors[s.code];
    if (!def || def.points === 0) continue;
    factors.push({ code: s.code, label: def.label, points: def.points, detail: s.detail, evidence: s.evidence });
  }
  const raw = factors.reduce((acc, f) => acc + f.points, 0);
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const category = categorize(signals);
  const confidence = buildConfidence(b, signals);
  return {
    score,
    priority: priorityFromScore(score),
    category,
    projectTypes: projectTypes(b, signals, category),
    title: buildTitle(b, category, signals),
    needs: buildNeeds(trade, category, signals),
    estimate: buildEstimate(trade, category, signals, b),
    confidence: confidence.level,
    confidenceReasons: confidence.reasons,
    factors: factors.sort((x, y) => y.points - x.points),
    verifiedFacts: buildFacts(b),
    unknowns: buildUnknowns(b, signals),
    recommendedAction: buildAction(b, signals, category),
    isCancelled: hasSignal(signals, "permit_cancelled"),
    lastEventDate,
    keywords,
    sources: [...new Set([...b.permits, ...b.transactions, ...b.diagnostics, ...b.listings].map((e) => e.sourceId))],
  };
}

export { CATEGORY_LABELS };

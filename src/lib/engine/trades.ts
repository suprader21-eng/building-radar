/**
 * Définition des métiers. Chaque métier possède ses pondérations, ses catégories de travaux,
 * ses besoins potentiels et ses ratios d'estimation. Ajouter un métier = ajouter une entrée
 * dans TRADES (aucune modification du moteur).
 */
import type { Signal } from "./types";

export interface FactorDef {
  label: string;
  points: number;
}

export type CategoryCode =
  | "construction_neuve"
  | "extension"
  | "local_professionnel"
  | "installations_specifiques"
  | "renovation"
  | "demolition"
  | "amenagement"
  | "vente";

export const CATEGORY_LABELS: Record<CategoryCode, string> = {
  construction_neuve: "Construction neuve",
  extension: "Extension et agrandissement",
  local_professionnel: "Local professionnel",
  installations_specifiques: "Installations spécifiques",
  renovation: "Rénovation potentielle",
  demolition: "Démolition / reconstruction",
  amenagement: "Lotissement / aménagement",
  vente: "Vente immobilière",
};

export interface TradeDefinition {
  code: string;
  name: string;
  description: string;
  enabled: boolean;
  /** Points par signal (configurables par l'utilisateur). */
  factors: Record<string, FactorDef>;
  /** Score minimal pour créer une opportunité. */
  minScore: number;
  /** Besoins potentiels par catégorie / signal. */
  needs: Partial<Record<CategoryCode | string, string[]>>;
  /** Ratios indicatifs (€/m², €/logement ou forfait [min, max]). */
  ratios: Record<string, [number, number]>;
  workCategories: string[];
}

/** Facteurs communs (qualité des données, fraîcheur) partagés par tous les métiers. */
const COMMON_FACTORS: Record<string, FactorDef> = {
  recency_90: { label: "Informations très récentes (< 3 mois)", points: 10 },
  recency_180: { label: "Informations récentes (< 6 mois)", points: 5 },
  status_changed_recently: { label: "Changement de statut récent", points: 3 },
  stale: { label: "Informations anciennes (> 3 ans)", points: -15 },
  no_location: { label: "Localisation imprécise", points: -10 },
  weak_match: { label: "Rapprochement incertain (proximité)", points: -5 },
  inconsistent_data: { label: "Données contradictoires entre sources", points: -10 },
  permit_completed: { label: "Travaux déjà achevés", points: -25 },
  permit_cancelled: { label: "Autorisation annulée ou abandonnée", points: -60 },
};

export const ELECTRICITE: TradeDefinition = {
  code: "electricite",
  name: "Électricité",
  description: "Installations électriques neuves, rénovation et mise en sécurité, courants faibles, IRVE, chauffage électrique.",
  enabled: true,
  minScore: 30,
  factors: {
    permit_pc_authorized: { label: "Permis de construire accepté", points: 25 },
    permit_dp_authorized: { label: "Déclaration préalable acceptée", points: 15 },
    permit_pa: { label: "Permis d'aménager (futurs lots à construire)", points: 10 },
    permit_demolition: { label: "Permis de démolir (reconstruction probable)", points: 5 },
    new_construction: { label: "Construction neuve", points: 25 },
    extension: { label: "Extension de la surface habitable", points: 20 },
    elevation: { label: "Surélévation", points: 5 },
    transformation: { label: "Transformation / changement de destination", points: 15 },
    multi_units_small: { label: "Projet de 2 à 9 logements", points: 5 },
    multi_units_large: { label: "Projet de 10 logements ou plus", points: 10 },
    commercial_premises: { label: "Création de locaux professionnels", points: 15 },
    permit_started: { label: "Chantier ouvert (second œuvre à venir)", points: 5 },
    pool: { label: "Piscine (alimentation, éclairage)", points: 3 },
    garage: { label: "Garage (motorisation, IRVE)", points: 3 },
    veranda: { label: "Véranda (éclairage, chauffage)", points: 2 },
    legal_entity_applicant: { label: "Maître d'ouvrage professionnel identifiable", points: 3 },
    recent_transaction: { label: "Transaction immobilière récente (< 18 mois)", points: 15 },
    transaction_older: { label: "Transaction immobilière (18 à 36 mois)", points: 5 },
    vefa_sale: { label: "Vente sur plan (installation par le promoteur)", points: -5 },
    land_purchase: { label: "Achat de terrain (construction probable)", points: 10 },
    sale_then_permit: { label: "Travaux autorisés après un achat", points: 10 },
    old_building_pre1975: { label: "Bâti antérieur à 1975 (installation potentiellement ancienne)", points: 12 },
    old_building_1975_1990: { label: "Bâti 1975-1990", points: 5 },
    poor_dpe: { label: "DPE F ou G (rénovation énergétique probable)", points: 10 },
    electric_heating_poor: { label: "Chauffage électrique peu performant", points: 5 },
    recent_dpe: { label: "DPE récent (vente ou location probable)", points: 8 },
    listing_active: { label: "Bien actuellement en vente", points: 5 },
    listing_works: { label: "Annonce : travaux à prévoir", points: 20 },
    listing_full_renovation: { label: "Annonce : rénovation complète", points: 25 },
    listing_electrical: { label: "Annonce : électricité à reprendre", points: 15 },
    ...COMMON_FACTORS,
  },
  needs: {
    construction_neuve: [
      "Installation électrique complète conforme NF C 15-100",
      "Tableau de répartition, GTL, mise à la terre et liaisons équipotentielles",
      "Pré-équipement de recharge de véhicules électriques (obligatoire en neuf avec stationnement)",
      "Attestation de conformité Consuel",
    ],
    construction_collective: [
      "Distribution électrique des logements et des parties communes",
      "Colonnes montantes / branchements (coordination Enedis)",
      "Interphonie / contrôle d'accès",
      "Éclairage des parties communes et extérieurs",
      "Pré-équipement IRVE des parkings",
      "Alimentation VMC",
    ],
    extension: [
      "Création de circuits pour les surfaces créées",
      "Vérification de la capacité du tableau et de la puissance souscrite",
      "Éclairage, prises et chauffage des nouvelles pièces",
    ],
    elevation: ["Équipement électrique complet de l'étage créé"],
    transformation: ["Reprise de l'installation selon le nouvel usage (pièces de vie, locaux)"],
    local_professionnel: [
      "Installation électrique tertiaire",
      "Éclairage professionnel",
      "Réseau informatique / courants faibles",
      "Alarme, vidéosurveillance, contrôle d'accès",
      "Exigences ERP éventuelles (à vérifier)",
    ],
    renovation_old: [
      "Diagnostic de l'installation (état réel inconnu : aucune inspection)",
      "Mise en sécurité / mise aux normes NF C 15-100 potentielle",
      "Remplacement éventuel du tableau électrique",
    ],
    renovation_energy: ["Chauffage électrique performant ou raccordement de pompe à chaleur", "Ventilation (VMC)"],
    renovation: ["Travaux électriques liés au projet du nouveau propriétaire (à qualifier)"],
    pool: ["Alimentation et protection du local technique de piscine, éclairage"],
    garage: ["Motorisation de porte, éclairage, borne de recharge (IRVE)"],
    veranda: ["Éclairage, prises et chauffage de la véranda"],
    demolition: ["Dépose et consignation avant démolition", "Reconstruction probable : installation neuve (à confirmer par un permis)"],
    amenagement: ["Futures maisons individuelles du lotissement (permis à venir)", "Éclairage et réseaux du lotissement (marché aménageur)"],
    vente: ["Petits travaux possibles après acquisition (domotique, éclairage, IRVE)"],
  },
  ratios: {
    new_house_m2: [80, 120],
    collective_unit: [4000, 7000],
    extension_m2: [70, 110],
    commercial_m2: [60, 110],
    renovation_full_m2: [90, 140],
    renovation_partial: [1500, 4000],
    pool: [800, 2500],
    garage: [1200, 2500],
    veranda: [500, 1500],
    small_works: [300, 1500],
  },
  workCategories: [
    "Construction neuve", "Rénovation électrique", "Mise aux normes NF C 15-100", "Extension / agrandissement",
    "Domotique", "Éclairage", "Réseau informatique", "Motorisation de portails", "Interphonie", "Vidéosurveillance",
    "VMC", "Bornes de recharge", "Chauffage électrique",
  ],
};

/**
 * Métiers additionnels : structure prête (pondérations, besoins, ratios de base),
 * désactivés tant que leurs règles n'ont pas été validées avec des professionnels.
 */
function derivedTrade(code: string, name: string, description: string, overrides: Partial<Record<string, number>>, needs: TradeDefinition["needs"], ratios: TradeDefinition["ratios"], workCategories: string[]): TradeDefinition {
  const factors: Record<string, FactorDef> = {};
  for (const [k, v] of Object.entries(ELECTRICITE.factors)) factors[k] = { ...v, points: overrides[k] ?? v.points };
  return { code, name, description, enabled: false, minScore: 30, factors, needs, ratios, workCategories };
}

export const TRADES: TradeDefinition[] = [
  ELECTRICITE,
  derivedTrade("plomberie", "Plomberie", "Réseaux d'eau, sanitaires, évacuations.", { pool: 6, extension: 15, listing_electrical: 0 },
    { construction_neuve: ["Réseaux d'alimentation et d'évacuation", "Équipements sanitaires"], extension: ["Création de points d'eau"], renovation_old: ["Remplacement de canalisations anciennes (plomb, acier) potentiel"] },
    { new_house_m2: [60, 100], extension_m2: [40, 80], collective_unit: [5000, 9000] }, ["Sanitaires", "Réseaux", "Chauffe-eau"]),
  derivedTrade("chauffage", "Chauffage", "Chaudières, pompes à chaleur, émetteurs.", { poor_dpe: 20, electric_heating_poor: 10, listing_electrical: 0 },
    { construction_neuve: ["Système de chauffage RE2020 (PAC le plus souvent)"], renovation_energy: ["Remplacement du générateur de chauffage"] },
    { new_house_m2: [70, 120], renovation_full_m2: [60, 120] }, ["Pompe à chaleur", "Chaudière", "Plancher chauffant"]),
  derivedTrade("climatisation", "Climatisation", "Climatisation et PAC air-air.", { listing_electrical: 0 }, { construction_neuve: ["Climatisation / PAC air-air"] }, { new_house_m2: [40, 80] }, ["Climatisation"]),
  derivedTrade("menuiserie", "Menuiserie", "Menuiseries intérieures et extérieures.", { poor_dpe: 15, listing_electrical: 0 }, { construction_neuve: ["Menuiseries extérieures et intérieures"], renovation_energy: ["Remplacement des menuiseries"] }, { new_house_m2: [80, 150] }, ["Fenêtres", "Portes", "Volets"]),
  derivedTrade("maconnerie", "Maçonnerie", "Gros œuvre, extensions.", { extension: 25, new_construction: 30, permit_started: -10, listing_electrical: 0 }, { construction_neuve: ["Gros œuvre"], extension: ["Fondations, murs de l'extension"] }, { new_house_m2: [400, 700] }, ["Gros œuvre", "Extensions"]),
  derivedTrade("couverture", "Couverture", "Toitures, zinguerie.", { elevation: 20, listing_electrical: 0 }, { construction_neuve: ["Couverture"], elevation: ["Nouvelle toiture"] }, { new_house_m2: [100, 180] }, ["Toiture", "Zinguerie"]),
  derivedTrade("isolation", "Isolation", "Isolation thermique.", { poor_dpe: 25, listing_electrical: 0 }, { renovation_energy: ["Isolation des murs, combles, planchers"] }, { renovation_full_m2: [50, 120] }, ["ITE", "ITI", "Combles"]),
  derivedTrade("peinture", "Peinture", "Peinture et revêtements muraux.", { recent_transaction: 20, listing_electrical: 0 }, { renovation: ["Peinture intérieure"] }, { renovation_full_m2: [20, 45] }, ["Peinture"]),
  derivedTrade("carrelage", "Carrelage", "Carrelage et faïence.", { listing_electrical: 0 }, { construction_neuve: ["Carrelage des pièces humides"] }, { new_house_m2: [30, 60] }, ["Carrelage"]),
  derivedTrade("plaquisterie", "Plâtrerie / plaquisterie", "Cloisons, doublages, faux plafonds.", { listing_electrical: 0 }, { construction_neuve: ["Cloisons et doublages"], extension: ["Cloisonnement de l'extension"] }, { new_house_m2: [35, 60] }, ["Cloisons", "Plafonds"]),
  derivedTrade("domotique", "Domotique", "Maison connectée, automatismes.", { new_construction: 20, listing_electrical: 5 }, { construction_neuve: ["Pilotage chauffage, volets, éclairage"] }, { new_house_m2: [15, 40] }, ["Domotique"]),
  derivedTrade("irve", "Bornes de recharge (IRVE)", "Installation de bornes de recharge.", { garage: 15, multi_units_large: 20, listing_electrical: 0 }, { construction_neuve: ["Pré-équipement et bornes IRVE"], garage: ["Borne de recharge"] }, { garage: [1200, 2500], collective_unit: [800, 1800] }, ["Bornes", "Pré-équipement"]),
  derivedTrade("videosurveillance", "Vidéosurveillance", "Sécurité, alarmes, contrôle d'accès.", { commercial_premises: 25, multi_units_large: 15, listing_electrical: 0 }, { local_professionnel: ["Vidéosurveillance, alarme, contrôle d'accès"] }, { commercial_m2: [10, 30] }, ["Caméras", "Alarmes"]),
];

export const tradeByCode = (code: string) => TRADES.find((t) => t.code === code) ?? ELECTRICITE;

export interface ScoringOverrides {
  weights?: Record<string, number>;
  minScore?: number;
  ratios?: Record<string, [number, number]>;
}

/** Applique les surcharges utilisateur (pondérations, seuil, ratios). */
export function effectiveTrade(trade: TradeDefinition, overrides?: ScoringOverrides | null): TradeDefinition {
  if (!overrides) return trade;
  const factors: Record<string, FactorDef> = {};
  for (const [k, v] of Object.entries(trade.factors)) {
    const w = overrides.weights?.[k];
    factors[k] = { ...v, points: typeof w === "number" && Number.isFinite(w) ? Math.max(-100, Math.min(100, w)) : v.points };
  }
  return {
    ...trade,
    factors,
    minScore: overrides.minScore ?? trade.minScore,
    ratios: { ...trade.ratios, ...(overrides.ratios ?? {}) },
  };
}

export function hasSignal(signals: Signal[], code: string) {
  return signals.some((s) => s.code === code);
}

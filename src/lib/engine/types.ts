/** Types partagés du moteur d'analyse. */

export interface PermitEvent {
  id: string;
  sourceId: string;
  externalId: string;
  dataset: string;
  authorizationType: string;
  status: string;
  submissionDate: string | null;
  decisionDate: string | null;
  worksStartDate: string | null;
  completionDate: string | null;
  description: string | null;
  projectNature: string | null;
  isNewConstruction: boolean | null;
  isExtension: boolean | null;
  isElevation: boolean | null;
  addsLevels: boolean | null;
  housingUnitsCreated: number | null;
  housingType: string | null;
  surfaceCreated: number | null;
  surfaceBefore: number | null;
  landArea: number | null;
  hasPool: boolean | null;
  hasGarage: boolean | null;
  hasVeranda: boolean | null;
  isSocialHousing: boolean | null;
  applicantName: string | null;
  applicantSiren: string | null;
  matchMethod: string | null;
  geocodeScore: number | null;
  statusChanges: { old: string | null; new: string; at: string }[];
}

export interface TransactionEvent {
  id: string;
  sourceId: string;
  externalId: string;
  date: string;
  nature: string;
  price: number | null;
  propertyType: string | null;
  builtSurface: number | null;
  landSurface: number | null;
  rooms: number | null;
  matchMethod: string | null;
}

export interface DiagnosticEvent {
  id: string;
  sourceId: string;
  externalId: string;
  date: string;
  energyLabel: string | null;
  buildingType: string | null;
  constructionYear: number | null;
  constructionPeriod: string | null;
  livingArea: number | null;
  heatingEnergy: string | null;
  matchMethod: string | null;
}

export interface ListingEvent {
  id: string;
  sourceId: string;
  externalId: string;
  date: string | null;
  price: number | null;
  propertyType: string | null;
  surface: number | null;
  description: string | null;
  sourceUrl: string | null;
  availability: string;
  constructionYear: number | null;
  matchMethod: string | null;
}

export interface PropertySnapshot {
  id: string;
  communeCode: string;
  city: string | null;
  address: string | null;
  postalCode: string | null;
  propertyType: string | null;
  surface: number | null;
  constructionYear: number | null;
  constructionYearSource: string | null;
  parcelRefs: string[];
  hasLocation: boolean;
  locationSource: string | null;
}

export interface PropertyBundle {
  property: PropertySnapshot;
  permits: PermitEvent[];
  transactions: TransactionEvent[];
  diagnostics: DiagnosticEvent[];
  listings: ListingEvent[];
}

export interface Evidence {
  sourceId: string;
  table: "urban_planning_records" | "real_estate_transactions" | "energy_diagnostics" | "real_estate_listings" | "properties";
  recordId: string;
  label: string;
}

/** Un signal factuel détecté dans les données, indépendant du métier. */
export interface Signal {
  code: string;
  /** Valeur numérique utile au calcul (ex. nombre de logements) */
  value?: number;
  detail: string;
  evidence: Evidence[];
}

export interface ScoreFactor {
  code: string;
  label: string;
  points: number;
  detail: string;
  evidence: Evidence[];
}

export interface VerifiedFact {
  label: string;
  value: string;
  sourceId: string;
  date: string | null;
}

export type Priority = "very_high" | "high" | "medium" | "low";
export type Confidence = "high" | "medium" | "low";

export interface AnalysisResult {
  score: number;
  priority: Priority;
  category: string;
  projectTypes: string[];
  title: string;
  needs: string[];
  estimate: { min: number; max: number; basis: string } | null;
  confidence: Confidence;
  confidenceReasons: string[];
  factors: ScoreFactor[];
  verifiedFacts: VerifiedFact[];
  unknowns: string[];
  recommendedAction: string;
  isCancelled: boolean;
  lastEventDate: string | null;
  keywords: string[];
  sources: string[];
}

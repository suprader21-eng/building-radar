/** Libellés d'interface (français). */
export const PRIORITY = {
  very_high: { label: "Très élevée", short: "Très intéressante", color: "text-red-400 bg-red-500/10 border-red-500/30" },
  high: { label: "Élevée", short: "Intéressante", color: "text-orange-300 bg-orange-500/10 border-orange-500/30" },
  medium: { label: "Moyenne", short: "À surveiller", color: "text-sky-300 bg-sky-500/10 border-sky-500/30" },
  low: { label: "Faible", short: "Faible potentiel", color: "text-zinc-400 bg-zinc-500/10 border-zinc-500/30" },
} as const;
export type PriorityKey = keyof typeof PRIORITY;

export const CATEGORY: Record<string, { label: string; color: string; marker: string }> = {
  construction_neuve: { label: "Construction neuve", color: "text-emerald-300", marker: "#22c55e" },
  extension: { label: "Extension / agrandissement", color: "text-blue-300", marker: "#3b82f6" },
  local_professionnel: { label: "Local professionnel", color: "text-cyan-300", marker: "#06b6d4" },
  installations_specifiques: { label: "Installations spécifiques", color: "text-blue-300", marker: "#3b82f6" },
  renovation: { label: "Rénovation potentielle", color: "text-orange-300", marker: "#f97316" },
  demolition: { label: "Démolition / reconstruction", color: "text-zinc-300", marker: "#9ca3af" },
  amenagement: { label: "Lotissement / aménagement", color: "text-lime-300", marker: "#84cc16" },
  vente: { label: "Vente immobilière", color: "text-violet-300", marker: "#a855f7" },
};

export const PERMIT_STATUS: Record<string, string> = {
  filed: "Déposé", under_review: "En instruction", authorized: "Accepté", refused: "Refusé", withdrawn: "Retiré",
  cancelled: "Annulé", started: "Accepté — chantier ouvert", completed: "Accepté — travaux achevés", unknown: "Inconnu",
};

export const AUTH_TYPE: Record<string, string> = {
  PC: "Permis de construire", DP: "Déclaration préalable", PA: "Permis d'aménager", PD: "Permis de démolir", AUTRE: "Autre",
};

export const CRM_STATUS: { key: string; label: string; color: string }[] = [
  { key: "new", label: "Nouveau", color: "bg-blue-500" },
  { key: "to_contact", label: "À contacter", color: "bg-sky-400" },
  { key: "contacted", label: "Contacté", color: "bg-indigo-400" },
  { key: "waiting", label: "En attente", color: "bg-amber-400" },
  { key: "meeting", label: "Rendez-vous prévu", color: "bg-violet-400" },
  { key: "quote_sent", label: "Devis envoyé", color: "bg-orange-400" },
  { key: "won", label: "Gagné", color: "bg-emerald-500" },
  { key: "lost", label: "Perdu", color: "bg-red-500" },
  { key: "no_follow_up", label: "Sans suite", color: "bg-zinc-500" },
];
export const crmLabel = (k: string) => CRM_STATUS.find((s) => s.key === k)?.label ?? k;

export const SOURCE_STATUS: Record<string, { label: string; color: string }> = {
  connected: { label: "Connectée", color: "text-emerald-300 bg-emerald-500/10 border-emerald-500/30" },
  degraded: { label: "Dégradée", color: "text-amber-300 bg-amber-500/10 border-amber-500/30" },
  error: { label: "Erreur", color: "text-red-300 bg-red-500/10 border-red-500/30" },
  not_connected: { label: "Non connectée", color: "text-zinc-300 bg-zinc-500/10 border-zinc-500/30" },
  requires_key: { label: "Clé API requise", color: "text-amber-300 bg-amber-500/10 border-amber-500/30" },
  requires_partnership: { label: "Abonnement / partenariat requis", color: "text-violet-300 bg-violet-500/10 border-violet-500/30" },
  disabled: { label: "Désactivée", color: "text-zinc-400 bg-zinc-500/10 border-zinc-500/30" },
};

export const SOURCE_NAMES: Record<string, string> = {
  sitadel: "Sitadel (SDES)", dvf: "DVF (DGFiP)", ademe_dpe: "DPE (ADEME)", bdnb: "BDNB (CSTB)", listings_import: "Import d'annonces",
  listings_partner: "Annonces partenaire", geoplateforme_geocodage: "Géoplateforme IGN", apicarto_cadastre: "Cadastre IGN", geo_api: "geo.api.gouv.fr",
};

export const LAWFUL_BASIS: Record<string, string> = {
  consent: "Consentement de la personne",
  contract: "Exécution d'un contrat / mesures précontractuelles demandées",
  legitimate_interest_b2b: "Intérêt légitime (prospection B2B, contact professionnel)",
  public_professional_data: "Donnée professionnelle publique (annuaire d'entreprise)",
};

export const RUN_STATUS: Record<string, { label: string; color: string }> = {
  queued: { label: "En file d'attente", color: "text-sky-300 bg-sky-500/10 border-sky-500/30" },
  running: { label: "Synchronisation en cours", color: "text-blue-300 bg-blue-500/10 border-blue-500/30" },
  success: { label: "Terminée", color: "text-emerald-300 bg-emerald-500/10 border-emerald-500/30" },
  partial: { label: "Terminée avec erreurs", color: "text-amber-300 bg-amber-500/10 border-amber-500/30" },
  failed: { label: "Échec", color: "text-red-300 bg-red-500/10 border-red-500/30" },
};

export const PROJECT_TYPE: Record<string, string> = {
  construction: "Construction", extension: "Extension / surélévation", renovation: "Rénovation", demolition: "Démolition",
  transformation: "Changement de destination", vente: "Vente", permis: "Permis de construire", declaration: "Déclaration préalable",
  amenagement: "Permis d'aménager", annonce: "Annonce",
};

export const PROPERTY_TYPE: Record<string, string> = {
  maison: "Maison", appartement: "Appartement", immeuble: "Immeuble", terrain: "Terrain", local: "Local professionnel",
  dependance: "Dépendance", mixte: "Mixte", inconnu: "Inconnu",
};

export const CONFIDENCE: Record<string, string> = { high: "Élevée", medium: "Moyenne", low: "Faible" };

/** Statuts du suivi commercial des entreprises (métier « Création de site web »). */
export const LEAD_STATUS: { key: string; label: string }[] = [
  { key: "new", label: "Nouveau" },
  { key: "to_contact", label: "À contacter" },
  { key: "contacted", label: "Contacté" },
  { key: "quote_sent", label: "Devis envoyé" },
  { key: "won", label: "Gagné" },
  { key: "lost", label: "Perdu" },
  { key: "ignored", label: "Ignoré" },
];
export const leadLabel = (k: string | null) => LEAD_STATUS.find((s) => s.key === (k ?? "new"))?.label ?? k ?? "Nouveau";


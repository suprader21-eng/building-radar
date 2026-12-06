/**
 * Métier « Création de site web » : score de besoin d'un site, type de site recommandé,
 * fourchette de prix indicative et prompt de création pour Claude Code.
 *
 * Principes :
 *  - le score est explicable : chaque point est justifié par un fait publié (BODACC, SIRENE) ;
 *  - il mesure un intérêt commercial, pas une probabilité d'achat ;
 *  - la présence d'un site existant n'est PAS vérifiable par les sources officielles : elle est
 *    toujours signalée comme inconnue ;
 *  - le prompt ne contient que des faits vérifiés ; tout le reste est marqué « À COMPLÉTER ».
 */

export interface WebProfile {
  key: string;
  label: string;
  /** Propension du secteur d'activité à acheter un site (0–35). */
  propensity: number;
  siteType: string;
  price: [number, number];
  monthly: [number, number];
  pages: string[];
  features: string[];
  /** Règles spécifiques à respecter (déontologie, obligations). */
  rules?: string[];
  excluded?: boolean;
}

const P = (p: WebProfile) => p;

export const WEB_PROFILES: Record<string, WebProfile> = {
  hebergement: P({
    key: "hebergement", label: "Hébergement (hôtel, gîte, chambres d'hôtes)", propensity: 35,
    siteType: "Site vitrine avec réservation en ligne", price: [2000, 4500], monthly: [40, 90],
    pages: ["Accueil", "Chambres / logements", "Tarifs", "Galerie photos", "Accès et environs", "Contact / réservation"],
    features: ["moteur de réservation ou lien vers un service de réservation", "galerie photos", "plan d'accès", "version anglaise"],
  }),
  restauration: P({
    key: "restauration", label: "Restauration (restaurant, traiteur, bar, snack)", propensity: 33,
    siteType: "Site vitrine avec menu, horaires et réservation", price: [1200, 2500], monthly: [30, 60],
    pages: ["Accueil", "La carte / le menu", "Galerie", "Réservation", "Horaires et accès", "Contact"],
    features: ["menu facile à mettre à jour", "bouton de réservation (téléphone ou formulaire)", "intégration Google Maps", "liens réseaux sociaux"],
  }),
  beaute: P({
    key: "beaute", label: "Beauté et bien-être (coiffure, esthétique, barbier, massage)", propensity: 33,
    siteType: "Site vitrine avec prise de rendez-vous en ligne", price: [1000, 2200], monthly: [30, 60],
    pages: ["Accueil", "Prestations et tarifs", "Galerie", "Prendre rendez-vous", "Contact et accès"],
    features: ["prise de rendez-vous en ligne (lien vers un outil de réservation)", "grille de prestations", "galerie avant / après fournie par le client"],
  }),
  artisan_batiment: P({
    key: "artisan_batiment", label: "Artisan du bâtiment (plomberie, électricité, maçonnerie, rénovation…)", propensity: 32,
    siteType: "Site vitrine avec réalisations et demande de devis", price: [1200, 2500], monthly: [30, 60],
    pages: ["Accueil", "Services", "Réalisations", "Zone d'intervention", "Demande de devis", "Contact"],
    features: ["formulaire de demande de devis", "galerie de chantiers", "zone d'intervention", "référencement local par commune"],
    rules: ["N'affiche une assurance décennale, une certification RGE ou un label que si le client en fournit la preuve."],
  }),
  ecommerce: P({
    key: "ecommerce", label: "Vente à distance / e-commerce", propensity: 34,
    siteType: "Boutique en ligne (e-commerce)", price: [3000, 8000], monthly: [60, 150],
    pages: ["Accueil", "Catalogue", "Fiche produit", "Panier et paiement", "Livraison et retours", "CGV", "Contact"],
    features: ["catalogue produits", "paiement en ligne sécurisé", "gestion des commandes", "CGV et droit de rétractation"],
  }),
  commerce: P({
    key: "commerce", label: "Commerce de détail", propensity: 29,
    siteType: "Site vitrine (option click & collect ou boutique en ligne)", price: [1500, 4000], monthly: [30, 90],
    pages: ["Accueil", "Nos produits", "Le magasin", "Horaires et accès", "Contact"],
    features: ["présentation des produits phares", "horaires et plan d'accès", "option click & collect"],
  }),
  auto: P({
    key: "auto", label: "Automobile (garage, carrosserie, contrôle technique)", propensity: 27,
    siteType: "Site vitrine avec demande de devis ou de rendez-vous", price: [1000, 2200], monthly: [30, 60],
    pages: ["Accueil", "Prestations", "Demande de devis / rendez-vous", "Horaires et accès", "Contact"],
    features: ["formulaire de devis ou de rendez-vous", "liste des prestations", "plan d'accès"],
  }),
  immobilier: P({
    key: "immobilier", label: "Agence immobilière", propensity: 28,
    siteType: "Site immobilier avec annonces", price: [2500, 5000], monthly: [50, 120],
    pages: ["Accueil", "Biens à vendre", "Biens à louer", "Estimation", "L'agence", "Contact"],
    features: ["catalogue d'annonces filtrable", "formulaire d'estimation", "mentions obligatoires loi Hoguet (carte professionnelle, honoraires)"],
    rules: ["Affiche les honoraires et le numéro de carte professionnelle uniquement s'ils sont fournis par le client."],
  }),
  sport_loisirs: P({
    key: "sport_loisirs", label: "Sport, loisirs et culture", propensity: 27,
    siteType: "Site vitrine avec planning et inscriptions", price: [1200, 2800], monthly: [30, 70],
    pages: ["Accueil", "Activités", "Planning", "Tarifs et inscriptions", "Contact"],
    features: ["planning des cours ou activités", "formulaire d'inscription ou lien de réservation", "galerie"],
  }),
  sante: P({
    key: "sante", label: "Santé et paramédical", propensity: 24,
    siteType: "Site vitrine professionnel de santé avec prise de rendez-vous", price: [900, 1800], monthly: [30, 60],
    pages: ["Accueil", "Le praticien / le cabinet", "Consultations", "Prendre rendez-vous", "Accès et contact"],
    features: ["lien de prise de rendez-vous", "informations pratiques (accès, tarifs conventionnés si fournis)"],
    rules: [
      "Respecte les règles déontologiques de la profession : ton informatif, aucune publicité comparative, aucun témoignage de patient, aucune promesse de résultat.",
    ],
  }),
  services_pro: P({
    key: "services_pro", label: "Conseil et services aux entreprises", propensity: 25,
    siteType: "Site vitrine professionnel (expertise, références, contact)", price: [1200, 3000], monthly: [30, 70],
    pages: ["Accueil", "Expertises", "Méthode", "Références (si fournies)", "Contact / prise de rendez-vous"],
    features: ["pages d'expertise optimisées pour le référencement", "formulaire de contact qualifié", "prise de rendez-vous"],
  }),
  services_particuliers: P({
    key: "services_particuliers", label: "Services aux particuliers (nettoyage, jardinage, aide à domicile, dépannage…)", propensity: 26,
    siteType: "Site vitrine avec demande de devis", price: [900, 1800], monthly: [30, 60],
    pages: ["Accueil", "Services", "Zone d'intervention", "Tarifs ou devis", "Contact"],
    features: ["formulaire de demande de devis", "zone d'intervention", "mention des avantages fiscaux uniquement si le client y est habilité"],
  }),
  formation: P({
    key: "formation", label: "Formation et enseignement", propensity: 24,
    siteType: "Site vitrine avec catalogue de formations et inscriptions", price: [1500, 3000], monthly: [30, 70],
    pages: ["Accueil", "Formations", "Calendrier", "Inscription", "Contact"],
    features: ["catalogue de formations", "formulaire d'inscription", "mentions Qualiopi uniquement si justifiées"],
  }),
  evenementiel: P({
    key: "evenementiel", label: "Événementiel, photo et création", propensity: 28,
    siteType: "Site portfolio avec demande de devis", price: [1200, 2500], monthly: [30, 60],
    pages: ["Accueil", "Portfolio", "Prestations", "Demande de devis", "Contact"],
    features: ["portfolio en grand format", "formulaire de devis avec date d'événement"],
  }),
  demenagement_transport: P({
    key: "demenagement_transport", label: "Déménagement et transport", propensity: 20,
    siteType: "Site vitrine avec demande de devis", price: [1000, 2000], monthly: [30, 60],
    pages: ["Accueil", "Services", "Demande de devis", "Contact"],
    features: ["formulaire de devis (volume, adresses, date)"],
  }),
  industrie_gros: P({
    key: "industrie_gros", label: "Industrie, fabrication et commerce de gros", propensity: 17,
    siteType: "Site vitrine B2B (savoir-faire, catalogue, contact)", price: [1500, 3500], monthly: [30, 70],
    pages: ["Accueil", "Savoir-faire", "Produits", "Contact"],
    features: ["catalogue ou fiches produits", "formulaire de contact professionnel"],
  }),
  agriculture: P({
    key: "agriculture", label: "Agriculture et viticulture", propensity: 16,
    siteType: "Site vitrine (option vente directe)", price: [1000, 2500], monthly: [30, 60],
    pages: ["Accueil", "Nos produits", "Points de vente", "Contact"],
    features: ["présentation des produits", "points de vente et horaires", "option vente directe"],
  }),
  livraison_vtc: P({
    key: "livraison_vtc", label: "Livraison sur plateforme, coursier, VTC", propensity: 4,
    siteType: "Site peu pertinent (activité via plateformes)", price: [400, 800], monthly: [10, 30],
    pages: ["Page unique de présentation"], features: ["page de contact simple"],
  }),
  numerique: P({
    key: "numerique", label: "Informatique et web (concurrents potentiels)", propensity: 5,
    siteType: "Peu pertinent (le savoir-faire est souvent interne)", price: [800, 2000], monthly: [20, 50],
    pages: ["Accueil", "Services", "Contact"], features: [],
  }),
  autre: P({
    key: "autre", label: "Autre activité", propensity: 15,
    siteType: "Site vitrine", price: [800, 1600], monthly: [25, 50],
    pages: ["Accueil", "Services", "À propos", "Contact"], features: ["formulaire de contact", "plan d'accès"],
  }),
  holding_patrimoine: P({
    key: "holding_patrimoine", label: "Holding, société civile, gestion de patrimoine", propensity: 0,
    siteType: "Pas de besoin de site", price: [0, 0], monthly: [0, 0], pages: [], features: [], excluded: true,
  }),
};

/** Ordre des règles : la première qui correspond gagne. */
const NAF_RULES: [RegExp, string][] = [
  [/^64\.|^66\.3|^68\.1|^68\.2|^70\.10/, "holding_patrimoine"],
  [/^66\./, "services_pro"],
  [/^55\./, "hebergement"],
  [/^56\.21/, "evenementiel"],
  [/^56\./, "restauration"],
  [/^96\.02|^96\.04/, "beaute"],
  [/^4[123]\./, "artisan_batiment"],
  [/^81\.30/, "services_particuliers"],
  [/^47\.91/, "ecommerce"],
  [/^47\./, "commerce"],
  [/^45\.|^71\.20A/, "auto"],
  [/^68\.31/, "immobilier"],
  [/^93\.|^85\.51|^85\.52|^90\.|^91\./, "sport_loisirs"],
  [/^86\.|^75\./, "sante"],
  [/^74\.20|^74\.10|^82\.30/, "evenementiel"],
  [/^62\.|^63\.|^58\.2/, "numerique"],
  [/^69\.|^70\.|^71\.|^72\.|^73\.|^74\.|^78\.|^82\./, "services_pro"],
  [/^81\.|^88\.|^95\.|^96\.|^97\.|^80\./, "services_particuliers"],
  [/^85\./, "formation"],
  [/^49\.42/, "demenagement_transport"],
  [/^53\.20|^49\.32|^49\.39/, "livraison_vtc"],
  [/^49\.|^52\./, "demenagement_transport"],
  [/^0[123]\./, "agriculture"],
  [/^(1\d|2\d|3[0-3])\.|^46\./, "industrie_gros"],
];

const KEYWORD_RULES: [RegExp, string][] = [
  [/holding|prise[s]? de participation|gestion (de son |de leur |du |de )?patrimoine|soci[ée]t[ée] civile immobili|acquisition.*(immeuble|immobili|t[èe]nement)|location de (biens|locaux|terrains)|administration de biens propres/, "holding_patrimoine"],
  [/livraison de repas|coursier|uber|deliveroo|vtc|voiture de transport avec chauffeur/, "livraison_vtc"],
  [/h[ôo]tel|g[îi]te|chambres? d'h[ôo]tes|camping|location saisonni/, "hebergement"],
  [/traiteur|[ée]v[ée]nementiel|photograph|vid[ée]ast|mariage|dj\b|d[ée]coration d'[ée]v/, "evenementiel"],
  [/restaura|brasserie|pizz|snack|kebab|burger|bar\b|caf[ée]|cr[êe]perie|food ?truck|boulangerie|p[âa]tisserie|glacier/, "restauration"],
  [/coiff|esth[ée]ti|barbi|onglerie|ongles|maquill|massage|spa\b|bien-[êe]tre|tatou|soins? de beaut[ée]|institut/, "beaute"],
  [/[ée]lectric|plomb|chauffag|ma[çc]on|menuis|peint|carrel|pl[âa]tr|couvreur|toitur|charpent|r[ée]novation|b[âa]timent|terrassement|serrur|climatis|piscin|fa[çc]ad|isolation/, "artisan_batiment"],
  [/vente (en ligne|à distance|sur internet)|e-commerce|commerce [ée]lectronique/, "ecommerce"],
  [/agence immobili|transaction(s)? (sur )?immobili|agent immobilier/, "immobilier"],
  [/garage|carrosserie|m[ée]canique automobile|contr[ôo]le technique|pneumati/, "auto"],
  [/ost[ée]opath|kin[ée]sith|psycholog|di[ée]t[ée]tic|sophrolog|naturopath|infirmi|dentaire|orthophon|podolog|m[ée]decin|v[ée]t[ée]rinaire|sant[ée]/, "sante"],
  [/sport|fitness|yoga|danse|coach|salle de|loisir|musique|th[ée][âa]tre|escalade|[ée]quitation/, "sport_loisirs"],
  [/formation|enseignement|cours (particuliers|de)|soutien scolaire|auto-[ée]cole/, "formation"],
  [/d[ée]veloppement (web|logiciel|informatique)|informatique|site(s)? (web|internet)|d[ée]veloppeur|r[ée]f[ée]rencement|marketing digital/, "numerique"],
  [/conseil|consult|expertise comptable|avocat|architecte|ing[ée]ni|communication|recrutement|courtage|assurance/, "services_pro"],
  [/nettoyage|m[ée]nage|jardin|paysag|aide [àa] domicile|d[ée]pannage|r[ée]paration|conciergerie|garde d'enfants|pressing/, "services_particuliers"],
  [/d[ée]m[ée]nag|transport/, "demenagement_transport"],
  [/vente|commerce|magasin|boutique|[ée]picerie|fleur|librairie|bijou|opticien|pr[êe]t-[àa]-porter/, "commerce"],
  [/viticul|vigne|agricul|[ée]levage|mara[îi]ch|apicul/, "agriculture"],
  [/fabrication|industri|n[ée]goce|commerce de gros|import|export/, "industrie_gros"],
];

export function classifyActivity(input: { nafCode?: string | null; activity?: string | null; legalForm?: string | null }): WebProfile {
  const form = (input.legalForm ?? "").toLowerCase();
  if (/civile immobili|soci[ée]t[ée] civile(?! (professionnelle|d'exploitation))/.test(form)) return WEB_PROFILES.holding_patrimoine;
  const text = (input.activity ?? "").toLowerCase();
  // Les livreurs et VTC ont souvent un code NAF générique : le texte déclaré est plus précis
  if (KEYWORD_RULES[1][0].test(text)) return WEB_PROFILES.livraison_vtc;
  // Code NAF attribué par l'INSEE (00.00Z = pas encore attribué)
  const naf = input.nafCode && input.nafCode !== "00.00Z" ? input.nafCode : null;
  if (naf) {
    const rule = NAF_RULES.find(([re]) => re.test(naf));
    if (rule) return WEB_PROFILES[rule[1]];
  }
  const kw = KEYWORD_RULES.find(([re]) => re.test(text));
  return kw ? WEB_PROFILES[kw[1]] : WEB_PROFILES.autre;
}

// -----------------------------------------------------------------------------
// Score
// -----------------------------------------------------------------------------

export type EventTopic = "creation" | "takeover" | "rebrand" | "activity" | "move";

export interface WebEventInput {
  topic: EventTopic;
  label: string;
  publishedOn: string;
  /** Prix d'acquisition publié pour un rachat de fonds, en euros. */
  purchasePriceEur?: number | null;
}

export interface WebBusinessInput {
  name: string;
  isIndividual: boolean;
  legalForm: string | null;
  capitalEur: number | null;
  nafCode: string | null;
  activity: string | null;
  employeesBand: string | null;
  active: boolean;
  diffusible: boolean;
  events: WebEventInput[];
}

export interface ScoreLine {
  label: string;
  points: number;
  fact: string;
}

export interface WebScore {
  score: number;
  band: "very_high" | "high" | "medium" | "low" | "excluded";
  profile: WebProfile;
  lines: ScoreLine[];
  exclusionReason: string | null;
  unknowns: string[];
}

const EVENT_BASE: Record<EventTopic, number> = { creation: 30, takeover: 30, rebrand: 30, move: 22, activity: 22 };
const EVENT_REASON: Record<EventTopic, string> = {
  creation: "une nouvelle entreprise doit se faire connaître",
  takeover: "un repreneur relance souvent la communication du commerce",
  rebrand: "un nouveau nom ou une nouvelle enseigne impose de refaire le site",
  move: "une nouvelle adresse demande d'être visible localement",
  activity: "une nouvelle activité doit être présentée",
};

function recencyFactor(days: number): number {
  if (days <= 30) return 1;
  if (days <= 90) return 0.85;
  if (days <= 180) return 0.65;
  if (days <= 365) return 0.4;
  return 0.2;
}

/** Tranches d'effectif INSEE : 00 = 0 salarié, 01 = 1-2, 02 = 3-5, 03 = 6-9, 11 = 10-19, 12 = 20-49… */
export const EMPLOYEE_BANDS: Record<string, string> = {
  NN: "non employeur", "00": "0 salarié", "01": "1 à 2 salariés", "02": "3 à 5 salariés", "03": "6 à 9 salariés",
  "11": "10 à 19 salariés", "12": "20 à 49 salariés", "21": "50 à 99 salariés", "22": "100 à 199 salariés",
  "31": "200 à 249 salariés", "32": "250 à 499 salariés", "41": "500 à 999 salariés", "42": "1 000 à 1 999 salariés",
  "51": "2 000 à 4 999 salariés", "52": "5 000 à 9 999 salariés", "53": "10 000 salariés et plus",
};
const employeesAtLeast = (band: string | null, min: number) => {
  const n = Number(band);
  return Number.isFinite(n) && n >= min;
};

const fmtEur = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;

export function scoreBusiness(b: WebBusinessInput, now = new Date()): WebScore {
  const profile = classifyActivity({ nafCode: b.nafCode, activity: b.activity, legalForm: b.legalForm });
  const unknowns = [
    "Présence d'un site web existant (aucune source officielle ne le publie : à vérifier avant tout contact)",
    "Téléphone et e-mail de l'entreprise (non publiés par le BODACC ni SIRENE)",
    "Budget réel et besoins précis du dirigeant",
  ];
  const base = { profile, unknowns };
  if (!b.diffusible) return { ...base, score: 0, band: "excluded", lines: [], exclusionReason: "L'entrepreneur s'est opposé à la diffusion de ses données (SIRENE)." };
  if (!b.active) return { ...base, score: 0, band: "excluded", lines: [], exclusionReason: "Entreprise fermée selon SIRENE." };
  if (profile.excluded) return { ...base, score: 0, band: "excluded", lines: [], exclusionReason: "Structure patrimoniale ou holding : pas de clientèle à attirer avec un site." };

  const lines: ScoreLine[] = [];

  // 1. Secteur d'activité (0–35)
  lines.push({
    label: "Secteur d'activité",
    points: profile.propensity,
    fact: `${profile.label}${b.activity ? ` — activité déclarée : « ${truncate(b.activity, 140)} »` : ""}${b.nafCode && b.nafCode !== "00.00Z" ? ` (NAF ${b.nafCode})` : ""}`,
  });

  // 2. Événement déclencheur (0–40)
  let best: { pts: number; ev: WebEventInput; days: number } | null = null;
  for (const ev of b.events) {
    const days = Math.max(0, Math.round((now.getTime() - new Date(ev.publishedOn).getTime()) / 86_400_000));
    const pts = Math.round(EVENT_BASE[ev.topic] * recencyFactor(days));
    if (!best || pts > best.pts) best = { pts, ev, days };
  }
  if (best) {
    lines.push({
      label: "Événement récent",
      points: best.pts,
      fact: `${best.ev.label}, publié au BODACC il y a ${best.days} jour${best.days > 1 ? "s" : ""} : ${EVENT_REASON[best.ev.topic]}`,
    });
    const topics = new Set(b.events.map((e) => e.topic));
    if (topics.size > 1) lines.push({ label: "Plusieurs changements", points: 5, fact: `${topics.size} types d'événements publiés au BODACC pour cette entreprise` });
  }

  // 3. Capacité d'investissement (0–25)
  let cap = 0;
  const capFacts: string[] = [];
  if (!b.isIndividual && b.legalForm && /soci[ée]t[ée]|sas|sarl|eurl|sasu|\bsa\b|snc/i.test(b.legalForm)) {
    cap += 10;
    capFacts.push(`société (${b.legalForm})`);
  } else if (b.isIndividual) {
    cap += 3;
    capFacts.push("entrepreneur individuel");
  }
  if (b.capitalEur !== null && b.capitalEur >= 5000) {
    const p = b.capitalEur >= 20000 ? 6 : 4;
    cap += p;
    capFacts.push(`capital de ${fmtEur(b.capitalEur)}`);
  }
  if (employeesAtLeast(b.employeesBand, 11)) {
    cap += 8;
    capFacts.push(EMPLOYEE_BANDS[b.employeesBand!] ?? `tranche ${b.employeesBand}`);
  } else if (employeesAtLeast(b.employeesBand, 1)) {
    cap += 4;
    capFacts.push(EMPLOYEE_BANDS[b.employeesBand!] ?? `tranche ${b.employeesBand}`);
  }
  const price = Math.max(0, ...b.events.map((e) => e.purchasePriceEur ?? 0));
  if (price >= 50000) {
    cap += 4;
    capFacts.push(`fonds racheté ${fmtEur(price)}`);
  }
  cap = Math.min(25, cap);
  if (cap > 0) lines.push({ label: "Capacité d'investissement", points: cap, fact: capFacts.join(", ") });

  const score = Math.max(0, Math.min(100, lines.reduce((s, l) => s + l.points, 0)));
  const band = score >= 80 ? "very_high" : score >= 60 ? "high" : score >= 40 ? "medium" : "low";
  return { ...base, score, band, lines, exclusionReason: null };
}

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Extrait un prix d'acquisition d'un texte BODACC (« acquis par achat au prix stipulé de 255000.00 euros »). */
export function parsePurchasePrice(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = text.match(/prix (?:stipul[ée] )?de ([\d\s.,]+)\s*(?:euros|eur|€)/i);
  if (!m) return null;
  const n = Number(m[1].replace(/\s/g, "").replace(/,(\d{2})$/, ".$1").replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// -----------------------------------------------------------------------------
// Prix indicatif
// -----------------------------------------------------------------------------

export interface PriceEstimate {
  siteType: string;
  setup: [number, number];
  monthly: [number, number];
  reasons: string[];
}

const round50 = (n: number) => Math.round(n / 50) * 50;

export function estimatePrice(b: Pick<WebBusinessInput, "isIndividual" | "capitalEur" | "employeesBand">, profile: WebProfile): PriceEstimate {
  let k = 1;
  const reasons = [`Base du marché pour « ${profile.siteType.toLowerCase()} » : ${fmtEur(profile.price[0])} à ${fmtEur(profile.price[1])}`];
  if (employeesAtLeast(b.employeesBand, 11)) {
    k *= 1.4;
    reasons.push("Entreprise de 10 salariés ou plus : budget et attentes plus élevés (+40 %)");
  } else if (b.capitalEur !== null && b.capitalEur >= 50000) {
    k *= 1.2;
    reasons.push(`Capital de ${fmtEur(b.capitalEur)} : capacité d'investissement supérieure (+20 %)`);
  } else if (b.isIndividual) {
    k *= 0.85;
    reasons.push("Entrepreneur individuel : budget généralement plus serré (−15 %)");
  }
  return {
    siteType: profile.siteType,
    setup: [round50(profile.price[0] * k), round50(profile.price[1] * k)],
    monthly: profile.monthly,
    reasons,
  };
}

// -----------------------------------------------------------------------------
// Prompt Claude Code
// -----------------------------------------------------------------------------

export interface PromptInput {
  name: string;
  legalName: string | null;
  legalForm: string | null;
  siren: string;
  activity: string | null;
  address: string | null;
  city: string | null;
  createdOn: string | null;
  lastEventLabel: string | null;
  lastEventDate: string | null;
}

export function buildClaudeCodePrompt(b: PromptInput, profile: WebProfile, price: PriceEstimate): string {
  const facts = [
    `- Nom à afficher : ${b.name}`,
    b.legalName && b.legalName !== b.name ? `- Dénomination légale : ${b.legalName}` : null,
    b.legalForm ? `- Forme juridique : ${b.legalForm}` : null,
    `- SIREN : ${b.siren.replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3")}`,
    b.activity ? `- Activité déclarée : ${b.activity}` : null,
    b.address ? `- Adresse : ${b.address}` : b.city ? `- Ville : ${b.city}` : null,
    b.createdOn ? `- Date de création : ${b.createdOn}` : null,
    b.lastEventLabel ? `- Actualité : ${b.lastEventLabel}${b.lastEventDate ? ` (${b.lastEventDate})` : ""}` : null,
  ].filter(Boolean);

  const rules = [
    "N'invente AUCUNE information : pas d'avis clients, de chiffres, d'années d'expérience, de diplômes, de labels, de certifications, de prix ni de coordonnées. Là où une information manque, insère un marqueur visible `[À COMPLÉTER : description de ce qu'il faut]`.",
    "Les images sont des emplacements neutres clairement marqués `[PHOTO À FOURNIR : sujet]` ; n'utilise ni photo de personne réelle ni logo d'une autre marque.",
    ...(profile.rules ?? []),
  ];

  return [
    `Crée le site internet de l'entreprise « ${b.name} » (${b.city ?? "France"}).`,
    "",
    "## Informations vérifiées (sources publiques officielles : BODACC et SIRENE)",
    ...facts,
    "",
    "## Informations à demander au client avant la mise en ligne",
    "- Téléphone, e-mail, horaires d'ouverture",
    "- Logo, couleurs de la marque, photos",
    "- Liste détaillée des prestations ou produits, avec les tarifs s'il souhaite les afficher",
    "- Texte de présentation (histoire, valeurs, équipe)",
    "- Hébergeur choisi et nom de domaine",
    "",
    `## Type de site : ${price.siteType}`,
    `Pages : ${profile.pages.join(", ")}.`,
    profile.features.length ? `Fonctionnalités : ${profile.features.join(" ; ")}.` : "",
    "",
    "## Exigences techniques",
    "- Site statique rapide avec Astro et Tailwind CSS (ou HTML/CSS si plus simple), responsive mobile d'abord.",
    "- Référencement local : balises title et meta description par page, une seule balise h1 par page, données structurées schema.org de type LocalBusiness ne contenant que les informations vérifiées ci-dessus.",
    "- Accessibilité WCAG 2.1 AA (contrastes, textes alternatifs, navigation au clavier).",
    "- Objectif Lighthouse supérieur à 90 en performance, accessibilité et SEO.",
    "- Formulaire de contact relié à un service à configurer (variable d'environnement), avec case de consentement RGPD.",
    "- Pages « Mentions légales » et « Politique de confidentialité » pré-remplies avec la dénomination, la forme juridique, le SIREN et l'adresse ci-dessus ; directeur de publication et hébergeur à compléter.",
    "- Pas de cookies non essentiels sans bandeau de consentement.",
    "",
    "## Règles",
    ...rules.map((r) => `- ${r}`),
    "",
    "## Livrables",
    "- Le code complet dans un dossier prêt à déployer, avec un README expliquant comment le lancer et le publier (Netlify, Vercel ou OVH).",
    "- À la fin, la liste de tous les marqueurs [À COMPLÉTER] et [PHOTO À FOURNIR] restant dans le site.",
  ]
    .filter((l) => l !== null)
    .join("\n");
}

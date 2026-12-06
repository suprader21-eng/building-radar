/**
 * Catalogue des sources de données étudiées (audit phase 1).
 * Ce fichier est la référence documentaire : il est recopié dans la table `data_sources`
 * au démarrage du worker. Le statut réel (dernière synchro, erreurs, volumes) est
 * ensuite mis à jour par les connecteurs eux-mêmes — jamais simulé.
 */
export type SourceCategory = "urbanisme" | "transactions" | "annonces" | "energie" | "batiment" | "geographie" | "entreprises";
export type SourceStatus =
  | "connected"
  | "degraded"
  | "error"
  | "not_connected"
  | "requires_key"
  | "requires_partnership"
  | "disabled";

export interface SourceDefinition {
  id: string;
  name: string;
  category: SourceCategory;
  url: string;
  accessType: string;
  dataAvailable: string;
  coverage: string;
  updateFrequency: string;
  limitations: string;
  terms: string;
  license: string | null;
  /** Statut initial : `connected` uniquement si un connecteur fonctionnel existe dans le code. */
  defaultStatus: SourceStatus;
  syncFrequency: string | null;
  /** Le connecteur est implémenté et utilisé par le pipeline de synchronisation. */
  implemented: boolean;
}

export const SOURCE_CATALOG: SourceDefinition[] = [
  {
    id: "sitadel",
    name: "Sitadel — Liste des permis de construire et autres autorisations d'urbanisme (SDES)",
    category: "urbanisme",
    url: "https://www.statistiques.developpement-durable.gouv.fr/catalogue?page=dataset&datasetId=6513f0189d7d312c80ec5b5b",
    accessType: "API REST publique DiDo (sans clé), filtrage serveur par commune et par date",
    dataAvailable:
      "Permis de construire et déclarations préalables créant des logements ou des locaux, permis d'aménager, permis de démolir : n° de dossier, dates de dépôt / autorisation / ouverture de chantier / achèvement, état (autorisé, annulé, commencé, terminé), adresse du terrain, parcelles cadastrales, surfaces créées / existantes / démolies, nombre et type de logements, extension / surélévation, piscine, garage, véranda, demandeur s'il s'agit d'une personne morale (dénomination, SIREN).",
    coverage: "France entière (métropole et DROM), depuis 2013",
    updateFrequency: "Mensuelle (fin de mois), avec un décalage de remontée de quelques semaines à quelques mois",
    limitations:
      "Ne contient que les autorisations ACCORDÉES : pas de dossiers déposés en instruction, pas de refus, pas de retraits (statuts « déposé », « en instruction », « refusé » non disponibles via cette source). Les déclarations préalables sans création de surface ni de logement (ravalement, fenêtres, clôture, panneaux solaires…) sont absentes. Aucun texte libre de description. Les demandeurs personnes physiques ne sont pas publiés. Pas de coordonnées : géocodage nécessaire.",
    terms: "Données publiques diffusées par le SDES (ministère de la Transition écologique). Réutilisation libre avec mention de la source.",
    license: "Licence Ouverte / Open Licence 2.0",
    defaultStatus: "connected",
    syncFrequency: "0 6 * * *",
    implemented: true,
  },
  {
    id: "dvf",
    name: "DVF géolocalisées — Demandes de valeurs foncières (DGFiP / Etalab)",
    category: "transactions",
    url: "https://www.data.gouv.fr/fr/datasets/demandes-de-valeurs-foncieres-geolocalisees/",
    accessType: "Fichiers CSV par commune et par année (files.data.gouv.fr/geo-dvf), sans clé",
    dataAvailable:
      "Mutations à titre onéreux : date, nature (vente, VEFA, adjudication…), valeur foncière, type de local (maison, appartement, dépendance, local), surface réelle bâtie, nombre de pièces, surface du terrain, parcelle cadastrale, adresse, coordonnées.",
    coverage: "France sauf Bas-Rhin, Haut-Rhin, Moselle et Mayotte ; 5 dernières années",
    updateFrequency: "Semestrielle (avril et octobre), données arrêtées avec ~6 mois de décalage",
    limitations:
      "Ventes ENREGISTRÉES (actes signés) — ce ne sont pas des annonces. Aucune identité d'acheteur ni de vendeur. Pas d'année de construction. La valeur foncière est globale pour la mutation (peut couvrir plusieurs lots ou parcelles). Les coordonnées sont celles du centroïde de la parcelle.",
    terms:
      "Interdiction de réidentifier les personnes concernées et d'indexer les données par des moteurs de recherche externes (art. R112 A-3 du LPF). Building Radar n'expose ces données qu'à des utilisateurs authentifiés et ne recherche aucune identité.",
    license: "Licence Ouverte 2.0 (avec les restrictions d'usage ci-dessus)",
    defaultStatus: "connected",
    syncFrequency: "0 5 * * 1",
    implemented: true,
  },
  {
    id: "ademe_dpe",
    name: "DPE Logements existants (ADEME, depuis juillet 2021)",
    category: "energie",
    url: "https://data.ademe.fr/datasets/dpe03existant",
    accessType: "API REST data-fair publique (sans clé), filtrage par commune et date",
    dataAvailable:
      "Diagnostics de performance énergétique : date, étiquettes énergie / climat, type de bâtiment, année ou période de construction, surface habitable, énergie et type de chauffage, adresse géocodée BAN (identifiant BAN, coordonnées).",
    coverage: "France entière, DPE réalisés depuis juillet 2021",
    updateFrequency: "Régulière (environ hebdomadaire à mensuelle)",
    limitations:
      "Un DPE est obligatoire avant une vente ou une location : un DPE récent est un SIGNAL INDIRECT (mise en vente, location ou projet de travaux probables) et non une preuve. Aucune donnée sur l'installation électrique (le diagnostic électricité n'est pas publié). Qualité de géocodage variable (score BAN fourni).",
    terms: "Réutilisation libre avec mention de la source (ADEME).",
    license: "Licence Ouverte 2.0",
    defaultStatus: "connected",
    syncFrequency: "0 4 * * *",
    implemented: true,
  },
  {
    id: "bdnb",
    name: "BDNB — Base de Données Nationale des Bâtiments (CSTB)",
    category: "batiment",
    url: "https://bdnb.io",
    accessType: "API REST open (api.bdnb.io) sans clé (120 requêtes/min) ; clé gratuite pour des quotas supérieurs",
    dataAvailable: "Par parcelle / bâtiment : année de construction, usage, nombre de logements, niveaux, emprise au sol, matériaux, classe DPE.",
    coverage: "France métropolitaine",
    updateFrequency: "Millésimes environ semestriels",
    limitations: "Année de construction issue de fichiers fonciers / modélisation, parfois absente ou approximative. Utilisée uniquement comme enrichissement.",
    terms: "Version open sous Licence Ouverte ; respect des quotas de l'API.",
    license: "Licence Ouverte 2.0 (partie open)",
    defaultStatus: "connected",
    syncFrequency: null,
    implemented: true,
  },
  {
    id: "geoplateforme_geocodage",
    name: "Service de géocodage de la Géoplateforme (IGN — Base Adresse Nationale)",
    category: "geographie",
    url: "https://geoservices.ign.fr/documentation/services/services-geoplateforme/geocodage",
    accessType: "API REST publique sans clé (unitaire et CSV en lot), 50 requêtes/s par IP",
    dataAvailable: "Géocodage d'adresses, autocomplétion, géocodage inverse, identifiants BAN.",
    coverage: "France entière",
    updateFrequency: "Continue (BAN)",
    limitations: "Score de confiance à contrôler ; adresses de terrains nus parfois imprécises (géocodage à la voie ou à la commune).",
    terms: "Service public ouvert, usage soumis aux CGU de la Géoplateforme.",
    license: "Licence Ouverte 2.0 (BAN)",
    defaultStatus: "connected",
    syncFrequency: null,
    implemented: true,
  },
  {
    id: "geo_api",
    name: "API Découpage administratif (geo.api.gouv.fr)",
    category: "geographie",
    url: "https://geo.api.gouv.fr/decoupage-administratif",
    accessType: "API REST publique sans clé",
    dataAvailable: "Communes, codes INSEE, codes postaux, départements, centres, population.",
    coverage: "France entière",
    updateFrequency: "Annuelle (code officiel géographique)",
    limitations: "Contours des communes non stockés dans le MVP (centroïdes uniquement).",
    terms: "Service public ouvert.",
    license: "Licence Ouverte 2.0",
    defaultStatus: "connected",
    syncFrequency: "0 3 1 * *",
    implemented: true,
  },
  {
    id: "apicarto_cadastre",
    name: "API Carto — module Cadastre (IGN, PCI Express)",
    category: "geographie",
    url: "https://apicarto.ign.fr/api/doc/cadastre",
    accessType: "API REST publique sans clé",
    dataAvailable: "Géométrie des parcelles cadastrales, sections, contenances.",
    coverage: "France entière (hors certaines communes non vectorisées)",
    updateFrequency: "Trimestrielle (PCI Express)",
    limitations: "Appelée à la demande pour afficher la parcelle sur la carte (pas d'import massif).",
    terms: "Service public ouvert.",
    license: "Licence Ouverte 2.0",
    defaultStatus: "connected",
    syncFrequency: null,
    implemented: true,
  },
  {
    id: "listings_import",
    name: "Import de flux d'annonces autorisé (CSV)",
    category: "annonces",
    url: "/sources#listings-import",
    accessType: "Import manuel d'un fichier CSV dont l'utilisateur détient les droits (flux partenaire, export de son propre logiciel d'agence…)",
    dataAvailable: "Annonces : date, prix, type, surface, pièces, description, URL, adresse ou commune.",
    coverage: "Selon le flux importé",
    updateFrequency: "À chaque import",
    limitations: "Nécessite un flux licite. L'utilisateur atteste de ses droits d'usage à chaque import. Aucun scraping.",
    terms: "Responsabilité de l'importateur quant aux droits sur le flux.",
    license: null,
    defaultStatus: "connected",
    syncFrequency: null,
    implemented: true,
  },
  {
    id: "listings_partner",
    name: "Annonces immobilières via fournisseur partenaire (API agrégateur)",
    category: "annonces",
    url: "/sources#listings-partner",
    accessType:
      "API commerciale sous contrat. Fournisseurs à étudier : agrégateurs d'annonces proposant une API professionnelle (ex. Fluximmo, Moteurimmo, Melo, Stream Estate, Yanport) — tarifs sur devis.",
    dataAvailable: "Annonces en cours et retirées, descriptions, prix, historique de prix, mentions « travaux à prévoir ».",
    coverage: "Selon le contrat",
    updateFrequency: "Quotidienne à temps réel selon le fournisseur",
    limitations:
      "Non connecté : nécessite un abonnement et une clé API (LISTINGS_PARTNER_API_URL / LISTINGS_PARTNER_API_KEY). Les portails grand public (Leboncoin, SeLoger…) interdisent l'extraction automatisée : aucun scraping n'est réalisé.",
    terms: "Contrat de licence du fournisseur.",
    license: null,
    defaultStatus: "requires_partnership",
    syncFrequency: "0 7 * * *",
    implemented: false,
  },
  {
    id: "platau",
    name: "Plat'AU — Plateforme des autorisations d'urbanisme (État)",
    category: "urbanisme",
    url: "https://www.ecologie.gouv.fr/politiques-publiques/demat-ads",
    accessType: "Plateforme d'échange inter-administrations, pas d'API ouverte au public",
    dataAvailable: "Dossiers en cours d'instruction, décisions (y compris refus) — réservé aux services instructeurs.",
    coverage: "Communes raccordées",
    updateFrequency: "Temps réel (usage interne)",
    limitations: "Inaccessible sans habilitation administrative. Ce sont les données qui permettraient de suivre les dossiers déposés et refusés.",
    terms: "Usage réservé aux administrations.",
    license: null,
    defaultStatus: "requires_partnership",
    syncFrequency: null,
    implemented: false,
  },
  {
    id: "collectivites_open_data",
    name: "Registres d'autorisations d'urbanisme publiés par les collectivités",
    category: "urbanisme",
    url: "https://www.data.gouv.fr/fr/datasets/?q=autorisations+d%27urbanisme",
    accessType: "Variable selon la collectivité (CSV, API Opendatasoft…)",
    dataAvailable:
      "Certaines villes et métropoles publient leurs registres (dépôts, décisions, parfois refus et descriptions textuelles). À vérifier au cas par cas.",
    coverage: "Ponctuelle (quelques grandes collectivités)",
    updateFrequency: "Variable",
    limitations: "Formats hétérogènes : un connecteur dédié par collectivité est à développer à partir de l'interface `Connector`.",
    terms: "Licence propre à chaque jeu (souvent Licence Ouverte ou ODbL).",
    license: null,
    defaultStatus: "not_connected",
    syncFrequency: null,
    implemented: false,
  },
  {
    id: "gpu",
    name: "Géoportail de l'urbanisme (documents d'urbanisme, PLU)",
    category: "urbanisme",
    url: "https://www.geoportail-urbanisme.gouv.fr",
    accessType: "API publique (API Carto module GPU)",
    dataAvailable: "Zonage des PLU/PLUi, servitudes — pas les autorisations individuelles.",
    coverage: "Communes ayant numérisé leur document d'urbanisme",
    updateFrequency: "Au fil des procédures",
    limitations: "Ne recense pas les permis. Utile en amélioration future (zones constructibles, OAP).",
    terms: "Service public ouvert.",
    license: "Licence Ouverte 2.0",
    defaultStatus: "not_connected",
    syncFrequency: null,
    implemented: false,
  },
  {
    id: "boamp",
    name: "BOAMP — Annonces de marchés publics (DILA)",
    category: "urbanisme",
    url: "https://boamp-datadila.opendatasoft.com",
    accessType: "API Opendatasoft publique",
    dataAvailable: "Appels d'offres publics, dont lots électricité de chantiers publics.",
    coverage: "France entière",
    updateFrequency: "Quotidienne",
    limitations: "Marchés publics uniquement (artisan candidat). Connecteur prévu, non implémenté dans le MVP.",
    terms: "Licence Ouverte.",
    license: "Licence Ouverte 2.0",
    defaultStatus: "not_connected",
    syncFrequency: null,
    implemented: false,
  },
  {
    id: "rnb",
    name: "RNB — Référentiel National des Bâtiments",
    category: "batiment",
    url: "https://rnb.beta.gouv.fr",
    accessType: "API publique",
    dataAvailable: "Identifiant unique de bâtiment, liens avec adresses et parcelles.",
    coverage: "France entière",
    updateFrequency: "Continue",
    limitations: "Améliorerait le rapprochement DPE ↔ parcelle. Non implémenté dans le MVP.",
    terms: "Licence Ouverte.",
    license: "Licence Ouverte 2.0",
    defaultStatus: "not_connected",
    syncFrequency: null,
    implemented: false,
  },
  {
    id: "bodacc",
    name: "BODACC — Bulletin officiel des annonces civiles et commerciales (DILA)",
    category: "entreprises",
    url: "https://bodacc-datadila.opendatasoft.com/explore/dataset/annonces-commerciales/",
    accessType: "API Opendatasoft publique (sans clé), filtrage serveur par code postal, famille d'annonce et date",
    dataAvailable:
      "Annonces légales des entreprises inscrites au RCS : créations, immatriculations (dont transferts de siège), ventes et cessions de fonds de commerce, modifications (dénomination, enseigne, activité, siège). Pour chaque annonce : SIREN, dénomination ou nom commercial, forme juridique, capital, activité déclarée, adresse, dates.",
    coverage: "France entière, entreprises immatriculées au RCS (les micro-entrepreneurs non inscrits au RCS n'y figurent pas)",
    updateFrequency: "Quotidienne (jours ouvrés)",
    limitations:
      "Aucune coordonnée de contact (ni téléphone, ni e-mail, ni site web). Les annonces sont publiées quelques jours après l'immatriculation. Les noms des dirigeants et des anciens propriétaires ne sont pas conservés par l'application.",
    terms: "Données publiques de la DILA, réutilisation libre avec mention de la source. Les données personnelles doivent être traitées conformément au RGPD (droit d'opposition des entrepreneurs individuels).",
    license: "Licence Ouverte / Open Licence 2.0",
    defaultStatus: "connected",
    syncFrequency: "0 6 * * *",
    implemented: true,
  },
  {
    id: "sirene",
    name: "SIRENE — API Recherche d'entreprises (INSEE / DINUM)",
    category: "entreprises",
    url: "https://recherche-entreprises.api.gouv.fr",
    accessType: "API REST publique (sans clé), 7 requêtes par seconde",
    dataAvailable: "Code d'activité (NAF), nature juridique, tranche d'effectif, catégorie d'entreprise, état administratif, coordonnées du siège, statut de diffusion.",
    coverage: "France entière, toutes les entreprises et tous les établissements",
    updateFrequency: "Quotidienne",
    limitations:
      "Les entreprises créées dans les derniers jours peuvent ne pas encore y figurer. Les entrepreneurs individuels qui se sont opposés à la diffusion de leurs données (statut de diffusion partielle) sont exclus par l'application.",
    terms: "Données publiques SIRENE, réutilisation libre. Respect obligatoire du statut de diffusion des personnes physiques.",
    license: "Licence Ouverte / Open Licence 2.0",
    defaultStatus: "connected",
    syncFrequency: "0 6 * * *",
    implemented: true,
  },
];

export const sourceById = (id: string) => SOURCE_CATALOG.find((s) => s.id === id);

# Building Radar

Plateforme de détection de chantiers et d'opportunités commerciales pour artisans du bâtiment, à partir de **données publiques officielles**. Premier métier : **électricité**. L'architecture est multi-métiers : ajouter un métier revient à ajouter une entrée dans `src/lib/engine/trades.ts`.

> Objectif : permettre à un artisan de repérer les projets (permis, ventes, rénovations probables) avant que les clients ne le contactent, sans données inventées, sans scraping et en respectant le RGPD.

---

## 1. Audit des sources de données

Toutes les sources ci-dessous ont été **interrogées réellement** pendant le développement. Le statut affiché dans l'application (page *Sources de données*) est mis à jour par les connecteurs eux-mêmes : une source n'apparaît « connectée » qu'après une synchronisation réussie.

| Source | Accès | Données utilisées | Limites importantes | Statut |
|---|---|---|---|---|
| **Sitadel** (SDES, API DiDo) | API REST publique, sans clé | Permis de construire, déclarations préalables, permis d'aménager et de démolir : statut, dates, surfaces, logements, parcelles, demandeur s'il s'agit d'une personne morale | Seules les autorisations **délivrées** sont publiées, ainsi que leurs annulations, ouvertures et achèvements de chantier. Les dépôts, refus et dossiers en instruction ne sont pas publiés. Mise à jour mensuelle. | ✅ Connecté |
| **DVF géolocalisées** (DGFiP / Etalab) | Fichiers CSV par commune, sans clé | Mutations (date, nature, prix, type de bien, surfaces, parcelle) | Environ 6 mois de décalage ; Alsace-Moselle et Mayotte exclues ; noms des parties jamais publiés ; ré-identification et indexation interdites (pages en `noindex`). | ✅ Connecté |
| **DPE logements existants** (ADEME) | API data-fair, sans clé | Étiquettes énergie et GES, période de construction, chauffage, surface | Ne couvre que les biens diagnostiqués ; l'adresse est géocodée par l'ADEME (score vérifié). | ✅ Connecté |
| **BDNB** (CSTB) | API publique ; clé optionnelle pour des quotas plus élevés | Année de construction par parcelle | Couverture partielle : environ 18 % des parcelles interrogées dans le secteur test. 120 requêtes/min sans clé. | ✅ Connecté (clé optionnelle) |
| **Géoplateforme IGN, géocodage** | API publique | Géocodage BAN unitaire et en lot (CSV) | — | ✅ Connecté |
| **API Carto, cadastre** (IGN) | API publique | Contour et centroïde des parcelles | Parcelles issues de divisions récentes parfois absentes (1 sur 12 dans un échantillon). | ✅ Connecté |
| **geo.api.gouv.fr** | API publique | Référentiel des 34 969 communes (codes postaux, centroïdes, population) | — | ✅ Connecté |
| **Fonds de carte IGN** (Plan IGN v2, orthophotos, cadastre WMTS) | Services publics | Fonds sombre, plan, photo aérienne et parcelles | — | ✅ Utilisé |
| **Import CSV d'annonces** | Fichier fourni par l'utilisateur | Annonces dont l'utilisateur atteste détenir les droits | Attestation obligatoire et journalisée. | ✅ Fonctionnel |
| **Annonces via partenaire** | API sous contrat | Annonces de portails | **Nécessite un contrat ou abonnement** (agrégateur agréé). L'adaptateur est prêt (`LISTINGS_PARTNER_API_*`). | 🔒 Abonnement requis |
| **Plat'AU** (État) | Raccordement réservé aux services instructeurs | Dossiers déposés, en instruction, refusés | Pas d'accès ouvert au public. | 🔒 Partenariat requis |
| **Open data des collectivités** | Variable | Registres d'autorisations publiés par certaines villes | Formats hétérogènes, couverture très partielle. | ⏳ Non implémenté |
| **Géoportail de l'urbanisme** (GPU) | API publique | Zonage PLU | Utile pour du contexte, pas pour détecter des projets. | ⏳ Non implémenté |
| **BOAMP** | API publique | Marchés publics de travaux | Hors périmètre du MVP (marchés publics). | ⏳ Non implémenté |
| **RNB** (Référentiel national des bâtiments) | API publique | Identifiant bâtiment | Amélioration future du rapprochement. | ⏳ Non implémenté |

La documentation complète de chaque source (URL, type d'accès, données, couverture, fréquence, limites, conditions d'utilisation, licence) se trouve dans `src/lib/connectors/catalog.ts`. Elle est recopiée dans la table `data_sources` et affichée dans l'application.

**Ce qui n'est volontairement pas fait :**
- **Aucun scraping de portail immobilier.** Les conditions d'utilisation de ces sites l'interdisent, et leurs protections anti-robots ne sont pas contournées.
- **Aucune collecte de coordonnées de propriétaires.** Les seuls noms affichés sont ceux des personnes morales publiés par Sitadel. Les contacts du CRM sont saisis à la main, avec une base légale et une origine obligatoires, et effacés automatiquement au bout de 3 ans.
- **Pas d'affirmation sur l'état d'une installation électrique.** L'analyse parle de « besoins potentiels » et liste explicitement les informations inconnues.

## 2. Architecture

```
Navigateur ──► Next.js (App Router)  ──►  PostgreSQL + PostGIS (RLS)
                │  pages serveur              ▲
                │  API /api/* (Zod, rate limit, audit)
                │  enfile des jobs (pg-boss) ─┘
                ▼
            Worker (worker/index.ts) — traitements lourds hors requêtes utilisateur
              • sector-sync   : collecte → normalisation → géocodage → rapprochement
                                → enrichissement BDNB → scoring → IA (option) → alertes
              • listings-import, rescore, scheduler (quotidien 5 h),
                digests (7 h 30), maintenance (rappels de tâches, rétention RGPD)
```

- **Rapprochement des sources :** les événements (permis, ventes, DPE, annonces) sont rattachés à un *bien* par parcelle cadastrale, puis par identifiant BAN, puis par adresse normalisée, puis par proximité (8 m maximum, points précis uniquement). Les doublons sont fusionnés sans perte du suivi CRM (`app.merge_properties`).
- **Moteur d'analyse :**
  - Des signaux factuels, indépendants du métier, sont pondérés par métier. Le score est borné à 0–100 et explicable : chaque point est justifié par un fait source.
  - Bandes de score : 80–100 très intéressante, 60–79 intéressante, 40–59 à surveiller, 0–39 faible potentiel.
  - Le score mesure un intérêt commercial ; ce n'est pas une probabilité de signature.
- **Pondérations :** elles sont modifiables par l'utilisateur (page *Métiers*), et le re-scoring tourne en tâche de fond sans nouvelle collecte.
- **IA (optionnelle) :** l'API Claude produit une synthèse factuelle et classe les descriptions d'annonces.
  - Les sorties sont contraintes par un schéma.
  - Le modèle ne reçoit que des données structurées.
  - Les extraits cités sont vérifiés mot pour mot dans le texte source.
  - Le **repli côté serveur** (`server-side-fallback`) est activé : si le modèle configuré est indisponible, l'API peut répondre avec un modèle de repli.
  - Sans clé API, tout fonctionne en mode déterministe.
- **Authentification :** elle est intégrée à l'application (bcrypt, cookie JWT HttpOnly). Supabase Auth n'est pas utilisé ici, faute de pouvoir l'exécuter dans l'environnement de développement (pas de Docker).
  - L'isolation est assurée par la **RLS PostgreSQL** : chaque requête utilisateur s'exécute sous le rôle `app_user` avec `app.user_id`. Elle est couverte par `tests/integration/rls.test.ts`.
  - Le schéma reste compatible avec Supabase (Postgres + PostGIS). Le passage à Supabase Auth consisterait à remplacer `app.current_user_id()` par `auth.uid()`.
- **Sécurité et conformité :**
  - Limitation de débit globale et par route.
  - Journal d'audit des actions CRM, exports et suppressions.
  - Export complet des données (RGPD art. 15/20) et suppression du compte (art. 17).
  - Durée de conservation configurable.
  - En-têtes de sécurité HTTP.

## 3. Installation

**Option la plus simple : Docker.** Installez Docker Desktop, puis :

```bash
cp .env.example .env              # remplacer AUTH_SECRET par une valeur aléatoire
docker compose up --build         # base PostGIS + installation + site + worker
```

Ouvrez ensuite http://localhost:3000.

**Sans Docker.** Prérequis : Node 22, PostgreSQL 16 avec PostGIS 3 (ou un projet Supabase).

```bash
npm install
cp .env.example .env              # renseigner DATABASE_URL et AUTH_SECRET (openssl rand -base64 48)
npm run setup                     # schéma, RLS, catalogue des sources, 34 969 communes
npm run build && npm start        # application web (port 3000)
npm run worker                    # dans un second terminal : traitements de fond
```

Pour créer un compte de démonstration avec le secteur « Montpellier Nord » (8 communes) et lancer sa synchronisation réelle :

```bash
npm run sync:sector -- --demo demo@building-radar.local    # mot de passe : demo-password-123
```

Tests :

```bash
npm test                     # 30 tests unitaires (normalisation, adresses, rapprochement, mots-clés, scoring)
npm run test:integration     # isolation RLS sur une vraie base
npm run test:e2e             # parcours complet dans un navigateur, avec les vraies sources (≈ 30 s)
npm run typecheck
```

## 4. Déploiement

Le guide pas à pas se trouve dans **[docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md)** : Supabase pour la base, Vercel pour le site, Render pour le worker (`render.yaml` fourni), ainsi que les vérifications et les obligations légales avant l'ouverture commerciale.

L'intégration continue sur GitHub Actions vérifie à chaque push les types, les tests unitaires et d'intégration, et le build. Le parcours de bout en bout tourne chaque nuit.

## 5. État d'avancement

**Fonctionne réellement (testé avec des données réelles) :**
- Comptes : inscription, connexion, changement de mot de passe et réinitialisation par e-mail (lien à usage unique valable 1 h ; les anciennes sessions sont invalidées).
- Secteurs : création par communes, codes postaux, département, rayon autour d'une adresse ou zone dessinée.
- Synchronisation manuelle et automatique. Exemple réel : Montpellier Nord, 8 communes, en 105 s. Sur un rayon de 3 km autour de Jacou, 1 137 biens ont été analysés et 200 opportunités créées.
- Collecte Sitadel, DVF, DPE et BDNB ; géocodage ; rapprochement ; scoring électricité ; alertes in-app.
- Tableau de bord, carte (clusters, code couleur, rayon, zone dessinée, cadastre, contour de parcelle), liste filtrable, export CSV, fiche détaillée avec sources et chronologie.
- CRM : statuts, Kanban, notes, tâches et rappels, contacts, documents, historique.
- Notifications, paramètres, éditeur de pondérations, historique des synchronisations, export et suppression RGPD, import CSV d'annonces.

**Métier « Création de site web » (entreprises) :**
- Sources : annonces légales **BODACC** (créations, immatriculations, rachats de fonds, changements de nom, d'activité ou d'adresse) et **SIRENE** (activité NAF, effectif, état, statut de diffusion). Sans clé.
- Page *Sites web : entreprises* : entreprises des secteurs classées par score de besoin d'un site (0–100, expliqué point par point), fourchette de prix conseillée (création + mensuel), prompt prêt à coller dans Claude Code, suivi commercial et export CSV.
- Exclusions automatiques : holdings et sociétés civiles, entreprises fermées, entrepreneurs opposés à la diffusion de leurs données (SIRENE).
- Limites : les sources officielles ne disent pas si l'entreprise a déjà un site, et ne donnent ni téléphone ni e-mail. Le prompt ne contient que des faits vérifiés ; le reste est marqué « À COMPLÉTER ».
- Exemple réel (Montpellier Nord, 12 mois) : 1 466 entreprises repérées, 494 retenues après exclusions, en 28 s.

**Nécessite une clé ou une configuration :**
- `ANTHROPIC_API_KEY` : synthèses IA et classification des annonces.
- `SMTP_*` : alertes, résumés et liens de réinitialisation du mot de passe par e-mail. Sans SMTP, les notifications restent dans l'application et la réinitialisation par e-mail est indisponible (le changement de mot de passe une fois connecté fonctionne toujours).
- `BDNB_API_KEY` (optionnel) : quotas plus élevés.

**Nécessite une autorisation ou un abonnement :** annonces de portails (contrat avec un fournisseur agréé) et Plat'AU (dépôts, refus, dossiers en instruction).

**Reste à développer :**
- Connecteurs open data des collectivités, RNB et GPU.
- Stockage des documents dans Supabase Storage (aujourd'hui en `bytea`, 10 Mo maximum).
- Bascule optionnelle vers Supabase Auth.
- Activation des métiers autres que l'électricité (définitions prêtes, désactivées).

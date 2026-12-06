# Déploiement de Building Radar

Trois éléments à mettre en place :

| Élément | Service conseillé | Rôle | Coût indicatif |
|---|---|---|---|
| Base de données | **Supabase** (Postgres + PostGIS) | Données publiques collectées, comptes, CRM | Gratuit au départ, 25 $/mois en Pro |
| Site web | **Vercel** | Pages et API | Gratuit (Hobby) ou 20 $/mois (Pro, usage commercial) |
| Worker | **Render** (ou Railway, Fly.io, un VPS) | Synchronisations, alertes, e-mails, rétention | Environ 7 $/mois |

Le worker doit tourner **en continu**. Vercel ne peut pas l'héberger, car ses fonctions s'arrêtent après chaque requête.

---

## 1. Base Supabase

1. Créez un projet sur https://supabase.com et choisissez la région *Europe (Paris ou Francfort)*.
2. Dans *Project Settings → Database → Connection string*, copiez l'URL du **Session pooler** (port 5432), en remplaçant `[YOUR-PASSWORD]` par votre mot de passe.
3. Depuis votre ordinateur, dans le dossier du projet :

   ```bash
   DATABASE_URL="postgresql://postgres.xxxx:MOTDEPASSE@aws-0-eu-west-3.pooler.supabase.com:5432/postgres" npm run setup
   ```

   Cette commande crée les tables, les extensions (PostGIS, unaccent, pg_trgm, citext), la sécurité RLS et le catalogue des sources, puis importe les 34 969 communes.

Sécurité : les tables applicatives ne sont pas exposées à l'API automatique de Supabase. Les droits des rôles `anon` et `authenticated` sont révoqués, et l'application se connecte directement à Postgres.

## 2. Site web sur Vercel

1. Sur https://vercel.com, choisissez *Add New → Project*, puis importez le dépôt `suprader21-eng/building-radar`.
2. Gardez le *Framework* sur Next.js et les commandes par défaut.
3. Dans *Environment Variables*, ajoutez :

   | Variable | Valeur |
   |---|---|
   | `DATABASE_URL` | URL du Session pooler Supabase |
   | `DB_POOL_MAX` | `3` (chaque fonction serverless ouvre son propre pool) |
   | `AUTH_SECRET` | Résultat de `openssl rand -base64 48`, **identique** pour le site et le worker |
   | `APP_URL` | L'adresse du site, par exemple `https://building-radar.vercel.app` |
   | `ANTHROPIC_API_KEY` | Optionnel : synthèses IA |

4. Lancez *Deploy*.

## 3. Worker sur Render

1. Sur https://render.com, choisissez *New → Blueprint*, puis le dépôt `building-radar`. Le fichier `render.yaml` est détecté automatiquement.
2. Renseignez les mêmes variables que pour Vercel. Pour `DB_POOL_MAX`, gardez la valeur par défaut.
3. Pour les e-mails, ajoutez `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` et `SMTP_FROM`. Brevo, Mailjet, OVH ou Scaleway TEM conviennent.

Le worker :
- synchronise chaque jour à 5 h les secteurs en mode automatique ;
- envoie les résumés à 7 h 30 et les rappels de tâches toutes les 15 minutes ;
- applique la durée de conservation chaque nuit à 3 h.

## 4. Vérifications après déploiement

- `https://VOTRE-SITE/api/health` doit répondre `{"ok":true,"db":"up"}`.
- Créez un compte, puis un secteur. Sous *Historique des analyses*, la synchronisation doit passer de « En file d'attente » à « Terminée » en moins de 2 minutes. Si elle reste en file d'attente, le worker ne tourne pas : vérifiez ses journaux sur Render.

## 5. Fonctionnement en local avec Docker

Il suffit d'installer Docker Desktop :

```bash
cp .env.example .env        # remplacer AUTH_SECRET par une valeur aléatoire
docker compose up --build   # base PostGIS + installation + site + worker
```

Ouvrez ensuite http://localhost:3000.

## 6. Intégration continue (GitHub Actions)

- **`.github/workflows/ci.yml`**, à chaque push : types, tests unitaires, migrations sur une vraie base PostGIS, tests d'isolation RLS, build de production.
- **`.github/workflows/e2e.yml`**, chaque nuit et à la demande (*Actions → E2E → Run workflow*) : parcours complet dans un navigateur, avec les vraies sources publiques.

## 7. Avant l'ouverture commerciale

- Rédigez des **mentions légales et des CGU** au nom de votre entreprise. Une politique de confidentialité type se trouve sur `/legal/privacy` : complétez-la avec votre identité de responsable de traitement.
- Tenez à jour le **registre des traitements RGPD**.
- Gardez à l'esprit que **DVF** interdit la ré-identification des personnes et l'indexation par les moteurs de recherche : l'application est déjà en `noindex`.
- Pour la **prospection par téléphone**, consultez Bloctel avant d'appeler des particuliers.

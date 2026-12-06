-- =============================================================================
-- BUILDING RADAR — schéma initial
-- Compatible PostgreSQL 15+ / Supabase. Requiert PostGIS.
--
-- Principes :
--  * Les données publiques (Open Data) sont stockées UNE fois et partagées :
--    raw_records, properties, urban_planning_records, real_estate_transactions,
--    energy_diagnostics, real_estate_listings, communes, data_sources.
--    Elles sont en lecture seule pour le rôle applicatif.
--  * Les données utilisateur (secteurs, opportunités, CRM, notifications...)
--    sont protégées par Row Level Security : le serveur exécute chaque requête
--    utilisateur avec `SET LOCAL ROLE app_user` + `app.user_id`.
--  * Chaque enregistrement métier garde sa source (source_id) et sa trace brute
--    (raw_record_id) : exigence de traçabilité.
-- =============================================================================

create extension if not exists postgis;
create extension if not exists citext;
create extension if not exists pg_trgm;
create extension if not exists pgcrypto;

create schema if not exists app;

-- Rôle applicatif soumis à la RLS ------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin noinherit;
  end if;
end $$;
grant app_user to current_user;
grant usage on schema public, app to app_user;

create or replace function app.current_user_id() returns uuid
language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create or replace function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- =============================================================================
-- RÉFÉRENTIELS
-- =============================================================================

create table communes (
  code          text primary key,              -- code INSEE
  name          text not null,
  postal_codes  text[] not null default '{}',
  dep_code      text not null,
  population    integer,
  centroid      geometry(Point, 4326),
  updated_at    timestamptz not null default now()
);
create index communes_centroid_gix on communes using gist (centroid);
create index communes_name_trgm on communes using gin (name gin_trgm_ops);
create index communes_postal_gin on communes using gin (postal_codes);
create index communes_dep_idx on communes (dep_code);

create table data_sources (
  id                text primary key,           -- ex. 'sitadel', 'dvf'
  name              text not null,
  category          text not null check (category in ('urbanisme','transactions','annonces','energie','batiment','geographie')),
  url               text not null,
  access_type       text not null,
  data_available    text not null,
  coverage          text not null,
  update_frequency  text not null,
  limitations       text not null,
  terms             text not null,
  license           text,
  status            text not null default 'not_connected'
                    check (status in ('connected','degraded','error','not_connected','requires_key','requires_partnership','disabled')),
  sync_frequency    text,                        -- expression cron indicative
  last_sync_at      timestamptz,
  last_success_at   timestamptz,
  last_error        text,
  records_count     bigint not null default 0,
  configuration     jsonb not null default '{}'::jsonb,
  updated_at        timestamptz not null default now()
);

-- Trace brute de chaque enregistrement importé (traçabilité / rejouabilité)
create table raw_records (
  id            bigserial primary key,
  source_id     text not null references data_sources(id),
  external_id   text not null,
  raw_data      jsonb not null,
  content_hash  text not null,
  imported_at   timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  unique (source_id, external_id)
);
create index raw_records_last_seen_idx on raw_records (source_id, last_seen_at);

-- =============================================================================
-- BIENS ET ÉVÉNEMENTS (données publiques partagées)
-- =============================================================================

create table properties (
  id                         uuid primary key default gen_random_uuid(),
  commune_code               text not null,
  address                    text,
  postal_code                text,
  city                       text,
  location                   geometry(Point, 4326),
  location_source            text,               -- 'dvf', 'ban', 'dpe'...
  parcel_refs                text[] not null default '{}',  -- identifiants cadastraux 14 car.
  ban_ids                    text[] not null default '{}',  -- identifiants BAN (clé d'interopérabilité)
  address_keys               text[] not null default '{}',  -- clé normalisée insee|numéro|voie
  property_type              text check (property_type in ('maison','appartement','immeuble','terrain','local','dependance','mixte','inconnu')),
  surface                    numeric,
  construction_year          integer,
  construction_year_source   text,
  enriched_at                timestamptz,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);
create index properties_location_gix on properties using gist (location);
create index properties_parcels_gin on properties using gin (parcel_refs);
create index properties_ban_gin on properties using gin (ban_ids);
create index properties_addrkeys_gin on properties using gin (address_keys);
create index properties_commune_idx on properties (commune_code);
create trigger properties_touch before update on properties for each row execute function app.touch_updated_at();

create table urban_planning_records (
  id                     uuid primary key default gen_random_uuid(),
  source_id              text not null references data_sources(id),
  external_id            text not null,          -- numéro de dossier
  raw_record_id          bigint references raw_records(id) on delete set null,
  property_id            uuid references properties(id) on delete set null,
  dataset                text not null,          -- logements | locaux | amenager | demolir
  authorization_type     text not null check (authorization_type in ('PC','DP','PA','PD','PCMI','AUTRE')),
  status                 text not null check (status in ('filed','under_review','authorized','refused','withdrawn','cancelled','started','completed','unknown')),
  submission_date        date,
  decision_date          date,
  works_start_date       date,
  completion_date        date,
  source_updated_month   text,
  authority              text,
  description            text,                   -- libellé généré à partir des champs structurés (pas de texte libre en source)
  project_nature         text,
  is_new_construction    boolean,
  is_extension           boolean,
  is_elevation           boolean,
  adds_levels            boolean,
  housing_units_created  integer,
  housing_units_demolished integer,
  housing_type           text,
  surface_created        numeric,
  surface_before         numeric,
  surface_demolished     numeric,
  land_area              numeric,
  levels_max             integer,
  has_pool               boolean,
  has_garage             boolean,
  has_veranda            boolean,
  is_social_housing      boolean,
  photovoltaic           boolean,
  applicant_name         text,                   -- uniquement personnes morales (publié par le SDES)
  applicant_siren        text,
  applicant_ape          text,
  architect              boolean,
  commune_code           text not null,
  address                text,
  postal_code            text,
  parcel_refs            text[] not null default '{}',
  location               geometry(Point, 4326),
  geocode_score          numeric,
  geocode_label          text,
  ban_id                 text,
  geocoded_at            timestamptz,
  first_seen_at          timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (source_id, external_id)
);
create index upr_location_gix on urban_planning_records using gist (location);
create index upr_commune_date_idx on urban_planning_records (commune_code, decision_date desc);
create index upr_property_idx on urban_planning_records (property_id);
create index upr_parcels_gin on urban_planning_records using gin (parcel_refs);
create index upr_status_idx on urban_planning_records (status);
create trigger upr_touch before update on urban_planning_records for each row execute function app.touch_updated_at();

create table urban_planning_status_history (
  id           bigserial primary key,
  record_id    uuid not null references urban_planning_records(id) on delete cascade,
  old_status   text,
  new_status   text not null,
  detected_at  timestamptz not null default now()
);
create index upsh_record_idx on urban_planning_status_history (record_id, detected_at desc);

create table real_estate_transactions (
  id                uuid primary key default gen_random_uuid(),
  source_id         text not null references data_sources(id),
  external_id       text not null,               -- id_mutation|id_parcelle
  raw_record_id     bigint references raw_records(id) on delete set null,
  property_id       uuid references properties(id) on delete set null,
  mutation_id       text not null,
  transaction_date  date not null,
  nature            text not null,               -- Vente, VEFA, Adjudication...
  transaction_price numeric,                     -- valeur foncière de la mutation (peut couvrir plusieurs lots)
  property_type     text,
  local_types       text[] not null default '{}',
  built_surface     numeric,
  land_surface      numeric,
  rooms             integer,
  lots_count        integer,
  parcel_ref        text,
  address           text,
  postal_code       text,
  commune_code      text not null,
  location          geometry(Point, 4326),
  first_seen_at     timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (source_id, external_id)
);
create index ret_location_gix on real_estate_transactions using gist (location);
create index ret_commune_date_idx on real_estate_transactions (commune_code, transaction_date desc);
create index ret_property_idx on real_estate_transactions (property_id);
create index ret_parcel_idx on real_estate_transactions (parcel_ref);
create trigger ret_touch before update on real_estate_transactions for each row execute function app.touch_updated_at();

create table energy_diagnostics (
  id                  uuid primary key default gen_random_uuid(),
  source_id           text not null references data_sources(id),
  external_id         text not null,              -- numéro DPE
  raw_record_id       bigint references raw_records(id) on delete set null,
  property_id         uuid references properties(id) on delete set null,
  diagnostic_date     date not null,
  energy_label        text,
  ghg_label           text,
  building_type       text,
  construction_year   integer,
  construction_period text,
  living_area         numeric,
  heating_energy      text,
  heating_system      text,
  address             text,
  postal_code         text,
  ban_id              text,
  commune_code        text not null,
  location            geometry(Point, 4326),
  first_seen_at       timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (source_id, external_id)
);
create index ed_location_gix on energy_diagnostics using gist (location);
create index ed_commune_date_idx on energy_diagnostics (commune_code, diagnostic_date desc);
create index ed_property_idx on energy_diagnostics (property_id);
create trigger ed_touch before update on energy_diagnostics for each row execute function app.touch_updated_at();

create table real_estate_listings (
  id                  uuid primary key default gen_random_uuid(),
  source_id           text not null references data_sources(id),
  external_id         text not null,
  raw_record_id       bigint references raw_records(id) on delete set null,
  property_id         uuid references properties(id) on delete set null,
  listing_date        date,
  listing_price       numeric,
  property_type       text,
  surface             numeric,
  rooms               integer,
  construction_year   integer,
  description         text,
  detected_keywords   text[] not null default '{}',
  source_url          text,
  availability_status text not null default 'unknown' check (availability_status in ('available','under_offer','sold','withdrawn','unknown')),
  address             text,
  postal_code         text,
  commune_code        text,
  location            geometry(Point, 4326),
  imported_by         uuid,                        -- utilisateur ayant importé un flux autorisé
  first_seen_at       timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (source_id, external_id)
);
create index rel_location_gix on real_estate_listings using gist (location);
create index rel_commune_idx on real_estate_listings (commune_code, listing_date desc);
create index rel_property_idx on real_estate_listings (property_id);
create trigger rel_touch before update on real_estate_listings for each row execute function app.touch_updated_at();

-- Cache de géocodage (évite les appels répétés à la Géoplateforme)
create table geocode_cache (
  query_key   text primary key,
  label       text,
  score       numeric,
  ban_id      text,
  location    geometry(Point, 4326),
  result_type text,
  created_at  timestamptz not null default now()
);

-- Chronologie unifiée d'un bien
create view property_timeline as
  select property_id, 'permit'::text as event_type, coalesce(decision_date, submission_date) as event_date,
         source_id, id as ref_id, authorization_type || ' ' || external_id || ' — ' || coalesce(description, '') as summary, status as detail
    from urban_planning_records where property_id is not null
  union all
  select record.property_id, 'permit_status', h.detected_at::date, record.source_id, record.id,
         'Changement de statut ' || record.authorization_type || ' ' || record.external_id, coalesce(h.old_status, '∅') || ' → ' || h.new_status
    from urban_planning_status_history h join urban_planning_records record on record.id = h.record_id
   where record.property_id is not null and h.old_status is not null
  union all
  select property_id, 'transaction', transaction_date, source_id, id,
         nature || ' — ' || coalesce(property_type, 'bien') || coalesce(' — ' || to_char(transaction_price, 'FM999G999G999') || ' €', ''), null
    from real_estate_transactions where property_id is not null
  union all
  select property_id, 'dpe', diagnostic_date, source_id, id,
         'DPE ' || coalesce(energy_label, '?') || coalesce(' — ' || building_type, '') || coalesce(' — construit ' || coalesce(construction_year::text, construction_period), ''), null
    from energy_diagnostics where property_id is not null
  union all
  select property_id, 'listing', listing_date, source_id, id,
         'Annonce ' || coalesce(property_type, '') || coalesce(' — ' || to_char(listing_price, 'FM999G999G999') || ' €', ''), availability_status
    from real_estate_listings where property_id is not null;

-- =============================================================================
-- UTILISATEURS & DONNÉES PRIVÉES (RLS)
-- =============================================================================

create table users (
  id             uuid primary key default gen_random_uuid(),
  email          citext not null unique,
  password_hash  text not null,
  full_name      text,
  company_name   text,
  created_at     timestamptz not null default now(),
  last_login_at  timestamptz
);

create table user_settings (
  user_id               uuid primary key references users(id) on delete cascade,
  trade_code            text not null default 'electricite',
  scoring_overrides     jsonb not null default '{}'::jsonb,   -- { "weights": { factor: points }, "minScore": n }
  notify_in_app         boolean not null default true,
  notify_email          boolean not null default false,
  digest_frequency      text not null default 'none' check (digest_frequency in ('none','daily','weekly')),
  last_digest_at        timestamptz,
  data_retention_days   integer not null default 730 check (data_retention_days between 30 and 3650),
  updated_at            timestamptz not null default now()
);

create table trades (
  code        text primary key,
  name        text not null,
  enabled     boolean not null default false,
  config      jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

create table sectors (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users(id) on delete cascade,
  name            text not null,
  mode            text not null check (mode in ('communes','radius','polygon','department','postal_codes')),
  commune_codes   text[] not null default '{}',     -- communes couvertes (résolues)
  department_code text,
  postal_codes    text[] not null default '{}',
  center          geometry(Point, 4326),
  center_label    text,
  radius_m        integer check (radius_m is null or radius_m between 500 and 100000),
  geometry        geometry(Geometry, 4326),          -- zone effective (polygone dessiné ou tampon du rayon)
  trade_codes     text[] not null default '{electricite}',
  filters         jsonb not null default '{}'::jsonb, -- { lookbackMonths, dvfYears, minScore, propertyTypes }
  alert_config    jsonb not null default '{"enabled": true, "minScore": 60, "events": ["new_opportunity","high_score","new_permit","new_sale","multi_units"]}'::jsonb,
  auto_sync       boolean not null default true,
  last_sync_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, name)
);
create index sectors_user_idx on sectors (user_id);
create index sectors_geom_gix on sectors using gist (geometry);
create trigger sectors_touch before update on sectors for each row execute function app.touch_updated_at();

create table sync_runs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references users(id) on delete cascade,
  sector_id    uuid references sectors(id) on delete cascade,
  kind         text not null check (kind in ('sector_sync','reference','listings_import','digest','retention')),
  trigger      text not null default 'manual' check (trigger in ('manual','schedule','system')),
  status       text not null default 'queued' check (status in ('queued','running','success','partial','failed')),
  job_id       text,
  stats        jsonb not null default '{}'::jsonb,
  steps        jsonb not null default '[]'::jsonb,   -- journal des étapes
  error        text,
  queued_at    timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
create index sync_runs_user_idx on sync_runs (user_id, queued_at desc);
create index sync_runs_sector_idx on sync_runs (sector_id, queued_at desc);

create table opportunities (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references users(id) on delete cascade,
  property_id           uuid not null references properties(id) on delete cascade,
  trade_code            text not null references trades(code),
  sector_ids            uuid[] not null default '{}',
  score                 integer not null check (score between 0 and 100),
  priority              text not null check (priority in ('very_high','high','medium','low')),
  category              text not null,
  project_type          text not null,
  title                 text not null,
  needs                 text[] not null default '{}',
  estimated_min         integer,
  estimated_max         integer,
  estimate_basis        text,
  confidence            text not null check (confidence in ('high','medium','low')),
  analysis              jsonb not null,              -- facteurs, faits vérifiés, inconnues, sources
  ai_summary            text,
  ai_model              text,
  ai_generated_at       timestamptz,
  last_event_date       date,
  is_cancelled          boolean not null default false,
  -- CRM
  status                text not null default 'new'
                        check (status in ('new','to_contact','contacted','waiting','meeting','quote_sent','won','lost','no_follow_up')),
  quote_amount          numeric,
  outcome               text,
  tags                  text[] not null default '{}',
  pinned                boolean not null default false,
  first_detected_at     timestamptz not null default now(),
  analysis_updated_at   timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (user_id, property_id, trade_code)
);
create index opp_user_score_idx on opportunities (user_id, score desc);
create index opp_user_status_idx on opportunities (user_id, status);
create index opp_user_detected_idx on opportunities (user_id, first_detected_at desc);
create index opp_sectors_gin on opportunities using gin (sector_ids);
create index opp_tags_gin on opportunities using gin (tags);
create trigger opp_touch before update on opportunities for each row execute function app.touch_updated_at();

create table opportunity_score_history (
  id              bigserial primary key,
  opportunity_id  uuid not null references opportunities(id) on delete cascade,
  user_id         uuid not null references users(id) on delete cascade,
  score           integer not null,
  priority        text not null,
  computed_at     timestamptz not null default now()
);
create index osh_opp_idx on opportunity_score_history (opportunity_id, computed_at desc);

create table crm_notes (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users(id) on delete cascade,
  opportunity_id  uuid not null references opportunities(id) on delete cascade,
  body            text not null check (length(body) between 1 and 10000),
  created_at      timestamptz not null default now()
);
create index crm_notes_opp_idx on crm_notes (opportunity_id, created_at desc);

create table crm_tasks (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users(id) on delete cascade,
  opportunity_id  uuid references opportunities(id) on delete cascade,
  title           text not null check (length(title) between 1 and 500),
  due_date        timestamptz,
  remind_at       timestamptz,
  reminded_at     timestamptz,
  status          text not null default 'todo' check (status in ('todo','done','cancelled')),
  created_at      timestamptz not null default now(),
  completed_at    timestamptz
);
create index crm_tasks_user_idx on crm_tasks (user_id, status, due_date);
create index crm_tasks_remind_idx on crm_tasks (remind_at) where status = 'todo' and reminded_at is null;

-- Contacts : uniquement saisis par l'utilisateur, avec base légale RGPD obligatoire.
create table crm_contacts (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references users(id) on delete cascade,
  opportunity_id       uuid not null references opportunities(id) on delete cascade,
  contact_name         text not null,
  contact_information  text,
  lawful_basis         text not null check (lawful_basis in ('consent','contract','legitimate_interest_b2b','public_professional_data')),
  data_origin          text not null,                -- comment la donnée a été obtenue (ex. « appel entrant »)
  notes                text,
  collected_at         timestamptz not null default now(),
  erase_after          date
);
create index crm_contacts_opp_idx on crm_contacts (opportunity_id);

create table crm_documents (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users(id) on delete cascade,
  opportunity_id  uuid not null references opportunities(id) on delete cascade,
  file_name       text not null,
  mime_type       text not null,
  size_bytes      integer not null check (size_bytes <= 10485760),
  content         bytea not null,                   -- MVP ; Supabase Storage recommandé en production
  created_at      timestamptz not null default now()
);
create index crm_documents_opp_idx on crm_documents (opportunity_id);

create table notifications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users(id) on delete cascade,
  opportunity_id  uuid references opportunities(id) on delete cascade,
  sector_id       uuid references sectors(id) on delete set null,
  type            text not null,
  title           text not null,
  body            text,
  dedupe_key      text,
  read_at         timestamptz,
  emailed_at      timestamptz,
  created_at      timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notif_user_idx on notifications (user_id, created_at desc);
create index notif_unread_idx on notifications (user_id) where read_at is null;

create table audit_logs (
  id              bigserial primary key,
  user_id         uuid references users(id) on delete cascade,
  action          text not null,
  entity_type     text,
  entity_id       text,
  opportunity_id  uuid references opportunities(id) on delete cascade,
  details         jsonb not null default '{}'::jsonb,
  ip              text,
  created_at      timestamptz not null default now()
);
create index audit_user_idx on audit_logs (user_id, created_at desc);
create index audit_opp_idx on audit_logs (opportunity_id, created_at desc);

create table rate_limits (
  key           text primary key,
  window_start  timestamptz not null,
  count         integer not null
);

create table listing_imports (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id) on delete cascade,
  file_name     text not null,
  provider      text not null,
  rights_attestation text not null,               -- déclaration de droit d'usage du flux
  content       text not null,
  status        text not null default 'queued' check (status in ('queued','processing','done','failed')),
  stats         jsonb not null default '{}'::jsonb,
  error         text,
  created_at    timestamptz not null default now()
);

-- =============================================================================
-- DROITS & ROW LEVEL SECURITY
-- =============================================================================

-- Données publiques : lecture seule pour le rôle applicatif
grant select on communes, data_sources, properties, urban_planning_records, urban_planning_status_history,
  real_estate_transactions, energy_diagnostics, real_estate_listings, property_timeline, trades to app_user;

-- Données privées
grant select, insert, update, delete on user_settings, sectors, opportunities, crm_notes, crm_tasks,
  crm_contacts, crm_documents, notifications, listing_imports to app_user;
grant select on opportunity_score_history, sync_runs to app_user;
grant insert on sync_runs to app_user;
grant select, insert on audit_logs to app_user;
grant usage on sequence audit_logs_id_seq to app_user;
grant select, update (full_name, company_name) on users to app_user;

alter table users enable row level security;
alter table user_settings enable row level security;
alter table sectors enable row level security;
alter table sync_runs enable row level security;
alter table opportunities enable row level security;
alter table opportunity_score_history enable row level security;
alter table crm_notes enable row level security;
alter table crm_tasks enable row level security;
alter table crm_contacts enable row level security;
alter table crm_documents enable row level security;
alter table notifications enable row level security;
alter table audit_logs enable row level security;
alter table listing_imports enable row level security;

create policy users_self on users for all to app_user
  using (id = app.current_user_id()) with check (id = app.current_user_id());

do $$
declare t text;
begin
  foreach t in array array['user_settings','sectors','sync_runs','opportunities','opportunity_score_history',
                           'crm_notes','crm_tasks','crm_contacts','crm_documents','notifications','audit_logs','listing_imports']
  loop
    execute format('create policy %I on %I for all to app_user using (user_id = app.current_user_id()) with check (user_id = app.current_user_id())', t || '_owner', t);
  end loop;
end $$;

-- Les objets liés à une opportunité doivent appartenir à une opportunité de l'utilisateur
create policy crm_notes_opp_owner on crm_notes as restrictive for all to app_user
  using (exists (select 1 from opportunities o where o.id = opportunity_id and o.user_id = app.current_user_id()))
  with check (exists (select 1 from opportunities o where o.id = opportunity_id and o.user_id = app.current_user_id()));
create policy crm_contacts_opp_owner on crm_contacts as restrictive for all to app_user
  using (exists (select 1 from opportunities o where o.id = opportunity_id and o.user_id = app.current_user_id()))
  with check (exists (select 1 from opportunities o where o.id = opportunity_id and o.user_id = app.current_user_id()));
create policy crm_documents_opp_owner on crm_documents as restrictive for all to app_user
  using (exists (select 1 from opportunities o where o.id = opportunity_id and o.user_id = app.current_user_id()))
  with check (exists (select 1 from opportunities o where o.id = opportunity_id and o.user_id = app.current_user_id()));
create policy crm_tasks_opp_owner on crm_tasks as restrictive for all to app_user
  using (opportunity_id is null or exists (select 1 from opportunities o where o.id = opportunity_id and o.user_id = app.current_user_id()))
  with check (opportunity_id is null or exists (select 1 from opportunities o where o.id = opportunity_id and o.user_id = app.current_user_id()));

-- Supabase : ne jamais exposer ces tables via PostgREST aux rôles anon/authenticated
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema public from authenticated';
  end if;
end $$;

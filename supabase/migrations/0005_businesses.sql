-- =============================================================================
-- Métier « Création de site web » : entreprises et événements légaux (données publiques)
--  * businesses       : entreprises repérées (BODACC) enrichies par SIRENE — données partagées
--  * business_events  : annonces BODACC (création, immatriculation, rachat, modification)
--  * business_leads   : suivi commercial propre à chaque utilisateur (RLS)
-- =============================================================================

alter table data_sources drop constraint if exists data_sources_category_check;
alter table data_sources add constraint data_sources_category_check
  check (category in ('urbanisme','transactions','annonces','energie','batiment','geographie','entreprises'));

create table businesses (
  siren             text primary key check (siren ~ '^[0-9]{9}$'),
  name              text not null,                 -- nom affiché : nom commercial, enseigne ou dénomination
  legal_name        text,                          -- dénomination (personne morale) ou nom de l'entrepreneur individuel
  commercial_name   text,
  is_individual     boolean not null default false,
  legal_form        text,                          -- libellé publié au BODACC
  legal_form_code   text,                          -- nature juridique INSEE
  capital_eur       numeric,
  naf_code          text,
  activity          text,                          -- activité déclarée (BODACC, texte publié)
  address           text,
  postal_code       text,
  city              text,
  commune_code      text references communes(code),
  location          geometry(Point, 4326),
  created_on        date,
  employees_band    text,                          -- tranche d'effectif INSEE
  company_category  text,                          -- PME, ETI, GE
  diffusible        boolean not null default true, -- statut de diffusion SIRENE
  active            boolean not null default true,
  sirene_checked_at timestamptz,
  score             int,
  score_band        text,
  score_details     jsonb not null default '{}'::jsonb,
  site_type         text,
  last_event_on     date,
  updated_at        timestamptz not null default now()
);
create index businesses_commune_idx on businesses (commune_code);
create index businesses_score_idx on businesses (score desc nulls last);
create index businesses_location_idx on businesses using gist (location);

create table business_events (
  id              text primary key,                -- identifiant BODACC (ex. A20260234531)
  siren           text not null references businesses(siren) on delete cascade,
  kind            text not null check (kind in ('creation','immatriculation','vente','modification')),
  published_on    date not null,
  effective_on    date,
  label           text not null,
  details         jsonb not null default '{}'::jsonb,
  url             text,
  raw_record_id   bigint references raw_records(id) on delete set null
);
create index business_events_siren_idx on business_events (siren, published_on desc);

create table business_leads (
  user_id     uuid not null references users(id) on delete cascade,
  siren       text not null references businesses(siren) on delete cascade,
  status      text not null default 'new' check (status in ('new','to_contact','contacted','quote_sent','won','lost','ignored')),
  note        text check (char_length(note) <= 5000),
  quote_eur   numeric check (quote_eur >= 0),
  updated_at  timestamptz not null default now(),
  primary key (user_id, siren)
);

grant select on businesses, business_events to app_user;
grant select, insert, update, delete on business_leads to app_user;
alter table business_leads enable row level security;
create policy business_leads_owner on business_leads for all to app_user
  using (user_id = app.current_user_id()) with check (user_id = app.current_user_id());

-- Recherche de communes insensible aux accents
create extension if not exists unaccent;

create or replace function public.unaccent_name(text) returns text
language sql immutable parallel safe as $$
  select lower(public.unaccent('public.unaccent'::regdictionary, coalesce($1, '')))
$$;

create index if not exists communes_name_unaccent_trgm on communes using gin (public.unaccent_name(name) gin_trgm_ops);

-- Recherche plein texte « intelligente » sur les opportunités (titre, adresse, catégorie, tags)
alter table opportunities add column if not exists search_text text;
create index if not exists opp_search_trgm on opportunities using gin (search_text gin_trgm_ops);

grant execute on function public.unaccent_name(text) to app_user;

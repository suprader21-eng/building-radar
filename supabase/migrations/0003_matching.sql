-- Moteur de rapprochement : clés d'adresse, fusion de doublons, recalcul des attributs des biens.

alter table urban_planning_records add column if not exists address_key text;
alter table real_estate_transactions add column if not exists address_key text;
alter table energy_diagnostics add column if not exists address_key text;
alter table real_estate_listings add column if not exists address_key text;
alter table urban_planning_records add column if not exists match_method text;
alter table real_estate_transactions add column if not exists match_method text;
alter table energy_diagnostics add column if not exists match_method text;
alter table real_estate_listings add column if not exists match_method text;

create index if not exists upr_unlinked_idx on urban_planning_records (commune_code) where property_id is null;
create index if not exists ret_unlinked_idx on real_estate_transactions (commune_code) where property_id is null;
create index if not exists ed_unlinked_idx on energy_diagnostics (commune_code) where property_id is null;
create index if not exists rel_unlinked_idx on real_estate_listings (commune_code) where property_id is null;

-- Fusionne le bien `drop_id` dans `keep_id` sans perdre les données CRM des utilisateurs.
create or replace function app.merge_properties(keep_id uuid, drop_id uuid) returns void
language plpgsql as $$
declare
  o record;
  target uuid;
begin
  if keep_id = drop_id then return; end if;
  update urban_planning_records set property_id = keep_id where property_id = drop_id;
  update real_estate_transactions set property_id = keep_id where property_id = drop_id;
  update energy_diagnostics set property_id = keep_id where property_id = drop_id;
  update real_estate_listings set property_id = keep_id where property_id = drop_id;

  for o in select * from opportunities where property_id = drop_id loop
    select id into target from opportunities where property_id = keep_id and user_id = o.user_id and trade_code = o.trade_code;
    if target is null then
      update opportunities set property_id = keep_id where id = o.id;
    else
      update crm_notes set opportunity_id = target where opportunity_id = o.id;
      update crm_tasks set opportunity_id = target where opportunity_id = o.id;
      update crm_contacts set opportunity_id = target where opportunity_id = o.id;
      update crm_documents set opportunity_id = target where opportunity_id = o.id;
      update notifications set opportunity_id = target where opportunity_id = o.id;
      update audit_logs set opportunity_id = target where opportunity_id = o.id;
      update opportunities t set
        tags = (select array(select distinct unnest(t.tags || o.tags))),
        -- on garde le statut CRM le plus avancé
        status = case when t.status = 'new' then o.status else t.status end,
        quote_amount = coalesce(t.quote_amount, o.quote_amount),
        outcome = coalesce(t.outcome, o.outcome)
      where t.id = target;
      delete from opportunities where id = o.id;
    end if;
  end loop;

  update properties k set
    parcel_refs = (select array(select distinct unnest(k.parcel_refs || d.parcel_refs))),
    ban_ids = (select array(select distinct unnest(k.ban_ids || d.ban_ids))),
    address_keys = (select array(select distinct unnest(k.address_keys || d.address_keys))),
    location = coalesce(k.location, d.location),
    construction_year = coalesce(k.construction_year, d.construction_year),
    construction_year_source = coalesce(k.construction_year_source, d.construction_year_source)
  from properties d where k.id = keep_id and d.id = drop_id;
  delete from properties where id = drop_id;
end $$;

-- Recalcule adresse, localisation, type, surface et année de construction à partir des événements liés.
create or replace function app.refresh_properties(ids uuid[]) returns void
language sql as $$
  update properties p set
    location = coalesce(best.location, p.location),
    location_source = coalesce(best.location_source, p.location_source),
    address = coalesce(best.address, p.address),
    postal_code = coalesce(best.postal_code, p.postal_code),
    city = coalesce(c.name, p.city),
    property_type = coalesce(ptype.t, p.property_type, 'inconnu'),
    surface = coalesce(surf.s, p.surface),
    construction_year = case when dpe_year.y is not null then dpe_year.y else p.construction_year end,
    construction_year_source = case when dpe_year.y is not null then 'dpe' else p.construction_year_source end
  from properties p0
  left join communes c on c.code = p0.commune_code
  left join lateral (
    select location, location_source, address, postal_code from (
      select u.location, 'ban' as location_source, u.geocode_label as address, u.postal_code, 1 as prio, u.decision_date as d
        from urban_planning_records u where u.property_id = p0.id and u.location is not null and u.ban_id is not null and u.geocode_score >= 0.8
      union all
      select e.location, 'dpe', e.address, e.postal_code, 2, e.diagnostic_date
        from energy_diagnostics e where e.property_id = p0.id and e.location is not null
      union all
      select t.location, 'dvf', t.address, t.postal_code, 3, t.transaction_date
        from real_estate_transactions t where t.property_id = p0.id and t.location is not null
      union all
      select u.location, 'geocodage', coalesce(u.geocode_label, u.address), u.postal_code, 4, u.decision_date
        from urban_planning_records u where u.property_id = p0.id and u.location is not null
      union all
      select l.location, 'annonce', l.address, l.postal_code, 5, l.listing_date
        from real_estate_listings l where l.property_id = p0.id and l.location is not null
    ) cands order by prio, d desc nulls last limit 1
  ) best on true
  left join lateral (
    select t from (
      select t.property_type as t, 1 as prio, t.transaction_date as d from real_estate_transactions t
       where t.property_id = p0.id and t.property_type not in ('dependance')
      union all
      select case e.building_type when 'maison' then 'maison' when 'appartement' then 'appartement' when 'immeuble' then 'immeuble' end, 2, e.diagnostic_date
        from energy_diagnostics e where e.property_id = p0.id and e.building_type is not null
      union all
      select case
               when u.dataset like 'locaux%' then 'local'
               when u.housing_type in ('collectif','résidence') and coalesce(u.housing_units_created, 0) > 1 then 'immeuble'
               when u.housing_type like 'individuel%' then 'maison'
             end, 3, u.decision_date
        from urban_planning_records u where u.property_id = p0.id
      union all
      select l.property_type, 4, l.listing_date from real_estate_listings l where l.property_id = p0.id
    ) x where t is not null order by prio, d desc nulls last limit 1
  ) ptype on true
  left join lateral (
    select s from (
      select t.built_surface as s, 1 as prio, t.transaction_date as d from real_estate_transactions t
       where t.property_id = p0.id and t.built_surface > 0
      union all
      select e.living_area, 2, e.diagnostic_date from energy_diagnostics e where e.property_id = p0.id and e.living_area > 0
      union all
      select coalesce(u.surface_before, 0) + coalesce(u.surface_created, 0), 3, u.decision_date
        from urban_planning_records u where u.property_id = p0.id and coalesce(u.surface_before, 0) + coalesce(u.surface_created, 0) > 0
    ) x order by prio, d desc nulls last limit 1
  ) surf on true
  left join lateral (
    select min(e.construction_year) as y from energy_diagnostics e where e.property_id = p0.id and e.construction_year is not null
  ) dpe_year on true
  where p.id = p0.id and p0.id = any(ids)
$$;

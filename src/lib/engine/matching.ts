/**
 * Moteur de rapprochement : rattache chaque événement (permis, vente, DPE, annonce) à un bien unique.
 *
 * Ordre de confiance des clés :
 *   1. parcelle cadastrale (identifiant 14 caractères)   → méthode « parcel »
 *   2. identifiant BAN de l'adresse                      → « ban »
 *   3. clé d'adresse normalisée insee|numéro|voie        → « address »
 *   4. proximité géographique ≤ 8 m (points précis)      → « proximity »
 * Lorsqu'un événement relie deux biens existants distincts (ex. parcelle → A, adresse → B),
 * les biens sont fusionnés (dédoublonnage), sans perte des données CRM.
 */
import { randomUUID } from "node:crypto";
import { sql } from "@/lib/server/db";
import { distanceMeters } from "@/lib/geo/address";

export type MatchMethod = "parcel" | "ban" | "address" | "proximity" | "new";

export interface MatchKeys {
  parcels: string[];
  banIds: string[];
  addressKeys: string[];
  point: [number, number] | null;
  /** Le point est-il assez précis pour un rapprochement par proximité ? */
  precisePoint: boolean;
}

interface IndexedProperty {
  id: string;
  parcels: Set<string>;
  banIds: Set<string>;
  addressKeys: Set<string>;
  point: [number, number] | null;
  isNew: boolean;
  dirty: boolean;
}

const PROXIMITY_M = 8;
const CELL = 0.0002; // ~20 m

export class PropertyIndex {
  private props = new Map<string, IndexedProperty>();
  private byParcel = new Map<string, string>();
  private byBan = new Map<string, string>();
  private byAddress = new Map<string, string>();
  private grid = new Map<string, Set<string>>();
  private alias = new Map<string, string>();
  readonly merges: { keep: string; drop: string }[] = [];

  constructor(private readonly communeCode: string) {}

  load(p: { id: string; parcel_refs: string[]; ban_ids: string[]; address_keys: string[]; lon: number | null; lat: number | null }) {
    const ip: IndexedProperty = {
      id: p.id, parcels: new Set(p.parcel_refs), banIds: new Set(p.ban_ids), addressKeys: new Set(p.address_keys),
      point: p.lon !== null && p.lat !== null ? [p.lon, p.lat] : null, isNew: false, dirty: false,
    };
    this.props.set(ip.id, ip);
    this.indexKeys(ip, { parcels: p.parcel_refs, banIds: p.ban_ids, addressKeys: p.address_keys, point: ip.point, precisePoint: true });
  }

  private resolve(id: string): string {
    let cur = id;
    while (this.alias.has(cur)) cur = this.alias.get(cur)!;
    return cur;
  }

  private cellKey(pt: [number, number]) {
    return `${Math.floor(pt[0] / CELL)}:${Math.floor(pt[1] / CELL)}`;
  }

  private indexKeys(ip: IndexedProperty, keys: MatchKeys) {
    for (const k of keys.parcels) if (!this.byParcel.has(k)) this.byParcel.set(k, ip.id);
    for (const k of keys.banIds) if (!this.byBan.has(k)) this.byBan.set(k, ip.id);
    for (const k of keys.addressKeys) if (!this.byAddress.has(k)) this.byAddress.set(k, ip.id);
    if (keys.point && keys.precisePoint) {
      const c = this.cellKey(keys.point);
      if (!this.grid.has(c)) this.grid.set(c, new Set());
      this.grid.get(c)!.add(ip.id);
    }
  }

  private nearby(pt: [number, number]): string | null {
    const [cx, cy] = [Math.floor(pt[0] / CELL), Math.floor(pt[1] / CELL)];
    let best: { id: string; d: number } | null = null;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        for (const raw of this.grid.get(`${cx + dx}:${cy + dy}`) ?? []) {
          const id = this.resolve(raw);
          const p = this.props.get(id);
          if (!p?.point) continue;
          const d = distanceMeters(pt, p.point);
          if (d <= PROXIMITY_M && (!best || d < best.d)) best = { id, d };
        }
      }
    return best?.id ?? null;
  }

  /** Trouve (ou crée) le bien correspondant aux clés et l'enrichit de ces clés. */
  match(keys: MatchKeys): { propertyId: string; method: MatchMethod } {
    const candidates: { id: string; method: MatchMethod }[] = [];
    for (const k of keys.parcels) {
      const id = this.byParcel.get(k);
      if (id) candidates.push({ id: this.resolve(id), method: "parcel" });
    }
    for (const k of keys.banIds) {
      const id = this.byBan.get(k);
      if (id) candidates.push({ id: this.resolve(id), method: "ban" });
    }
    for (const k of keys.addressKeys) {
      const id = this.byAddress.get(k);
      if (id) candidates.push({ id: this.resolve(id), method: "address" });
    }
    if (!candidates.length && keys.point && keys.precisePoint) {
      const id = this.nearby(keys.point);
      if (id) candidates.push({ id, method: "proximity" });
    }

    let target: IndexedProperty;
    let method: MatchMethod;
    if (candidates.length) {
      // Cible : de préférence un bien déjà enregistré (préserve son identifiant et ses opportunités)
      const chosen = candidates.find((c) => !this.props.get(c.id)!.isNew) ?? candidates[0];
      target = this.props.get(chosen.id)!;
      method = chosen.method;
      // Dédoublonnage : l'événement relie plusieurs biens → fusion dans le premier (clé la plus fiable)
      const distinct = [...new Set(candidates.map((c) => c.id))].filter((id) => id !== target.id);
      for (const dropId of distinct) this.mergeInto(target, dropId);
    } else {
      target = {
        id: randomUUID(), parcels: new Set(), banIds: new Set(), addressKeys: new Set(),
        point: keys.point, isNew: true, dirty: true,
      };
      this.props.set(target.id, target);
      method = "new";
    }
    let changed = false;
    for (const k of keys.parcels) if (!target.parcels.has(k)) (target.parcels.add(k), (changed = true));
    for (const k of keys.banIds) if (!target.banIds.has(k)) (target.banIds.add(k), (changed = true));
    for (const k of keys.addressKeys) if (!target.addressKeys.has(k)) (target.addressKeys.add(k), (changed = true));
    if (!target.point && keys.point) (target.point = keys.point), (changed = true);
    if (changed) target.dirty = true;
    this.indexKeys(target, keys);
    return { propertyId: target.id, method };
  }

  private mergeInto(keep: IndexedProperty, dropId: string) {
    const drop = this.props.get(dropId);
    if (!drop) return;
    drop.parcels.forEach((k) => keep.parcels.add(k));
    drop.banIds.forEach((k) => keep.banIds.add(k));
    drop.addressKeys.forEach((k) => keep.addressKeys.add(k));
    keep.point = keep.point ?? drop.point;
    keep.dirty = true;
    this.alias.set(dropId, keep.id);
    this.props.delete(dropId);
    // Un bien créé pendant ce passage n'est pas encore en base : un simple alias suffit.
    if (!drop.isNew) this.merges.push({ keep: keep.id, drop: dropId });
  }

  finalId(id: string) {
    return this.resolve(id);
  }

  pending() {
    const created: IndexedProperty[] = [];
    const updated: IndexedProperty[] = [];
    for (const p of this.props.values()) {
      if (p.isNew) created.push(p);
      else if (p.dirty) updated.push(p);
    }
    return { created, updated, commune: this.communeCode };
  }
}

type Link = { table: string; id: string; propertyId: string; method: MatchMethod };

/** Rattache tous les événements non liés d'une commune. Retourne les biens touchés. */
export async function linkCommune(communeCode: string): Promise<{ touched: string[]; created: number; merged: number; linked: number }> {
  const index = new PropertyIndex(communeCode);
  const existing = await sql<{ id: string; parcel_refs: string[]; ban_ids: string[]; address_keys: string[]; lon: number | null; lat: number | null }[]>`
    select id, parcel_refs, ban_ids, address_keys, st_x(location) lon, st_y(location) lat from properties where commune_code = ${communeCode}`;
  existing.forEach((p) => index.load(p));

  const links: Link[] = [];
  const pt = (lon: number | null, lat: number | null): [number, number] | null => (lon !== null && lat !== null ? [lon, lat] : null);

  const txs = await sql<{ id: string; parcel_ref: string | null; address_key: string | null; lon: number | null; lat: number | null }[]>`
    select id, parcel_ref, address_key, st_x(location) lon, st_y(location) lat from real_estate_transactions
     where commune_code = ${communeCode} and property_id is null order by transaction_date`;
  for (const t of txs) {
    // le centroïde de parcelle DVF n'est pas un point d'adresse : pas de proximité
    const r = index.match({ parcels: t.parcel_ref ? [t.parcel_ref] : [], banIds: [], addressKeys: t.address_key ? [t.address_key] : [], point: pt(t.lon, t.lat), precisePoint: false });
    links.push({ table: "real_estate_transactions", id: t.id, ...r });
  }

  const permits = await sql<{ id: string; parcel_refs: string[]; ban_id: string | null; address_key: string | null; lon: number | null; lat: number | null; geocode_score: number | null }[]>`
    select id, parcel_refs, ban_id, address_key, st_x(location) lon, st_y(location) lat, geocode_score from urban_planning_records
     where commune_code = ${communeCode} and property_id is null order by decision_date`;
  for (const u of permits) {
    // Gros projets multi-parcelles : seule la 1re parcelle sert de clé pour éviter de fusionner un quartier entier
    const parcels = u.parcel_refs.slice(0, 3);
    const r = index.match({ parcels, banIds: u.ban_id ? [u.ban_id] : [], addressKeys: u.address_key ? [u.address_key] : [], point: pt(u.lon, u.lat), precisePoint: (u.geocode_score ?? 0) >= 0.85 && !!u.ban_id });
    links.push({ table: "urban_planning_records", id: u.id, ...r });
  }

  const dpes = await sql<{ id: string; ban_id: string | null; address_key: string | null; lon: number | null; lat: number | null }[]>`
    select id, ban_id, address_key, st_x(location) lon, st_y(location) lat from energy_diagnostics
     where commune_code = ${communeCode} and property_id is null order by diagnostic_date`;
  for (const d of dpes) {
    const r = index.match({ parcels: [], banIds: d.ban_id ? [d.ban_id] : [], addressKeys: d.address_key ? [d.address_key] : [], point: pt(d.lon, d.lat), precisePoint: !!d.ban_id });
    links.push({ table: "energy_diagnostics", id: d.id, ...r });
  }

  const listings = await sql<{ id: string; address_key: string | null; lon: number | null; lat: number | null }[]>`
    select id, address_key, st_x(location) lon, st_y(location) lat from real_estate_listings
     where commune_code = ${communeCode} and property_id is null`;
  for (const l of listings) {
    const r = index.match({ parcels: [], banIds: [], addressKeys: l.address_key ? [l.address_key] : [], point: pt(l.lon, l.lat), precisePoint: false });
    links.push({ table: "real_estate_listings", id: l.id, ...r });
  }

  const { created, updated } = index.pending();
  const touched = new Set<string>();
  await sql.begin(async (tx) => {
    for (let i = 0; i < created.length; i += 2000) {
      const rows = created.slice(i, i + 2000).map((p) => ({
        id: p.id, commune_code: communeCode, parcel_refs: [...p.parcels], ban_ids: [...p.banIds], address_keys: [...p.addressKeys],
        lon: p.point?.[0] ?? null, lat: p.point?.[1] ?? null,
      }));
      await tx`
        insert into properties (id, commune_code, parcel_refs, ban_ids, address_keys, location)
        select id, commune_code, parcel_refs, ban_ids, address_keys,
               case when lon is not null then st_setsrid(st_makepoint(lon, lat), 4326) end
          from jsonb_to_recordset(${tx.json(rows as never)}) as t(id uuid, commune_code text, parcel_refs text[], ban_ids text[], address_keys text[], lon float8, lat float8)`;
      rows.forEach((r) => touched.add(r.id));
    }
    for (const m of index.merges) {
      await tx`select app.merge_properties(${m.keep}::uuid, ${m.drop}::uuid)`;
    }
    for (let i = 0; i < updated.length; i += 2000) {
      const rows = updated.slice(i, i + 2000).map((p) => ({ id: p.id, parcel_refs: [...p.parcels], ban_ids: [...p.banIds], address_keys: [...p.addressKeys] }));
      await tx`
        update properties p set parcel_refs = t.parcel_refs, ban_ids = t.ban_ids, address_keys = t.address_keys
          from jsonb_to_recordset(${tx.json(rows as never)}) as t(id uuid, parcel_refs text[], ban_ids text[], address_keys text[])
         where p.id = t.id`;
      rows.forEach((r) => touched.add(r.id));
    }
    const byTable = new Map<string, { id: string; property_id: string; method: string }[]>();
    for (const l of links) {
      const pid = index.finalId(l.propertyId);
      touched.add(pid);
      byTable.set(l.table, [...(byTable.get(l.table) ?? []), { id: l.id, property_id: pid, method: l.method }]);
    }
    for (const [table, rows] of byTable) {
      for (let i = 0; i < rows.length; i += 2000) {
        await tx`
          update ${tx(table)} r set property_id = t.property_id, match_method = t.method
            from jsonb_to_recordset(${tx.json(rows.slice(i, i + 2000) as never)}) as t(id uuid, property_id uuid, method text)
           where r.id = t.id`;
      }
    }
    for (const m of index.merges) touched.delete(m.drop);
    const ids = [...touched];
    for (let i = 0; i < ids.length; i += 2000) await tx`select app.refresh_properties(${ids.slice(i, i + 2000)}::uuid[])`;
  });
  return { touched: [...touched], created: created.length, merged: index.merges.length, linked: links.length };
}

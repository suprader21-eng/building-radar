/**
 * Annonces immobilières — uniquement via des sources autorisées :
 *  1. Fournisseur partenaire sous contrat (API) : adaptateur générique activé par
 *     LISTINGS_PARTNER_API_URL + LISTINGS_PARTNER_API_KEY. Le format de réponse doit être
 *     adapté au contrat réellement signé (voir mapPartnerListing).
 *  2. Import d'un fichier CSV dont l'utilisateur atteste détenir les droits.
 * Aucun scraping de portail n'est effectué.
 */
import Papa from "papaparse";
import { sql } from "@/lib/server/db";
import { env, features } from "@/lib/env";
import { fetchJson, fetchWithRetry } from "@/lib/http";
import { addressKey } from "@/lib/geo/address";
import { analyzeText } from "@/lib/engine/keywords";
import { GEOCODER } from "./geocoder";
import { upsertRawRecords, markSourceSync } from "./store";
import { chunk, emptyStats, type Connector, type ConnectorStats, type SyncContext } from "./types";

export interface ListingInput {
  externalId: string;
  listingDate: string | null;
  price: number | null;
  propertyType: string | null;
  surface: number | null;
  rooms: number | null;
  constructionYear: number | null;
  description: string | null;
  sourceUrl: string | null;
  availability: "available" | "under_offer" | "sold" | "withdrawn" | "unknown";
  address: string | null;
  streetNumber: string | null;
  streetName: string | null;
  postalCode: string | null;
  communeCode: string | null;
  lon: number | null;
  lat: number | null;
}

const toNum = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const toStr = (v: unknown) => (v === null || v === undefined || String(v).trim() === "" ? null : String(v).trim());

const TYPE_MAP: Record<string, string> = { maison: "maison", villa: "maison", appartement: "appartement", studio: "appartement", immeuble: "immeuble", terrain: "terrain", local: "local", bureau: "local", commerce: "local" };
const STATUS_MAP: Record<string, ListingInput["availability"]> = { available: "available", disponible: "available", en_vente: "available", sous_offre: "under_offer", under_offer: "under_offer", vendu: "sold", sold: "sold", retire: "withdrawn", withdrawn: "withdrawn" };

export const LISTING_CSV_COLUMNS = [
  "external_id", "listing_date", "price", "property_type", "surface", "rooms", "construction_year", "description", "url", "status",
  "street_number", "street_name", "postal_code", "commune_code", "latitude", "longitude",
];

/** Normalise une ligne CSV d'import (colonnes documentées dans LISTING_CSV_COLUMNS). */
export function normalizeListingRow(row: Record<string, string>): ListingInput | null {
  const id = toStr(row.external_id);
  if (!id) return null;
  const type = toStr(row.property_type)?.toLowerCase() ?? null;
  const status = toStr(row.status)?.toLowerCase().replace(/\s/g, "_") ?? "";
  const num = toStr(row.street_number);
  const street = toStr(row.street_name);
  const postal = toStr(row.postal_code);
  return {
    externalId: id,
    listingDate: toStr(row.listing_date),
    price: toNum(row.price),
    propertyType: type ? TYPE_MAP[type] ?? type : null,
    surface: toNum(row.surface),
    rooms: toNum(row.rooms),
    constructionYear: toNum(row.construction_year),
    description: toStr(row.description)?.slice(0, 20_000) ?? null,
    sourceUrl: toStr(row.url),
    availability: STATUS_MAP[status] ?? "unknown",
    address: [num, street, postal].filter(Boolean).join(" ") || null,
    streetNumber: num,
    streetName: street,
    postalCode: postal,
    communeCode: toStr(row.commune_code),
    lat: toNum(row.latitude),
    lon: toNum(row.longitude),
  };
}

async function geocodeListings(items: ListingInput[]) {
  const todo = items.filter((i) => (i.lon === null || !i.communeCode) && i.address);
  for (const batch of chunk(todo, 1000)) {
    const csv = Papa.unparse(batch.map((b) => ({ rid: b.externalId, q: b.address })));
    const form = new FormData();
    form.append("data", new Blob([csv], { type: "text/csv" }), "l.csv");
    form.append("columns", "q");
    const res = await fetchWithRetry(`${GEOCODER}/search/csv`, { method: "POST", body: form, timeoutMs: 120_000 });
    const parsed = Papa.parse<Record<string, string>>(await res.text(), { header: true, skipEmptyLines: true });
    for (const r of parsed.data) {
      const item = batch.find((b) => b.externalId === r.rid);
      if (!item || Number(r.result_score) < 0.6) continue;
      item.lon ??= Number(r.longitude);
      item.lat ??= Number(r.latitude);
      item.communeCode ??= r.result_citycode || null;
    }
  }
}

export async function storeListings(sourceId: string, items: ListingInput[], importedBy: string | null) {
  await geocodeListings(items);
  const valid = items.filter((i) => i.communeCode);
  const raw = await upsertRawRecords(sourceId, valid.map((i) => ({ externalId: i.externalId, data: i })));
  const payload = valid.filter((i) => raw.changed.has(i.externalId)).map((i) => ({
    external_id: i.externalId, raw_record_id: raw.ids.get(i.externalId) ?? null, listing_date: i.listingDate, listing_price: i.price,
    property_type: i.propertyType, surface: i.surface, rooms: i.rooms, construction_year: i.constructionYear, description: i.description,
    detected_keywords: analyzeText(i.description).map((k) => k.tag), source_url: i.sourceUrl, availability_status: i.availability,
    address: i.address, postal_code: i.postalCode, commune_code: i.communeCode, lon: i.lon, lat: i.lat,
    address_key: i.communeCode ? addressKey(i.communeCode, i.streetNumber, i.streetName) : null,
  }));
  for (const batch of chunk(payload, 1000)) {
    await sql`
      insert into real_estate_listings (source_id, external_id, raw_record_id, listing_date, listing_price, property_type, surface, rooms,
        construction_year, description, detected_keywords, source_url, availability_status, address, postal_code, commune_code, location,
        address_key, imported_by)
      select ${sourceId}, external_id, raw_record_id, listing_date, listing_price, property_type, surface, rooms, construction_year,
        description, detected_keywords, source_url, availability_status, address, postal_code, commune_code,
        case when lon is not null then st_setsrid(st_makepoint(lon, lat), 4326) end, address_key, ${importedBy}::uuid
      from jsonb_to_recordset(${sql.json(batch as never)}) as t(external_id text, raw_record_id bigint, listing_date date,
        listing_price numeric, property_type text, surface numeric, rooms int, construction_year int, description text,
        detected_keywords text[], source_url text, availability_status text, address text, postal_code text, commune_code text,
        lon float8, lat float8, address_key text)
      on conflict (source_id, external_id) do update set listing_date = excluded.listing_date, listing_price = excluded.listing_price,
        property_type = excluded.property_type, surface = excluded.surface, rooms = excluded.rooms, description = excluded.description,
        detected_keywords = excluded.detected_keywords, source_url = excluded.source_url,
        availability_status = excluded.availability_status, location = excluded.location, address_key = excluded.address_key`;
  }
  return { received: items.length, stored: valid.length, skippedNoLocation: items.length - valid.length, inserted: raw.inserted, updated: raw.updated };
}

/** Traite un import CSV (appelé par le worker). */
export async function processListingImport(importId: string) {
  const [imp] = await sql<{ id: string; user_id: string; content: string; provider: string }[]>`
    update listing_imports set status = 'processing' where id = ${importId} returning id, user_id, content, provider`;
  if (!imp) return;
  try {
    const parsed = Papa.parse<Record<string, string>>(imp.content, { header: true, skipEmptyLines: true, transformHeader: (h) => h.trim().toLowerCase() });
    const items = parsed.data.map(normalizeListingRow).filter((x): x is ListingInput => !!x).map((i) => ({ ...i, externalId: `${imp.provider}:${i.externalId}` }));
    const stats = await storeListings("listings_import", items, imp.user_id);
    await sql`update listing_imports set status = 'done', stats = ${sql.json(stats as never)}, content = '' where id = ${importId}`;
    await markSourceSync("listings_import", { ok: true });
    return stats;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sql`update listing_imports set status = 'failed', error = ${msg} where id = ${importId}`;
    throw e;
  }
}

/** Adaptateur de l'API partenaire : à ajuster au format du contrat signé. */
export function mapPartnerListing(item: Record<string, unknown>): ListingInput | null {
  return normalizeListingRow(Object.fromEntries(Object.entries(item).map(([k, v]) => [k, v === null || v === undefined ? "" : String(v)])));
}

export const listingsPartnerConnector: Connector = {
  id: "listings_partner",
  label: "Annonces (partenaire)",
  async run(ctx: SyncContext): Promise<ConnectorStats> {
    const stats = emptyStats();
    if (!features.listingsPartner()) {
      ctx.log("info", "Annonces partenaire : non connecté (abonnement et clé API requis) — étape ignorée");
      return stats;
    }
    try {
      const all: ListingInput[] = [];
      for (const c of ctx.communes) {
        const data = await fetchJson<Record<string, unknown>[]>(`${env().LISTINGS_PARTNER_API_URL}?insee=${c.code}`, {
          headers: { Authorization: `Bearer ${env().LISTINGS_PARTNER_API_KEY}` },
        });
        all.push(...data.map(mapPartnerListing).filter((x): x is ListingInput => !!x));
      }
      stats.fetched = all.length;
      const res = await storeListings("listings_partner", all, null);
      stats.inserted = res.inserted;
      stats.updated = res.updated;
      await markSourceSync("listings_partner", { ok: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      stats.errors.push(msg);
      await markSourceSync("listings_partner", { ok: false, error: msg });
    }
    return stats;
  },
};

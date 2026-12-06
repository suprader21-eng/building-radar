/**
 * Connecteur DVF géolocalisées (Etalab) — fichiers CSV par commune et par année.
 * https://files.data.gouv.fr/geo-dvf/latest/csv/{année}/communes/{dep}/{insee}.csv
 */
import Papa from "papaparse";
import { sql } from "@/lib/server/db";
import { fetchWithRetry } from "@/lib/http";
import { addressKey, formatAddress } from "@/lib/geo/address";
import { upsertRawRecords, markSourceSync } from "./store";
import { chunk, emptyStats, monthsAgo, type Connector, type ConnectorStats, type SyncContext } from "./types";

export const DVF_BASE = "https://files.data.gouv.fr/geo-dvf/latest/csv";
/** Départements non couverts par DVF (régime du Livre foncier) et Mayotte. */
export const DVF_EXCLUDED_DEPS = new Set(["57", "67", "68", "976"]);
const KEPT_NATURES = new Set(["Vente", "Vente en l'état futur d'achèvement", "Adjudication", "Vente terrain à bâtir"]);

export interface DvfRow {
  id_mutation: string;
  date_mutation: string;
  nature_mutation: string;
  valeur_fonciere: string;
  adresse_numero: string;
  adresse_suffixe: string;
  adresse_nom_voie: string;
  code_postal: string;
  code_commune: string;
  nom_commune: string;
  id_parcelle: string;
  lot1_surface_carrez: string;
  nombre_lots: string;
  code_type_local: string;
  type_local: string;
  surface_reelle_bati: string;
  nombre_pieces_principales: string;
  nature_culture: string;
  surface_terrain: string;
  longitude: string;
  latitude: string;
}

export interface TransactionInput {
  externalId: string;
  mutationId: string;
  transactionDate: string;
  nature: string;
  price: number | null;
  propertyType: string;
  localTypes: string[];
  builtSurface: number | null;
  landSurface: number | null;
  rooms: number | null;
  lotsCount: number | null;
  parcelRef: string;
  parcelsInMutation: number;
  address: string | null;
  streetNumber: string | null;
  streetSuffix: string | null;
  streetName: string | null;
  postalCode: string | null;
  communeCode: string;
  lon: number | null;
  lat: number | null;
  /** Lignes DVF d'origine (conservées dans raw_records pour la traçabilité). */
  sourceRows: DvfRow[];
}

const n = (v: string | undefined) => {
  if (v === undefined || v === null || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

/**
 * Agrège les lignes DVF (une ligne par local / nature de culture) en une transaction
 * par couple (mutation, parcelle). Fonction pure (testée unitairement).
 */
export function aggregateDvfRows(rows: DvfRow[]): TransactionInput[] {
  const byMutation = new Map<string, DvfRow[]>();
  for (const r of rows) {
    if (!r.id_mutation || !r.id_parcelle) continue;
    if (!KEPT_NATURES.has(r.nature_mutation)) continue;
    const list = byMutation.get(r.id_mutation) ?? [];
    list.push(r);
    byMutation.set(r.id_mutation, list);
  }
  const out: TransactionInput[] = [];
  for (const [mutationId, mrows] of byMutation) {
    const parcels = [...new Set(mrows.map((r) => r.id_parcelle))];
    for (const parcel of parcels) {
      const prow = mrows.filter((r) => r.id_parcelle === parcel);
      const locals = prow.filter((r) => r.type_local);
      const localTypes = [...new Set(locals.map((r) => r.type_local))];
      const count = (t: string) => locals.filter((r) => r.type_local === t).length;
      let propertyType = "terrain";
      if (count("Maison") > 0) propertyType = "maison";
      else if (count("Appartement") > 1) propertyType = "immeuble";
      else if (count("Appartement") === 1) propertyType = "appartement";
      else if (locals.some((r) => r.type_local.startsWith("Local"))) propertyType = "local";
      else if (count("Dépendance") > 0) propertyType = "dependance";
      if (count("Maison") > 0 && count("Appartement") > 0) propertyType = "mixte";

      const main = locals.filter((r) => r.type_local !== "Dépendance");
      const builtSurface = main.reduce((acc, r) => acc + (n(r.surface_reelle_bati) ?? 0), 0) || null;
      const rooms = main.reduce((acc, r) => acc + (n(r.nombre_pieces_principales) ?? 0), 0) || null;
      // La surface de terrain est répétée sur chaque ligne de local : on la compte une fois par nature de culture
      const cultures = new Map<string, number>();
      for (const r of prow) {
        const s = n(r.surface_terrain);
        if (s !== null) cultures.set(r.nature_culture || "_", Math.max(cultures.get(r.nature_culture || "_") ?? 0, s));
      }
      const landSurface = [...cultures.values()].reduce((a, b) => a + b, 0) || null;
      const first = prow.find((r) => r.adresse_nom_voie) ?? prow[0];
      const withCoords = prow.find((r) => r.longitude && r.latitude);
      out.push({
        externalId: `${mutationId}|${parcel}`,
        mutationId,
        transactionDate: first.date_mutation,
        nature: first.nature_mutation,
        price: n(first.valeur_fonciere),
        propertyType,
        localTypes,
        builtSurface,
        landSurface,
        rooms,
        lotsCount: n(first.nombre_lots),
        parcelRef: parcel,
        parcelsInMutation: parcels.length,
        address: formatAddress({ num: [first.adresse_numero, first.adresse_suffixe].filter(Boolean).join("") || null, street: first.adresse_nom_voie, postal: first.code_postal, city: first.nom_commune }),
        streetNumber: first.adresse_numero || null,
        streetSuffix: first.adresse_suffixe || null,
        streetName: first.adresse_nom_voie || null,
        postalCode: first.code_postal || null,
        communeCode: first.code_commune,
        lon: withCoords ? n(withCoords.longitude) : null,
        lat: withCoords ? n(withCoords.latitude) : null,
        sourceRows: prow,
      });
    }
  }
  return out;
}

export function dvfYearsFor(now: Date, lookbackMonths: number): number[] {
  const from = new Date(monthsAgo(now, lookbackMonths)).getFullYear();
  const years: number[] = [];
  for (let y = from; y <= now.getFullYear(); y++) years.push(y);
  return years;
}

async function fetchCommuneYear(dep: string, insee: string, year: number): Promise<DvfRow[] | null> {
  const res = await fetchWithRetry(`${DVF_BASE}/${year}/communes/${dep}/${insee}.csv`, { allowStatus: [404], timeoutMs: 120_000 });
  if (res.status === 404) return null; // année pas encore publiée ou commune sans mutation
  const text = await res.text();
  const parsed = Papa.parse<DvfRow>(text, { header: true, skipEmptyLines: true });
  return parsed.data;
}

export async function storeTransactions(items: TransactionInput[], rawIds: Map<string, number>, changed: Set<string>) {
  const toWrite = items.filter((t) => changed.has(t.externalId));
  for (const batch of chunk(toWrite, 1000)) {
    const payload = batch.map((t) => ({
      source_id: "dvf", external_id: t.externalId, raw_record_id: rawIds.get(t.externalId) ?? null, mutation_id: t.mutationId,
      transaction_date: t.transactionDate, nature: t.nature, transaction_price: t.price, property_type: t.propertyType,
      local_types: t.localTypes, built_surface: t.builtSurface, land_surface: t.landSurface, rooms: t.rooms, lots_count: t.lotsCount,
      parcel_ref: t.parcelRef, address: t.address, address_key: addressKey(t.communeCode, t.streetNumber, t.streetName, t.streetSuffix), postal_code: t.postalCode, commune_code: t.communeCode, lon: t.lon, lat: t.lat,
    }));
    await sql`
      insert into real_estate_transactions (source_id, external_id, raw_record_id, mutation_id, transaction_date, nature,
        transaction_price, property_type, local_types, built_surface, land_surface, rooms, lots_count, parcel_ref, address,
        postal_code, commune_code, location, address_key)
      select source_id, external_id, raw_record_id, mutation_id, transaction_date, nature, transaction_price, property_type,
        local_types, built_surface, land_surface, rooms, lots_count, parcel_ref, address, postal_code, commune_code,
        case when lon is not null and lat is not null then st_setsrid(st_makepoint(lon, lat), 4326) end, address_key
      from jsonb_to_recordset(${sql.json(payload as never)}) as t(source_id text, external_id text, raw_record_id bigint,
        mutation_id text, transaction_date date, nature text, transaction_price numeric, property_type text, local_types text[],
        built_surface numeric, land_surface numeric, rooms int, lots_count int, parcel_ref text, address text, postal_code text,
        commune_code text, lon float8, lat float8, address_key text)
      on conflict (source_id, external_id) do update set
        raw_record_id = excluded.raw_record_id, transaction_date = excluded.transaction_date, nature = excluded.nature,
        transaction_price = excluded.transaction_price, property_type = excluded.property_type, local_types = excluded.local_types,
        built_surface = excluded.built_surface, land_surface = excluded.land_surface, rooms = excluded.rooms,
        lots_count = excluded.lots_count, address = excluded.address, postal_code = excluded.postal_code, location = excluded.location,
        address_key = excluded.address_key`;
  }
}

export const dvfConnector: Connector = {
  id: "dvf",
  label: "DVF (transactions immobilières)",
  async run(ctx: SyncContext): Promise<ConnectorStats> {
    const stats = emptyStats();
    const since = monthsAgo(ctx.now, ctx.transactionsLookbackMonths);
    const years = dvfYearsFor(ctx.now, ctx.transactionsLookbackMonths);
    const publishedYears = new Set<number>();
    let failures = 0;
    for (const c of ctx.communes) {
      if (DVF_EXCLUDED_DEPS.has(c.depCode)) {
        ctx.log("warn", `DVF : ${c.name} (${c.depCode}) non couverte par DVF (Alsace-Moselle / Mayotte)`);
        continue;
      }
      try {
        const items: TransactionInput[] = [];
        for (const y of years) {
          const rows = await fetchCommuneYear(c.depCode, c.code, y);
          if (!rows) continue;
          publishedYears.add(y);
          items.push(...aggregateDvfRows(rows).filter((t) => t.transactionDate >= since));
        }
        stats.fetched += items.length;
        const rawRes = await upsertRawRecords("dvf", items.map((t) => ({ externalId: t.externalId, data: t.sourceRows })));
        stats.inserted += rawRes.inserted;
        stats.updated += rawRes.updated;
        stats.unchanged += rawRes.unchanged;
        await storeTransactions(items, rawRes.ids, rawRes.changed);
        ctx.log("info", `DVF ${c.name} : ${items.length} transactions depuis ${since}`);
      } catch (e) {
        failures++;
        const msg = `DVF ${c.name} : ${e instanceof Error ? e.message : String(e)}`;
        stats.errors.push(msg);
        ctx.log("error", msg);
      }
    }
    const ok = failures === 0 || failures < ctx.communes.length;
    await markSourceSync("dvf", {
      ok,
      error: stats.errors.join(" | ") || undefined,
      configuration: { yearsAvailable: [...publishedYears].sort(), latestYear: Math.max(0, ...publishedYears) || null },
    });
    return stats;
  },
};

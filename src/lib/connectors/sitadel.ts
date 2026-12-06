/**
 * Connecteur Sitadel — Liste des autorisations d'urbanisme (SDES), via l'API DiDo.
 * Doc API : https://data.statistiques.developpement-durable.gouv.fr/dido/api/v1/apidoc.html
 */
import { sql } from "@/lib/server/db";
import { fetchJson, HttpError } from "@/lib/http";
import { addressKey, formatAddress, parcelId } from "@/lib/geo/address";
import { upsertRawRecords, markSourceSync } from "./store";
import { chunk, emptyStats, monthsAgo, type Connector, type ConnectorStats, type SyncContext } from "./types";

export const DIDO_BASE = "https://data.statistiques.developpement-durable.gouv.fr/dido/api/v1";

export const SITADEL_FILES = [
  { rid: "8b35affb-55fc-4c1f-915b-7750f974446a", dataset: "logements", numField: "NUM_DAU", stateField: "ETAT_DAU", typeField: "TYPE_DAU" },
  { rid: "f8f0700f-806c-40a7-83b1-f21cf507e7c4", dataset: "locaux", numField: "NUM_DAU", stateField: "ETAT_DAU", typeField: "TYPE_DAU" },
  { rid: "1a9a2f0c-56fe-4e69-84a7-fbbda2121f02", dataset: "demolir", numField: "NUM_PD", stateField: "ETAT_PD", typeField: null },
  { rid: "96883f50-538b-41f9-a059-c6eb97e6a23a", dataset: "amenager", numField: "NUM_PA", stateField: "ETAT_PA", typeField: null },
] as const;

export type SitadelRow = Record<string, string | number | boolean | null>;

/** Codes d'état Sitadel → statut normalisé. */
export const SITADEL_STATUS: Record<number, string> = { 2: "authorized", 4: "cancelled", 5: "started", 6: "completed" };

const HOUSING_TYPES: Record<number, string> = { 1: "individuel pur", 2: "individuel groupé", 3: "collectif", 4: "résidence" };
const LOCAUX_DEST: Record<string, string> = {
  HEB: "hébergement hôtelier", BUR: "bureaux", COM: "commerce", IND: "industrie", AGR: "agricole",
  ENT: "entrepôt", PUB: "service public / intérêt collectif",
};

export interface UrbanPlanningInput {
  externalId: string;
  dataset: string;
  authorizationType: "PC" | "DP" | "PA" | "PD" | "AUTRE";
  status: string;
  submissionDate: string | null;
  decisionDate: string | null;
  worksStartDate: string | null;
  completionDate: string | null;
  sourceUpdatedMonth: string | null;
  description: string;
  projectNature: string | null;
  isNewConstruction: boolean | null;
  isExtension: boolean | null;
  isElevation: boolean | null;
  addsLevels: boolean | null;
  housingUnitsCreated: number | null;
  housingUnitsDemolished: number | null;
  housingType: string | null;
  surfaceCreated: number | null;
  surfaceBefore: number | null;
  surfaceDemolished: number | null;
  landArea: number | null;
  levelsMax: number | null;
  hasPool: boolean | null;
  hasGarage: boolean | null;
  hasVeranda: boolean | null;
  isSocialHousing: boolean | null;
  photovoltaic: boolean | null;
  applicantName: string | null;
  applicantSiren: string | null;
  applicantApe: string | null;
  architect: boolean | null;
  communeCode: string;
  address: string | null;
  postalCode: string | null;
  streetNumber: string | null;
  streetName: string | null;
  parcelRefs: string[];
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const bool = (v: unknown): boolean | null => (v === null || v === undefined ? null : v === true || v === 1 || v === "1" || v === "true");
const str = (v: unknown): string | null => (v === null || v === undefined || String(v).trim() === "" ? null : String(v).trim());
const sum = (...vals: unknown[]) => {
  const ns = vals.map(num).filter((n): n is number => n !== null);
  return ns.length ? Math.round(ns.reduce((a, b) => a + b, 0) * 100) / 100 : null;
};

/** Transforme une ligne Sitadel en enregistrement normalisé. Fonction pure (testée unitairement). */
export function normalizeSitadelRow(row: SitadelRow, file: (typeof SITADEL_FILES)[number]): UrbanPlanningInput | null {
  const numero = str(row[file.numField]);
  const commune = str(row.COMM);
  if (!numero || !commune) return null;
  const rawType = file.typeField ? str(row[file.typeField]) : file.dataset === "demolir" ? "PD" : "PA";
  const authorizationType = (["PC", "DP", "PA", "PD"].includes(rawType ?? "") ? rawType : "AUTRE") as UrbanPlanningInput["authorizationType"];
  const state = num(row[file.stateField]);
  const status = state !== null ? SITADEL_STATUS[state] ?? "unknown" : "unknown";

  const parcels: string[] = [];
  for (let i = 1; i <= 25; i++) {
    const p = parcelId(commune, str(row[`SEC_CADASTRE${i}`]), str(row[`NUM_CADASTRE${i}`]));
    if (p && !parcels.includes(p)) parcels.push(p);
  }

  const declared = num(row.NATURE_PROJET_DECLAREE);
  const isExtension = bool(row.I_EXTENSION);
  const isElevation = bool(row.I_SURELEVATION);
  const addsLevels = bool(row.I_NIVSUPP);
  const surfaceBefore = sum(row.SURF_HAB_AVANT, row.SURF_LOC_AVANT, row.SURF_COM_AVANT, row.SURF_BUR_AVANT, row.SURF_IND_AVANT, row.SURF_ENT_AVANT, row.SURF_HEB_AVANT, row.SURF_PUB_AVANT, row.SURF_AGR_AVANT);
  const surfaceCreated = sum(
    row.SURF_HAB_CREEE, row.SURF_HAB_ISSUE_TRANSFO, row.SURF_LOC_CREEE, row.SURF_LOC_ISSUE_TRANSFO,
    row.SURF_COM_CREEE, row.SURF_BUR_CREEE, row.SURF_IND_CREEE, row.SURF_ENT_CREEE, row.SURF_HEB_CREEE, row.SURF_PUB_CREEE, row.SURF_AGR_CREEE,
  );
  const surfaceDemolished = sum(row.SURF_HAB_DEMOLIE, row.SURF_LOC_DEMOLIE, row.SURF_COM_DEMOLIE, row.SURF_BUR_DEMOLIE, row.SURF_IND_DEMOLIE, row.SURF_ENT_DEMOLIE);
  const housingUnits = num(row.NB_LGT_TOT_CREES);
  const transformed = num(row.SURF_HAB_ISSUE_TRANSFO) ?? 0;
  const isNewConstruction =
    file.dataset === "demolir" || file.dataset === "amenager"
      ? false
      : declared === 1
        ? true
        : declared === 2
          ? false
          : (surfaceBefore ?? 0) === 0 && (surfaceCreated ?? 0) > 0 && !isExtension;
  const housingTypeCode = num(row.TYPE_PRINCIP_LOGTS_CREES);
  const housingType = housingTypeCode !== null ? HOUSING_TYPES[housingTypeCode] ?? null : null;

  let localDestination: string | null = null;
  if (file.dataset === "locaux") {
    let best = 0;
    for (const k of Object.keys(LOCAUX_DEST)) {
      const v = (num(row[`SURF_${k}_CREEE`]) ?? 0) + (num(row[`SURF_${k}_ISSUE_TRANSFO`]) ?? 0);
      if (v > best) {
        best = v;
        localDestination = LOCAUX_DEST[k];
      }
    }
  }

  const isModification = /^\d{8}M/.test(numero) || /^\d{7}M/.test(numero);
  let projectNature: string;
  if (file.dataset === "demolir") projectNature = "demolition";
  else if (file.dataset === "amenager") projectNature = "amenagement";
  else if (isNewConstruction) projectNature = "construction";
  else if (isElevation) projectNature = "surelevation";
  else if (isExtension || addsLevels) projectNature = "extension";
  else if (transformed > 0 || num(row.TYPE_TRANSFO_PRINCIPAL) !== null) projectNature = "transformation";
  else projectNature = "travaux_existant";

  const hasPool = bool(row.I_PISCINE);
  const hasGarage = bool(row.I_GARAGE);
  const hasVeranda = bool(row.I_VERANDA);

  // Libellé lisible généré à partir des seuls champs structurés (Sitadel ne publie pas de description libre)
  const parts: string[] = [];
  const natureLabel: Record<string, string> = {
    construction: "Construction neuve", surelevation: "Surélévation", extension: "Extension", transformation: "Transformation / changement de destination",
    travaux_existant: "Travaux sur construction existante", demolition: "Démolition", amenagement: "Aménagement (lotissement / terrain)",
  };
  parts.push(natureLabel[projectNature]);
  if (file.dataset === "logements" && housingUnits) parts.push(`${housingUnits} logement${housingUnits > 1 ? "s" : ""}${housingType ? ` (${housingType})` : ""}`);
  if (localDestination) parts.push(`locaux : ${localDestination}`);
  if (surfaceCreated) parts.push(`${surfaceCreated} m² créés`);
  if (surfaceBefore) parts.push(`${surfaceBefore} m² existants`);
  if (surfaceDemolished) parts.push(`${surfaceDemolished} m² démolis`);
  const annexes = [hasPool && "piscine", hasGarage && "garage", hasVeranda && "véranda", bool(row.I_ABRI_JARDIN) && "abri de jardin"].filter(Boolean);
  if (annexes.length) parts.push(`annexes : ${annexes.join(", ")}`);
  if (bool(row.RES_SOCIALE)) parts.push("logement social");
  if (isModification) parts.push("dossier modificatif");

  const streetNumber = str(row.ADR_NUM_TER);
  const streetName = str(row.ADR_LIBVOIE_TER);
  const postal = str(row.ADR_CODPOST_TER);
  const address = formatAddress({ num: streetNumber, street: streetName, lieuDit: str(row.ADR_LIEUDIT_TER), postal, city: str(row.ADR_LOCALITE_TER) });

  return {
    externalId: `${authorizationType}:${numero}`,
    dataset: file.dataset,
    authorizationType,
    status,
    submissionDate: str(row.DR_DEPOT),
    decisionDate: str(row.DATE_REELLE_AUTORISATION),
    worksStartDate: str(row.DATE_REELLE_DOC),
    completionDate: str(row.DATE_REELLE_DAACT),
    sourceUpdatedMonth: str(row.DPC_DERN),
    description: parts.join(" — "),
    projectNature,
    isNewConstruction,
    isExtension,
    isElevation,
    addsLevels,
    housingUnitsCreated: housingUnits,
    housingUnitsDemolished: num(row.NB_LGT_DEMOLIS),
    housingType: housingType ?? (localDestination ? `local ${localDestination}` : null),
    surfaceCreated,
    surfaceBefore,
    surfaceDemolished,
    landArea: num(row.SUPERFICIE_TERRAIN),
    levelsMax: num(row.NB_NIV_MAX),
    hasPool,
    hasGarage,
    hasVeranda,
    isSocialHousing: bool(row.RES_SOCIALE),
    photovoltaic: num(row.AGRIVOLTAIQUE) === 1 ? true : null,
    applicantName: str(row.DENOM_DEM),
    applicantSiren: str(row.SIREN_DEM),
    applicantApe: str(row.APE_DEM),
    architect: bool(row.REC_ARCHI),
    communeCode: commune,
    address,
    postalCode: postal,
    streetNumber,
    streetName: streetName ?? str(row.ADR_LIEUDIT_TER),
    parcelRefs: parcels,
  };
}

/**
 * Fusionne deux enregistrements d'un même dossier présent dans plusieurs fichiers
 * (ex. projet mixte logements + locaux).
 */
export function mergeUrbanPlanning(a: UrbanPlanningInput, b: UrbanPlanningInput): UrbanPlanningInput {
  const pick = <T,>(x: T | null, y: T | null) => (x !== null && x !== undefined ? x : y);
  return {
    ...a,
    dataset: a.dataset === b.dataset ? a.dataset : `${a.dataset}+${b.dataset}`,
    description: a.description === b.description ? a.description : `${a.description} | ${b.description}`,
    surfaceCreated: (a.surfaceCreated ?? 0) + (b.surfaceCreated ?? 0) || null,
    surfaceBefore: pick(a.surfaceBefore, b.surfaceBefore),
    housingUnitsCreated: pick(a.housingUnitsCreated, b.housingUnitsCreated),
    housingType: pick(a.housingType, b.housingType),
    hasPool: a.hasPool || b.hasPool,
    hasGarage: a.hasGarage || b.hasGarage,
    hasVeranda: a.hasVeranda || b.hasVeranda,
    isExtension: a.isExtension || b.isExtension,
    parcelRefs: [...new Set([...a.parcelRefs, ...b.parcelRefs])],
  };
}

async function latestMillesime(rid: string): Promise<string> {
  const meta = await fetchJson<{ millesime: string }>(`${DIDO_BASE}/datafiles/${rid}`, { timeoutMs: 30_000 });
  return meta.millesime;
}

export async function fetchSitadel(ctx: SyncContext): Promise<{ records: Map<string, UrbanPlanningInput>; raw: Map<string, SitadelRow[]>; millesimes: Record<string, string> }> {
  const since = monthsAgo(ctx.now, ctx.permitsLookbackMonths);
  const records = new Map<string, UrbanPlanningInput>();
  const raw = new Map<string, SitadelRow[]>();
  const millesimes: Record<string, string> = {};
  for (const file of SITADEL_FILES) {
    const m = await latestMillesime(file.rid);
    millesimes[file.dataset] = m;
    for (const group of chunk(ctx.communes.map((c) => c.code), 20)) {
      const url =
        `${DIDO_BASE}/datafiles/${file.rid}/json?millesime=${encodeURIComponent(m)}` +
        `&COMM=in:${group.join(",")}&DATE_REELLE_AUTORISATION=gte:${since}`;
      // DiDo répond 400 « Le fichier est vide. » quand le filtre ne renvoie aucune ligne : ce n'est pas une erreur
      const rows = await fetchJson<SitadelRow[]>(url, { timeoutMs: 120_000 }).catch((e) => {
        if (e instanceof HttpError && e.status === 400 && e.message.includes("vide")) return [] as SitadelRow[];
        throw e;
      });
      ctx.log("info", `Sitadel ${file.dataset} : ${rows.length} dossiers`, { communes: group.length, millesime: m });
      for (const row of rows) {
        const rec = normalizeSitadelRow(row, file);
        if (!rec) continue;
        const prev = records.get(rec.externalId);
        records.set(rec.externalId, prev ? mergeUrbanPlanning(prev, rec) : rec);
        raw.set(rec.externalId, [...(raw.get(rec.externalId) ?? []), { ...row, _dataset: file.dataset, _millesime: m }]);
      }
    }
  }
  return { records, raw, millesimes };
}

export async function storeUrbanPlanning(sourceId: string, records: UrbanPlanningInput[], rawIds: Map<string, number>, changed: Set<string>) {
  let statusChanges = 0;
  const toWrite = records.filter((r) => changed.has(r.externalId));
  for (const batch of chunk(toWrite, 500)) {
    const previous = await sql<{ id: string; external_id: string; status: string }[]>`
      select id, external_id, status from urban_planning_records
       where source_id = ${sourceId} and external_id = any(${batch.map((b) => b.externalId)})`;
    const prevMap = new Map(previous.map((p) => [p.external_id, p]));
    const payload = batch.map((r) => ({
      source_id: sourceId, external_id: r.externalId, raw_record_id: rawIds.get(r.externalId) ?? null, dataset: r.dataset,
      authorization_type: r.authorizationType, status: r.status, submission_date: r.submissionDate, decision_date: r.decisionDate,
      works_start_date: r.worksStartDate, completion_date: r.completionDate, source_updated_month: r.sourceUpdatedMonth,
      description: r.description, project_nature: r.projectNature, is_new_construction: r.isNewConstruction, is_extension: r.isExtension,
      is_elevation: r.isElevation, adds_levels: r.addsLevels, housing_units_created: r.housingUnitsCreated,
      housing_units_demolished: r.housingUnitsDemolished, housing_type: r.housingType, surface_created: r.surfaceCreated,
      surface_before: r.surfaceBefore, surface_demolished: r.surfaceDemolished, land_area: r.landArea, levels_max: r.levelsMax,
      has_pool: r.hasPool, has_garage: r.hasGarage, has_veranda: r.hasVeranda, is_social_housing: r.isSocialHousing,
      photovoltaic: r.photovoltaic, applicant_name: r.applicantName, applicant_siren: r.applicantSiren, applicant_ape: r.applicantApe,
      architect: r.architect, commune_code: r.communeCode, address: r.address, postal_code: r.postalCode, parcel_refs: r.parcelRefs,
      authority: `Mairie (commune ${r.communeCode})`,
      address_key: addressKey(r.communeCode, r.streetNumber, r.streetName),
    }));
    const rows = await sql<{ id: string; external_id: string; status: string }[]>`
      insert into urban_planning_records (
        source_id, external_id, raw_record_id, dataset, authorization_type, status, submission_date, decision_date,
        works_start_date, completion_date, source_updated_month, description, project_nature, is_new_construction,
        is_extension, is_elevation, adds_levels, housing_units_created, housing_units_demolished, housing_type,
        surface_created, surface_before, surface_demolished, land_area, levels_max, has_pool, has_garage, has_veranda,
        is_social_housing, photovoltaic, applicant_name, applicant_siren, applicant_ape, architect, commune_code,
        address, postal_code, parcel_refs, authority, address_key)
      select source_id, external_id, raw_record_id, dataset, authorization_type, status, submission_date, decision_date,
        works_start_date, completion_date, source_updated_month, description, project_nature, is_new_construction,
        is_extension, is_elevation, adds_levels, housing_units_created, housing_units_demolished, housing_type,
        surface_created, surface_before, surface_demolished, land_area, levels_max, has_pool, has_garage, has_veranda,
        is_social_housing, photovoltaic, applicant_name, applicant_siren, applicant_ape, architect, commune_code,
        address, postal_code, parcel_refs, authority, address_key
      from jsonb_to_recordset(${sql.json(payload as never)}) as t(
        source_id text, external_id text, raw_record_id bigint, dataset text, authorization_type text, status text,
        submission_date date, decision_date date, works_start_date date, completion_date date, source_updated_month text,
        description text, project_nature text, is_new_construction boolean, is_extension boolean, is_elevation boolean,
        adds_levels boolean, housing_units_created int, housing_units_demolished int, housing_type text, surface_created numeric,
        surface_before numeric, surface_demolished numeric, land_area numeric, levels_max int, has_pool boolean, has_garage boolean,
        has_veranda boolean, is_social_housing boolean, photovoltaic boolean, applicant_name text, applicant_siren text,
        applicant_ape text, architect boolean, commune_code text, address text, postal_code text, parcel_refs text[], authority text, address_key text)
      on conflict (source_id, external_id) do update set
        raw_record_id = excluded.raw_record_id, dataset = excluded.dataset, status = excluded.status,
        submission_date = excluded.submission_date, decision_date = excluded.decision_date,
        works_start_date = excluded.works_start_date, completion_date = excluded.completion_date,
        source_updated_month = excluded.source_updated_month, description = excluded.description,
        project_nature = excluded.project_nature, is_new_construction = excluded.is_new_construction,
        is_extension = excluded.is_extension, is_elevation = excluded.is_elevation, adds_levels = excluded.adds_levels,
        housing_units_created = excluded.housing_units_created, housing_units_demolished = excluded.housing_units_demolished,
        housing_type = excluded.housing_type, surface_created = excluded.surface_created, surface_before = excluded.surface_before,
        surface_demolished = excluded.surface_demolished, land_area = excluded.land_area, levels_max = excluded.levels_max,
        has_pool = excluded.has_pool, has_garage = excluded.has_garage, has_veranda = excluded.has_veranda,
        is_social_housing = excluded.is_social_housing, photovoltaic = excluded.photovoltaic,
        applicant_name = excluded.applicant_name, applicant_siren = excluded.applicant_siren, applicant_ape = excluded.applicant_ape,
        architect = excluded.architect,
        -- adresse modifiée : on invalide le géocodage
        location = case when urban_planning_records.address is distinct from excluded.address then null else urban_planning_records.location end,
        geocoded_at = case when urban_planning_records.address is distinct from excluded.address then null else urban_planning_records.geocoded_at end,
        address = excluded.address, postal_code = excluded.postal_code, parcel_refs = excluded.parcel_refs,
        address_key = excluded.address_key,
        -- clés modifiées : le rapprochement sera refait
        property_id = case when urban_planning_records.parcel_refs is distinct from excluded.parcel_refs or urban_planning_records.address_key is distinct from excluded.address_key then null else urban_planning_records.property_id end
      returning id, external_id, status`;
    const history = rows
      .map((r) => ({ r, prev: prevMap.get(r.external_id) }))
      .filter(({ r, prev }) => !prev || prev.status !== r.status)
      .map(({ r, prev }) => ({ record_id: r.id, old_status: prev?.status ?? null, new_status: r.status }));
    statusChanges += history.filter((h) => h.old_status !== null).length;
    if (history.length) {
      await sql`insert into urban_planning_status_history (record_id, old_status, new_status)
                select record_id, old_status, new_status from jsonb_to_recordset(${sql.json(history as never)})
                as t(record_id uuid, old_status text, new_status text)`;
    }
  }
  return { statusChanges };
}

export const sitadelConnector: Connector = {
  id: "sitadel",
  label: "Sitadel (autorisations d'urbanisme)",
  async run(ctx: SyncContext): Promise<ConnectorStats> {
    const stats = emptyStats();
    try {
      const { records, raw, millesimes } = await fetchSitadel(ctx);
      stats.fetched = records.size;
      const rawRes = await upsertRawRecords("sitadel", [...raw.entries()].map(([externalId, data]) => ({ externalId, data })));
      stats.inserted = rawRes.inserted;
      stats.updated = rawRes.updated;
      stats.unchanged = rawRes.unchanged;
      const { statusChanges } = await storeUrbanPlanning("sitadel", [...records.values()], rawRes.ids, rawRes.changed);
      stats.statusChanges = statusChanges;
      await markSourceSync("sitadel", { ok: true, configuration: { millesimes } });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      stats.errors.push(msg);
      ctx.log("error", `Sitadel : ${msg}`);
      await markSourceSync("sitadel", { ok: false, error: msg });
    }
    return stats;
  },
};

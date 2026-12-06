import { describe, expect, it } from "vitest";
import row from "./sitadel-row.json";
import { addressKey, normalizeHouseNumber, normalizeStreet, parcelId, distanceMeters } from "@/lib/geo/address";
import { analyzeText } from "@/lib/engine/keywords";
import { analyzeBundle, priorityFromScore } from "@/lib/engine/scoring";
import { effectiveTrade, tradeByCode } from "@/lib/engine/trades";
import { PropertyIndex } from "@/lib/engine/matching";
import { normalizeSitadelRow, SITADEL_FILES } from "@/lib/connectors/sitadel";
import { aggregateDvfRows, type DvfRow } from "@/lib/connectors/dvf";
import { normalizeListingRow } from "@/lib/connectors/listings";
import type { PermitEvent, PropertyBundle } from "@/lib/engine/types";

describe("adresses et parcelles", () => {
  it("normalise les voies (abréviations, accents, casse)", () => {
    expect(normalizeStreet("Av. de l'Église")).toBe(normalizeStreet("AVENUE DE L EGLISE"));
    expect(normalizeStreet("Chem du Fossé")).toBe(normalizeStreet("chemin du fosse"));
  });
  it("normalise les numéros avec suffixe", () => {
    expect(normalizeHouseNumber("0012", "B")).toBe(normalizeHouseNumber(12, "bis"));
  });
  it("construit une clé d'adresse stable", () => {
    expect(addressKey("34014", "5", "Rue des Lilas")).toBe(addressKey("34014", 5, "R DES LILAS"));
    expect(addressKey("34014", null, null)).toBeNull();
  });
  it("construit l'identifiant de parcelle à 14 caractères", () => {
    expect(parcelId("34014", "E", "1300")).toBe("340140000E1300");
    expect(parcelId("34014", "AB", 12)).toBe("34014000AB0012");
    expect(parcelId("34014", null, 12)).toBeNull();
  });
  it("calcule une distance en mètres", () => {
    const d = distanceMeters([3.87, 43.6], [3.87, 43.601]);
    expect(d).toBeGreaterThan(100);
    expect(d).toBeLessThan(120);
  });
});

describe("normalisation Sitadel (ligne réelle de l'API DiDo)", () => {
  const rec = normalizeSitadelRow(row as never, SITADEL_FILES[0])!;
  it("extrait le dossier, le statut et la parcelle", () => {
    expect(rec.externalId).toBe("PC:03401423M0018");
    expect(rec.authorizationType).toBe("PC");
    expect(rec.status).toBe("authorized");
    expect(rec.parcelRefs).toContain("340140000E1300");
    expect(rec.housingUnitsCreated).toBe(1);
    expect(rec.decisionDate).toBe("2024-02-08");
  });
  it("ne publie jamais de nom pour un particulier", () => {
    expect(rec.applicantName).toBeNull();
  });
  it("rejette une ligne sans numéro", () => {
    expect(normalizeSitadelRow({ COMM: "34014" }, SITADEL_FILES[0])).toBeNull();
  });
});

describe("agrégation DVF", () => {
  const base: DvfRow = {
    id_mutation: "2025-1", date_mutation: "2025-03-01", nature_mutation: "Vente", valeur_fonciere: "300000", adresse_numero: "5", adresse_suffixe: "",
    adresse_nom_voie: "RUE DES LILAS", code_postal: "34830", code_commune: "34120", nom_commune: "Jacou", id_parcelle: "34120000AB0012", lot1_surface_carrez: "",
    nombre_lots: "0", code_type_local: "1", type_local: "Maison", surface_reelle_bati: "110", nombre_pieces_principales: "4", nature_culture: "S", surface_terrain: "500",
    longitude: "3.91", latitude: "43.66",
  };
  it("regroupe les lignes d'une même mutation et parcelle", () => {
    const out = aggregateDvfRows([base, { ...base, code_type_local: "3", type_local: "Dépendance", surface_reelle_bati: "", nombre_pieces_principales: "0" }]);
    expect(out).toHaveLength(1);
    expect(out[0].propertyType).toBe("maison");
    expect(out[0].price).toBe(300000);
  });
});

describe("mots-clés d'annonce", () => {
  it("détecte les travaux et cite l'extrait réel", () => {
    const text = "Maison de 1965 à rénover entièrement, électricité à refaire, beau terrain.";
    const m = analyzeText(text);
    expect(m.map((x) => x.tag)).toContain("renovation_complete");
    for (const x of m) expect(text).toContain(x.excerpt.replace(/^…|…$/g, ""));
  });
  it("respecte la négation (« aucuns travaux à prévoir »)", () => {
    expect(analyzeText("Maison impeccable, aucun travaux à prévoir.").map((x) => x.tag)).not.toContain("works_needed");
  });
});

describe("rapprochement des événements", () => {
  it("rattache par parcelle puis par adresse, et crée un bien sinon", () => {
    const idx = new PropertyIndex("34120");
    idx.load({ id: "p1", parcel_refs: ["34120000AB0012"], ban_ids: [], address_keys: [], lon: 3.91, lat: 43.66 });
    expect(idx.match({ parcels: ["34120000AB0012"], banIds: [], addressKeys: [], point: null, precisePoint: false })).toMatchObject({ propertyId: "p1", method: "parcel" });
    const a = idx.match({ parcels: [], banIds: [], addressKeys: ["34120|5|lilas"], point: null, precisePoint: false });
    expect(a.method).toBe("new");
    expect(idx.match({ parcels: [], banIds: [], addressKeys: ["34120|5|lilas"], point: null, precisePoint: false })).toMatchObject({ propertyId: a.propertyId, method: "address" });
  });
  it("rapproche par proximité (< 8 m) uniquement les points précis", () => {
    const idx = new PropertyIndex("34120");
    idx.load({ id: "p1", parcel_refs: [], ban_ids: [], address_keys: [], lon: 3.91, lat: 43.66 });
    expect(idx.match({ parcels: [], banIds: [], addressKeys: [], point: [3.91002, 43.66002], precisePoint: true }).propertyId).toBe("p1");
    expect(idx.match({ parcels: [], banIds: [], addressKeys: [], point: [3.9101, 43.6601], precisePoint: true }).method).toBe("new");
  });
});

function permit(p: Partial<PermitEvent>): PermitEvent {
  return {
    id: "u1", sourceId: "sitadel", externalId: "PC:1", dataset: "logements", authorizationType: "PC", status: "authorized", submissionDate: "2026-06-01",
    decisionDate: "2026-10-01", worksStartDate: null, completionDate: null, description: "Construction neuve", projectNature: null, isNewConstruction: true,
    isExtension: false, isElevation: false, addsLevels: false, housingUnitsCreated: 1, housingType: null, surfaceCreated: 120, surfaceBefore: null, landArea: 500,
    hasPool: false, hasGarage: false, hasVeranda: false, isSocialHousing: false, applicantName: null, applicantSiren: null, matchMethod: "parcel", geocodeScore: 0.9, statusChanges: [], ...p,
  };
}
const bundle = (permits: PermitEvent[]): PropertyBundle => ({
  property: { id: "p", communeCode: "34120", city: "Jacou", address: "5 rue des Lilas", postalCode: "34830", propertyType: "maison", surface: 120, constructionYear: null, constructionYearSource: null, parcelRefs: [], hasLocation: true, locationSource: "ban" },
  permits, transactions: [], diagnostics: [], listings: [],
});

describe("scoring électricité", () => {
  const trade = tradeByCode("electricite");
  const now = new Date("2026-12-05");
  it("bandes de priorité", () => {
    expect(priorityFromScore(80)).toBe("very_high");
    expect(priorityFromScore(79)).toBe("high");
    expect(priorityFromScore(40)).toBe("medium");
    expect(priorityFromScore(39)).toBe("low");
  });
  it("une construction neuve récente (< 90 j) est prioritaire, avec facteurs, faits et estimation", () => {
    const a = analyzeBundle(bundle([permit({})]), trade, now);
    expect(a.score).toBeGreaterThanOrEqual(60);
    expect(a.score).toBeLessThanOrEqual(100);
    expect(a.category).toBe("construction_neuve");
    expect(a.factors.reduce((s, f) => s + f.points, 0)).toBeGreaterThanOrEqual(a.score);
    expect(a.verifiedFacts.length).toBeGreaterThan(0);
    expect(a.unknowns.length).toBeGreaterThan(0);
    expect(a.estimate).not.toBeNull();
  });
  it("ne présente jamais l'installation existante comme défectueuse", () => {
    const a = analyzeBundle(bundle([permit({})]), trade, now);
    const text = JSON.stringify(a).toLowerCase();
    expect(text).not.toMatch(/installation (électrique )?(défectueuse|dangereuse|non conforme)/);
  });
  it("une autorisation annulée fait chuter le score", () => {
    const ok = analyzeBundle(bundle([permit({})]), trade, now);
    const ko = analyzeBundle(bundle([permit({ status: "cancelled" })]), trade, now);
    expect(ko.score).toBeLessThan(ok.score - 30);
    expect(ko.isCancelled).toBe(true);
  });
  it("les pondérations personnalisées sont appliquées", () => {
    const base = analyzeBundle(bundle([permit({})]), trade, now);
    const custom = analyzeBundle(bundle([permit({})]), effectiveTrade(trade, { weights: { new_construction: 0, permit_pc_authorized: 0 } }), now);
    expect(custom.score).toBeLessThan(base.score);
  });
});

describe("import d'annonces CSV", () => {
  it("normalise une ligne documentée", () => {
    const l = normalizeListingRow({ external_id: "A1", price: "250 000", property_type: "Villa", surface: "95,5", status: "Sous offre", street_number: "3", street_name: "rue X", postal_code: "34830" })!;
    expect(l).toMatchObject({ price: 250000, propertyType: "maison", surface: 95.5, availability: "under_offer", address: "3 rue X 34830" });
    expect(normalizeListingRow({ price: "1" })).toBeNull();
  });
});

/**
 * Normalisation d'adresses et de références cadastrales pour le rapprochement
 * d'événements concernant un même bien (permis ↔ ventes DVF ↔ DPE).
 */

const VOIE_TYPES: Record<string, string> = {
  R: "RUE", RUE: "RUE", AV: "AVENUE", AVE: "AVENUE", AVENUE: "AVENUE", BD: "BOULEVARD", BLD: "BOULEVARD",
  BOULEVARD: "BOULEVARD", CHE: "CHEMIN", CHEM: "CHEMIN", CHEMIN: "CHEMIN", IMP: "IMPASSE", IMPASSE: "IMPASSE",
  ALL: "ALLEE", ALLEE: "ALLEE", PL: "PLACE", PLACE: "PLACE", RTE: "ROUTE", ROUTE: "ROUTE", CRS: "COURS",
  COURS: "COURS", SQ: "SQUARE", SQUARE: "SQUARE", RES: "RESIDENCE", RESIDENCE: "RESIDENCE", LOT: "LOTISSEMENT",
  LOTISSEMENT: "LOTISSEMENT", HAM: "HAMEAU", HAMEAU: "HAMEAU", QUA: "QUARTIER", QUAR: "QUARTIER",
  QUARTIER: "QUARTIER", PROM: "PROMENADE", PROMENADE: "PROMENADE", ESP: "ESPLANADE", ESPLANADE: "ESPLANADE",
  FG: "FAUBOURG", FBG: "FAUBOURG", FAUBOURG: "FAUBOURG", PAS: "PASSAGE", PASSAGE: "PASSAGE", TRA: "TRAVERSE",
  TRAVERSE: "TRAVERSE", CAR: "CARREFOUR", RPT: "ROND POINT", MTE: "MONTEE", MONTEE: "MONTEE", QU: "QUAI",
  QUAI: "QUAI", VC: "VOIE COMMUNALE", CHEMINEMENT: "CHEMINEMENT", DOM: "DOMAINE", DOMAINE: "DOMAINE", CLOS: "CLOS",
  VLA: "VILLA", VILLA: "VILLA", CITE: "CITE", PARC: "PARC", MAS: "MAS", LD: "LIEU DIT",
};
const STOP_WORDS = new Set(["DE", "DU", "DES", "LA", "LE", "LES", "L", "D", "ET", "AU", "AUX"]);

export function stripAccents(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function normalizeStreet(street: string | null | undefined): string | null {
  if (!street) return null;
  const tokens = stripAccents(street)
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) return null;
  const out: string[] = [];
  tokens.forEach((t, i) => {
    if (i === 0 && VOIE_TYPES[t]) out.push(VOIE_TYPES[t]);
    else if (!STOP_WORDS.has(t)) out.push(t === "ST" ? "SAINT" : t === "STE" ? "SAINTE" : t);
  });
  return out.join(" ");
}

export function normalizeHouseNumber(num: string | number | null | undefined, suffix?: string | null): string | null {
  if (num === null || num === undefined || num === "") return null;
  const m = String(num).trim().match(/^0*(\d+)\s*([A-Za-z]*)/);
  if (!m) return null;
  const sfx = (suffix ?? m[2] ?? "").trim().toUpperCase();
  const map: Record<string, string> = { B: "BIS", T: "TER", Q: "QUATER" };
  return m[1] + (sfx ? map[sfx] ?? sfx : "");
}

/** Clé d'adresse : `insee|numéro|voie normalisée`. Null si le numéro manque (trop ambigu). */
export function addressKey(insee: string, num: string | number | null | undefined, street: string | null | undefined, suffix?: string | null) {
  const n = normalizeHouseNumber(num, suffix);
  const s = normalizeStreet(street);
  if (!n || !s || !insee) return null;
  return `${insee}|${n}|${s}`;
}

/**
 * Identifiant de parcelle cadastrale sur 14 caractères (format DVF / PCI) :
 * INSEE(5) + préfixe(3) + section(2) + numéro(4). Ex. 34120000AO0066
 */
export function parcelId(insee: string, section: string | null | undefined, numero: string | number | null | undefined, prefix = "000") {
  if (!insee || !section || numero === null || numero === undefined || numero === "") return null;
  const sec = String(section).trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const num = String(numero).trim().replace(/\D/g, "");
  if (!sec || sec.length > 2 || !num || num.length > 4) return null;
  return `${insee}${prefix}${sec.padStart(2, "0")}${num.padStart(4, "0")}`;
}

export function formatAddress(parts: { num?: string | null; street?: string | null; lieuDit?: string | null; postal?: string | null; city?: string | null }) {
  const line = [parts.num, parts.street ?? parts.lieuDit].filter(Boolean).join(" ").trim();
  const cityPart = [parts.postal, parts.city].filter(Boolean).join(" ");
  return [titleCase(line), titleCase(cityPart)].filter(Boolean).join(", ") || null;
}

export function titleCase(s: string | null | undefined) {
  if (!s) return "";
  return s
    .toLowerCase()
    .replace(/(^|[\s\-'’])([a-zà-ÿ])/g, (_m, p, c) => p + c.toUpperCase())
    .replace(/\b(De|Du|Des|La|Le|Les|D'|L'|Et|Au|Aux)\b/g, (w, _a, offset) => (offset === 0 ? w : w.toLowerCase()));
}

/** Distance haversine en mètres. */
export function distanceMeters(a: [number, number], b: [number, number]) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * BODACC (annonces commerciales, DILA) : créations, immatriculations, ventes de fonds et
 * modifications des entreprises. API Opendatasoft publique, sans clé.
 *
 * Minimisation des données : seuls l'identité de l'entreprise (SIREN, dénomination ou nom
 * commercial), sa forme juridique, son activité déclarée et son adresse sont conservés.
 * Les noms des dirigeants, associés et anciens propriétaires ne sont jamais enregistrés.
 */
import { fetchWithRetry, sleep } from "@/lib/http";

export const BODACC_API = "https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records";
export const BODACC_FAMILIES = ["creation", "immatriculation", "vente", "modification"] as const;
export type BodaccKind = (typeof BODACC_FAMILIES)[number];

export type BodaccRecord = Record<string, unknown> & {
  id: string;
  dateparution: string;
  familleavis: string;
  registre?: string[] | null;
  cp?: string | null;
  ville?: string | null;
  url_complete?: string | null;
};

/** Changement significatif pour un besoin de site : nom, enseigne, activité ou adresse. */
export type ModificationTopic = "rebrand" | "activity" | "move";

export interface ParsedNotice {
  id: string;
  siren: string;
  kind: BodaccKind;
  publishedOn: string;
  effectiveOn: string | null;
  label: string;
  topic: ModificationTopic | "creation" | "takeover" | null;
  isIndividual: boolean;
  /** Nom affiché : nom commercial, enseigne, dénomination ou nom de l'entrepreneur individuel. */
  name: string;
  legalName: string | null;
  commercialName: string | null;
  legalForm: string | null;
  capitalEur: number | null;
  activity: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  url: string | null;
  details: Record<string, unknown>;
}

type Obj = Record<string, unknown>;

function parseJsonField(v: unknown): Obj | null {
  if (!v) return null;
  if (typeof v === "object") return v as Obj;
  try {
    return JSON.parse(String(v)) as Obj;
  } catch {
    return null;
  }
}
/** Les listes BODACC contiennent un objet ou un tableau d'objets : on garde le premier. */
function first(v: unknown): Obj | null {
  if (!v) return null;
  if (Array.isArray(v)) return (v[0] as Obj) ?? null;
  return v as Obj;
}
const str = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, " ").trim();
  return s.length ? s : null;
};

function formatAddress(a: Obj | null): { address: string | null; postalCode: string | null; city: string | null } {
  if (!a) return { address: null, postalCode: null, city: null };
  const street = [a.numeroVoie, a.indiceRepetition, a.typeVoie, a.nomVoie].map(str).filter(Boolean).join(" ");
  const extra = str(a.complGeographique) ?? str(a.localite);
  const postalCode = str(a.codePostal);
  const city = str(a.ville);
  const line = [street || null, extra, [postalCode, city].filter(Boolean).join(" ") || null].filter(Boolean).join(", ");
  return { address: line || null, postalCode, city };
}

const sirenFrom = (r: BodaccRecord): string | null => {
  for (const v of r.registre ?? []) {
    const d = String(v).replace(/\D/g, "");
    if (d.length === 9) return d;
  }
  return null;
};

/** Classe une modification ; les autres (dirigeants, capital, dépôt…) ne sont pas des signaux. */
export function modificationTopic(descriptif: string | null): ModificationTopic | null {
  if (!descriptif) return null;
  const d = descriptif.toLowerCase();
  if (/d[ée]nomination|enseigne|nom commercial|sigle/.test(d)) return "rebrand";
  if (/activit[ée]|objet social/.test(d)) return "activity";
  if (/transfert|si[èe]ge|adresse|[ée]tablissement principal/.test(d)) return "move";
  return null;
}

const MOD_LABEL: Record<ModificationTopic, string> = {
  rebrand: "Changement de nom ou d'enseigne",
  activity: "Changement d'activité",
  move: "Transfert d'adresse ou de siège",
};

/** Normalise une annonce BODACC. Retourne null si l'annonce n'est pas un signal utile. */
export function parseNotice(r: BodaccRecord): ParsedNotice | null {
  const kind = r.familleavis as BodaccKind;
  if (!BODACC_FAMILIES.includes(kind)) return null;
  const siren = sirenFrom(r);
  if (!siren) return null;

  const person = first(parseJsonField(r.listepersonnes)?.personne);
  const estab = first(parseJsonField(r.listeetablissements)?.etablissement);
  const acte = parseJsonField(r.acte);
  const modif = parseJsonField(r.modificationsgenerales);
  if (!person) return null;

  const isIndividual = person.typePersonne === "pp";
  const commercialName = str(estab?.nomCommercial) ?? str(person.nomCommercial) ?? str(estab?.enseigne) ?? str(person.enseigne);
  const legalName = isIndividual ? [str(person.prenom)?.split(",")[0], str(person.nom)].filter(Boolean).join(" ") || null : str(person.denomination);
  const name = commercialName ?? legalName ?? str(r.commercant);
  if (!name) return null;

  const addr = formatAddress(
    (estab?.adresse as Obj) ?? (person.adresseEtablissementPrincipal as Obj) ?? (person.adresseSiegeSocial as Obj) ?? (person.adresse as Obj) ?? null,
  );
  const capital = Number((person.capital as Obj | undefined)?.montantCapital);
  const activity = str(estab?.activite) ?? str(person.activite);
  const descriptif = str(modif?.descriptif) ?? str(acte?.descriptif);

  let label: string;
  let topic: ParsedNotice["topic"];
  switch (kind) {
    case "creation":
      label = "Création d'entreprise";
      topic = "creation";
      break;
    case "immatriculation": {
      const cat = str((acte?.immatriculation as Obj | undefined)?.categorieImmatriculation) ?? "";
      if (/transfert/i.test(cat) || /transfert/i.test(descriptif ?? "")) {
        label = "Installation dans le secteur (transfert de siège)";
        topic = "move";
      } else {
        label = "Immatriculation d'une nouvelle société";
        topic = "creation";
      }
      break;
    }
    case "vente": {
      const cat = str((acte?.vente as Obj | undefined)?.categorieVente) ?? "";
      const origin = str(estab?.origineFonds) ?? "";
      const isTakeover = /achat|acquis|cession/i.test(cat + " " + origin);
      label = isTakeover ? "Rachat d'un fonds de commerce" : cat || "Vente ou cession de fonds";
      topic = "takeover";
      break;
    }
    case "modification": {
      const t = modificationTopic(descriptif);
      if (!t) return null;
      label = MOD_LABEL[t];
      topic = t;
      break;
    }
  }

  const effectiveOn = str(acte?.dateCommencementActivite) ?? str(modif?.dateCommencementActivite) ?? str(acte?.dateImmatriculation);
  return {
    id: r.id,
    siren,
    kind,
    publishedOn: r.dateparution,
    effectiveOn: effectiveOn && /^\d{4}-\d{2}-\d{2}$/.test(effectiveOn) ? effectiveOn : null,
    label,
    topic,
    isIndividual,
    name,
    legalName,
    commercialName,
    legalForm: str(person.formeJuridique) ?? (isIndividual ? "Entrepreneur individuel" : null),
    capitalEur: Number.isFinite(capital) ? capital : null,
    activity,
    address: addr.address,
    postalCode: addr.postalCode ?? str(r.cp),
    city: addr.city ?? str(r.ville),
    url: str(r.url_complete),
    // Détails factuels de l'annonce, sans données personnelles (dirigeants, anciens propriétaires)
    details: {
      descriptif,
      origineFonds: str(estab?.origineFonds),
      categorie:
        str((acte?.creation as Obj | undefined)?.categorieCreation) ??
        str((acte?.immatriculation as Obj | undefined)?.categorieImmatriculation) ??
        str((acte?.vente as Obj | undefined)?.categorieVente),
      dateImmatriculation: str(acte?.dateImmatriculation),
    },
  };
}

/**
 * Récupère les annonces d'une famille pour une liste de codes postaux depuis une date.
 * L'API renvoie parfois une réponse vide ou coupée : on réessaie avant d'abandonner.
 */
export async function fetchBodacc(postalCodes: string[], family: BodaccKind, since: string, maxRecords = 3000): Promise<BodaccRecord[]> {
  const out: BodaccRecord[] = [];
  const cps = postalCodes.map((c) => `"${c.replace(/\D/g, "")}"`).join(",");
  const where = `familleavis="${family}" and dateparution>="${since}" and cp in (${cps})`;
  for (let offset = 0; offset < maxRecords; offset += 100) {
    const url = `${BODACC_API}?${new URLSearchParams({ where, order_by: "dateparution desc", limit: "100", offset: String(offset) })}`;
    const page = await fetchJsonResilient<{ total_count: number; results: BodaccRecord[] }>(url);
    out.push(...page.results);
    if (page.results.length < 100 || offset + 100 >= page.total_count) break;
  }
  return out;
}

/** fetchJson avec nouvelles tentatives sur corps vide / JSON invalide (constaté sur ces API). */
export async function fetchJsonResilient<T>(url: string, attempts = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetchWithRetry(url, { timeoutMs: 30_000, retries: 3, headers: { Accept: "application/json" } });
      const text = await res.text();
      if (text.trim()) return JSON.parse(text) as T;
      last = new Error(`Réponse vide de ${new URL(url).host}`);
    } catch (e) {
      last = e;
    }
    await sleep(1000 * (i + 1));
  }
  throw last instanceof Error ? last : new Error(String(last));
}

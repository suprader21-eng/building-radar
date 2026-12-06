/**
 * Analyse textuelle déterministe des descriptions (annonces, registres de collectivités).
 * Détecte des mots-clés de travaux, avec prise en compte simple des négations
 * (« aucun travaux », « sans travaux »). Chaque détection renvoie l'extrait exact
 * qui la justifie : rien n'est inféré au-delà du texte source.
 */
import { stripAccents } from "@/lib/geo/address";

export type KeywordTag =
  | "renovation_complete"
  | "works_needed"
  | "extension"
  | "new_build"
  | "division"
  | "transformation"
  | "rehabilitation"
  | "electrical_upgrade"
  | "energy_renovation"
  | "old_building";

export const KEYWORD_RULES: { tag: KeywordTag; label: string; patterns: RegExp[] }[] = [
  {
    tag: "renovation_complete",
    label: "Rénovation complète mentionnée",
    patterns: [/renovation (complete|totale|integrale)/, /entierement a (renover|refaire)/, /a renover (entierement|completement|integralement)/, /tout (est )?a refaire/],
  },
  {
    tag: "works_needed",
    label: "Travaux à prévoir mentionnés",
    patterns: [/travaux a prevoir/, /\ba renover\b/, /a rafraichir/, /a restaurer/, /gros travaux/, /renovation a prevoir/, /a remettre au gout du jour/, /prevoir (des |quelques )?travaux/, /necessite (des )?travaux/],
  },
  { tag: "extension", label: "Extension / agrandissement", patterns: [/\bextension\b/, /agrandissement/, /surelevation/, /combles (amenageables|a amenager)/, /amenagement (des|de) combles/, /possibilite d.agrandi/] },
  { tag: "new_build", label: "Construction neuve", patterns: [/construction neuve/, /\bvefa\b/, /maison neuve/, /programme neuf/] },
  { tag: "division", label: "Division", patterns: [/division (parcellaire|en lots|de terrain)/, /divisible/, /\bdiviser\b/] },
  { tag: "transformation", label: "Transformation / changement d'usage", patterns: [/changement de destination/, /transformation (en|d)/, /a transformer/, /plateau a amenager/] },
  { tag: "rehabilitation", label: "Réhabilitation", patterns: [/rehabilitation/, /a rehabiliter/] },
  {
    tag: "electrical_upgrade",
    label: "Électricité à reprendre (mention explicite)",
    patterns: [/mise aux normes/, /electricite (a refaire|a revoir|ancienne|d.origine|a reprendre)/, /installation electrique (a refaire|a revoir|ancienne|vetuste)/, /tableau electrique (a changer|ancien|a remplacer)/],
  },
  { tag: "energy_renovation", label: "Rénovation énergétique", patterns: [/renovation energetique/, /passoire (thermique|energetique)/, /\bdpe (f|g)\b/, /classe (f|g)\b/, /isolation a (refaire|prevoir)/] },
  { tag: "old_building", label: "Bien ancien", patterns: [/annees (19)?(50|60|70)/, /\bdatant de 19[0-7]\d/, /construit en 19[0-7]\d/, /maison ancienne/, /immeuble ancien/, /de caractere/] },
];

const NEGATIONS = [/aucun(s)? travaux/, /pas de travaux/, /sans travaux/, /aucuns? frais/, /travaux (deja )?(realises|effectues|faits)/, /entierement renove/, /recemment renove/, /renove (en )?20\d\d/];

export interface KeywordMatch {
  tag: KeywordTag;
  label: string;
  excerpt: string;
}

export function normalizeText(text: string) {
  // transformations qui conservent la longueur (texte en NFC) : les positions restent valides pour l'extrait
  return stripAccents(text.normalize("NFC")).toLowerCase().replace(/[’]/g, "'").replace(/\s/g, " ");
}

export function analyzeText(text: string | null | undefined): KeywordMatch[] {
  if (!text) return [];
  text = text.normalize("NFC");
  const norm = normalizeText(text);
  const negated = NEGATIONS.some((n) => n.test(norm));
  const out: KeywordMatch[] = [];
  for (const rule of KEYWORD_RULES) {
    if (negated && (rule.tag === "works_needed" || rule.tag === "renovation_complete")) continue;
    for (const p of rule.patterns) {
      const m = norm.match(p);
      if (m && m.index !== undefined) {
        const start = Math.max(0, m.index - 40);
        const end = Math.min(text.length, m.index + m[0].length + 40);
        out.push({ tag: rule.tag, label: rule.label, excerpt: `…${text.slice(start, end).trim()}…` });
        break;
      }
    }
  }
  return out;
}

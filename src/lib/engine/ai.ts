/**
 * Analyse IA optionnelle (API Claude). Deux usages, tous deux bornés aux faits sources :
 *  1. Synthèse explicative d'une opportunité à partir de l'analyse déterministe (facteurs, faits vérifiés, inconnues).
 *  2. Classification d'une description d'annonce (types de travaux mentionnés + extraits justificatifs).
 *
 * Garde-fous : le modèle ne reçoit QUE les données structurées issues des sources ; la consigne interdit
 * tout ajout d'information ; la sortie est contrainte par un schéma (structured outputs) et les extraits
 * cités sont vérifiés comme présents mot pour mot dans le texte source. Sans clé API, rien n'est appelé.
 */
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { env, features } from "@/lib/env";
import { sql } from "@/lib/server/db";
import type { AnalysisResult } from "./types";
import type { LogLevel } from "@/lib/connectors/types";

let client: Anthropic | null = null;
function getClient() {
  client ??= new Anthropic({ apiKey: env().ANTHROPIC_API_KEY, maxRetries: 3 });
  return client;
}

const SUMMARY_SYSTEM = `Tu es l'assistant d'analyse de Building Radar, outil de prospection pour artisans du bâtiment.
Tu rédiges en français une synthèse factuelle d'une opportunité commerciale à partir de données publiques déjà analysées.
Règles impératives :
- N'utilise QUE les informations fournies dans le JSON. N'invente aucun fait, chiffre, date, nom ou intention.
- Ne présente jamais l'état de l'installation électrique comme connu : il n'a pas été inspecté.
- N'affirme jamais qu'une personne a besoin de travaux ou souhaite être démarchée : parle de « potentiel » ou de « besoin possible ».
- Distingue clairement les faits vérifiés (sources officielles) des hypothèses.
- 3 à 5 phrases, ton professionnel, sans formule commerciale.`;

const SummarySchema = z.object({
  summary: z.string().describe("Synthèse de 3 à 5 phrases en français"),
  key_points: z.array(z.string()).describe("2 à 4 points clés, chacun justifié par un fait fourni"),
});

const ListingSchema = z.object({
  work_types: z.array(
    z.enum(["renovation_complete", "travaux_a_prevoir", "extension", "construction_neuve", "division", "transformation", "rehabilitation", "electricite_a_reprendre", "renovation_energetique", "bien_ancien"]),
  ),
  evidence: z.array(z.object({ work_type: z.string(), quote: z.string().describe("Extrait copié mot pour mot de la description") })),
});

function compactAnalysis(a: AnalysisResult, address: string | null) {
  return {
    titre: a.title,
    adresse: address,
    score: a.score,
    categorie: a.category,
    facteurs: a.factors.map((f) => ({ facteur: f.label, points: f.points, detail: f.detail })),
    faits_verifies: a.verifiedFacts.map((f) => ({ libelle: f.label, valeur: f.value, source: f.sourceId, date: f.date })),
    informations_inconnues: a.unknowns,
    besoins_potentiels: a.needs,
    estimation_indicative: a.estimate,
    niveau_de_confiance: a.confidence,
  };
}

async function callStructured<T extends z.ZodType>(schema: T, system: string, user: string, maxTokens = 2000): Promise<z.infer<T> | null> {
  const res = await getClient().beta.messages.parse({
    model: env().AI_MODEL,
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(schema) },
    system,
    messages: [{ role: "user", content: user }],
  });
  if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return null;
  return (res.parsed_output as z.infer<T> | null) ?? null;
}

/** Synthèse des opportunités prioritaires sans synthèse à jour. */
export async function summarizeTopOpportunities(userId: string, limit: number, log: (l: LogLevel, m: string) => void) {
  if (!features.ai()) return { skipped: "ANTHROPIC_API_KEY non configurée" };
  const rows = await sql<{ id: string; analysis: AnalysisResult; address: string | null }[]>`
    select o.id, o.analysis, p.address from opportunities o join properties p on p.id = o.property_id
     where o.user_id = ${userId} and o.ai_summary is null and o.score >= 60 and not o.is_cancelled
     order by o.score desc limit ${limit}`;
  let done = 0;
  for (const r of rows) {
    try {
      const out = await callStructured(SummarySchema, SUMMARY_SYSTEM, `Données de l'opportunité :\n${JSON.stringify(compactAnalysis(r.analysis, r.address))}`);
      if (!out) continue;
      const text = [out.summary, ...out.key_points.map((k) => `• ${k}`)].join("\n");
      await sql`update opportunities set ai_summary = ${text}, ai_model = ${env().AI_MODEL}, ai_generated_at = now() where id = ${r.id}`;
      done++;
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) {
        log("error", "IA : clé API invalide — synthèses désactivées pour ce passage");
        break;
      } else if (e instanceof Anthropic.RateLimitError) {
        log("warn", "IA : quota atteint — synthèses reportées");
        break;
      } else if (e instanceof Anthropic.APIError) {
        log("warn", `IA : erreur API ${e.status} — ${e.message}`);
      } else throw e;
    }
  }
  if (done) log("info", `IA : ${done} synthèse(s) générée(s)`);
  return { summarized: done, candidates: rows.length };
}

/** Classification d'une description d'annonce. Les extraits non retrouvés tels quels dans le texte sont écartés. */
export async function classifyListingDescription(description: string) {
  if (!features.ai() || !description.trim()) return null;
  const out = await callStructured(
    ListingSchema,
    "Tu classes une description d'annonce immobilière française selon les travaux qu'elle MENTIONNE explicitement. N'infère rien qui ne soit pas écrit. Chaque type retenu doit être justifié par un extrait copié mot pour mot.",
    description.slice(0, 8000),
    1500,
  );
  if (!out) return null;
  const evidence = out.evidence.filter((e) => e.quote.length > 3 && description.includes(e.quote));
  const kept = new Set(evidence.map((e) => e.work_type));
  return { workTypes: out.work_types.filter((t) => kept.has(t)), evidence };
}

import { z } from "zod";
import { route, body, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { getBusiness } from "@/lib/server/business-query";

const patchSchema = z.object({
  status: z.enum(["new", "to_contact", "contacted", "quote_sent", "won", "lost", "ignored"]),
  note: z.string().max(5000).nullable().optional(),
  quoteEur: z.number().min(0).max(10_000_000).nullable().optional(),
});

/** Suivi commercial d'une entreprise (statut, devis, note) : propre à l'utilisateur. */
export const PATCH = route<{ siren: string }>(async ({ req, userId, params }) => {
  if (!/^\d{9}$/.test(params.siren)) throw new HttpError(404, "Entreprise introuvable");
  const p = await body(req, patchSchema);
  return withUser(userId, async (tx) => {
    if (!(await getBusiness(tx, params.siren))) throw new HttpError(404, "Entreprise introuvable dans vos secteurs");
    await tx`
      insert into business_leads (user_id, siren, status, note, quote_eur)
      values (${userId}, ${params.siren}, ${p.status}, ${p.note ?? null}, ${p.quoteEur ?? null})
      on conflict (user_id, siren) do update set status = excluded.status, note = excluded.note, quote_eur = excluded.quote_eur, updated_at = now()`;
    await audit(tx, userId, "business.lead_update", { status: p.status, quote: p.quoteEur ?? null }, { entityType: "business", entityId: params.siren });
    return { ok: true };
  });
});

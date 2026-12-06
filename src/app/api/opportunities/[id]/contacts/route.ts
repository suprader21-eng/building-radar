import { z } from "zod";
import { route, body, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";

/**
 * Contacts saisis MANUELLEMENT par l'utilisateur (jamais extraits ni déduits automatiquement).
 * Base légale et origine de la donnée obligatoires (RGPD art. 6 et 14), date d'effacement par défaut 3 ans.
 */
const schema = z.object({
  contactName: z.string().trim().min(1).max(200),
  contactInformation: z.string().trim().max(500).optional(),
  lawfulBasis: z.enum(["consent", "contract", "legitimate_interest_b2b", "public_professional_data"]),
  dataOrigin: z.string().trim().min(3).max(300),
  notes: z.string().max(2000).optional(),
});

export const POST = route<{ id: string }>(async ({ req, userId, params }) => {
  const c = await body(req, schema);
  return withUser(userId, async (tx) => {
    const [row] = await tx`insert into crm_contacts (user_id, opportunity_id, contact_name, contact_information, lawful_basis, data_origin, notes, erase_after)
      values (${userId}, ${params.id}, ${c.contactName}, ${c.contactInformation ?? null}, ${c.lawfulBasis}, ${c.dataOrigin}, ${c.notes ?? null}, current_date + 1095)
      returning *`;
    await audit(tx, userId, "contact.create", { lawfulBasis: c.lawfulBasis }, { entityType: "contact", entityId: row.id, opportunityId: params.id });
    return row;
  });
});

export const DELETE = route<{ id: string }>(async ({ req, userId, params }) => {
  const contactId = z.string().uuid().parse(new URL(req.url).searchParams.get("contactId"));
  return withUser(userId, async (tx) => {
    const r = await tx`delete from crm_contacts where id = ${contactId} and opportunity_id = ${params.id} returning id`;
    if (!r.length) throw new HttpError(404, "Contact introuvable");
    await audit(tx, userId, "contact.delete", {}, { entityType: "contact", entityId: contactId, opportunityId: params.id });
    return { ok: true };
  });
});

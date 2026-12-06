import { z } from "zod";
import { route, body, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";

export const POST = route<{ id: string }>(async ({ req, userId, params }) => {
  const { text } = await body(req, z.object({ text: z.string().trim().min(1).max(10_000) }));
  return withUser(userId, async (tx) => {
    const [n] = await tx`insert into crm_notes (user_id, opportunity_id, body) values (${userId}, ${params.id}, ${text}) returning id, body, created_at`;
    await audit(tx, userId, "note.create", {}, { entityType: "note", entityId: n.id, opportunityId: params.id });
    return n;
  });
});

export const DELETE = route<{ id: string }>(async ({ req, userId, params }) => {
  const noteId = z.string().uuid().parse(new URL(req.url).searchParams.get("noteId"));
  return withUser(userId, async (tx) => {
    const r = await tx`delete from crm_notes where id = ${noteId} and opportunity_id = ${params.id} returning id`;
    if (!r.length) throw new HttpError(404, "Note introuvable");
    await audit(tx, userId, "note.delete", {}, { entityType: "note", entityId: noteId, opportunityId: params.id });
    return { ok: true };
  });
});

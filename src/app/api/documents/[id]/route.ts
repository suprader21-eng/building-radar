import { route, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";

export const GET = route<{ id: string }>(async ({ userId, params }) => {
  const [d] = await withUser(userId, (tx) => tx<{ file_name: string; mime_type: string; content: Buffer }[]>`select file_name, mime_type, content from crm_documents where id = ${params.id}`);
  if (!d) throw new HttpError(404, "Document introuvable");
  return new Response(new Uint8Array(d.content), {
    headers: { "Content-Type": d.mime_type, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(d.file_name)}`, "X-Content-Type-Options": "nosniff" },
  });
});

export const DELETE = route<{ id: string }>(async ({ userId, params }) =>
  withUser(userId, async (tx) => {
    const [d] = await tx<{ opportunity_id: string }[]>`delete from crm_documents where id = ${params.id} returning opportunity_id`;
    if (!d) throw new HttpError(404, "Document introuvable");
    await audit(tx, userId, "document.delete", {}, { entityType: "document", entityId: params.id, opportunityId: d.opportunity_id });
    return { ok: true };
  }),
);

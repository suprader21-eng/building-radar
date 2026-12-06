import { route, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";

const ALLOWED = ["application/pdf", "image/png", "image/jpeg", "image/webp", "text/plain", "text/csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/msword", "application/vnd.ms-excel"];

export const POST = route<{ id: string }>(async ({ req, userId, params }) => {
  const form = await req.formData().catch(() => { throw new HttpError(400, "Formulaire invalide"); });
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Fichier manquant");
  if (file.size > 10 * 1024 * 1024) throw new HttpError(413, "Fichier trop volumineux (10 Mo max)");
  if (!ALLOWED.includes(file.type)) throw new HttpError(415, "Type de fichier non autorisé (PDF, images, Office, texte)");
  const buf = Buffer.from(await file.arrayBuffer());
  const name = file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 200);
  return withUser(userId, async (tx) => {
    const [d] = await tx`insert into crm_documents (user_id, opportunity_id, file_name, mime_type, size_bytes, content)
      values (${userId}, ${params.id}, ${name}, ${file.type}, ${buf.length}, ${buf}) returning id, file_name, mime_type, size_bytes, created_at`;
    await audit(tx, userId, "document.upload", { name, size: buf.length }, { entityType: "document", entityId: d.id, opportunityId: params.id });
    return d;
  });
}, { limit: 30 });

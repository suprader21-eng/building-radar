import { z } from "zod";
import { route, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { getBoss, QUEUES } from "@/lib/jobs/queue";

/**
 * Import d'un fichier d'annonces dont l'utilisateur atteste détenir les droits d'usage
 * (export de son propre logiciel, flux d'un partenaire sous contrat…). Traitement asynchrone par le worker.
 */
export const POST = route(async ({ req, userId }) => {
  const form = await req.formData().catch(() => { throw new HttpError(400, "Formulaire invalide"); });
  const file = form.get("file");
  const meta = z.object({ provider: z.string().trim().min(2).max(80).regex(/^[\p{L}\p{N} ._-]+$/u), attestation: z.string().trim().min(10).max(1000), accept: z.literal("on") })
    .parse({ provider: form.get("provider"), attestation: form.get("attestation"), accept: form.get("accept") });
  if (!(file instanceof File)) throw new HttpError(400, "Fichier manquant");
  if (file.size > 20 * 1024 * 1024) throw new HttpError(413, "Fichier trop volumineux (20 Mo max)");
  const content = await file.text();
  const header = content.split(/\r?\n/, 1)[0].toLowerCase();
  if (!header.includes("external_id")) throw new HttpError(422, "Colonne « external_id » absente : utilisez le modèle CSV documenté.");
  const id = await withUser(userId, async (tx) => {
    const [r] = await tx<{ id: string }[]>`insert into listing_imports (user_id, file_name, provider, rights_attestation, content)
      values (${userId}, ${file.name.slice(0, 200)}, ${meta.provider}, ${meta.attestation}, ${content}) returning id`;
    await audit(tx, userId, "listings.import", { provider: meta.provider, size: file.size }, { entityType: "listing_import", entityId: r.id });
    return r.id;
  });
  await (await getBoss()).send(QUEUES.listingsImport, { importId: id });
  return { id };
}, { limit: 10 });

export const GET = route(async ({ userId }) =>
  withUser(userId, (tx) => tx`select id, file_name, provider, status, stats, error, created_at from listing_imports order by created_at desc limit 20`),
);

import { z } from "zod";
import bcrypt from "bcryptjs";
import { route, body, HttpError } from "@/lib/server/api";
import { sql } from "@/lib/server/db";
import { clearSessionCookie } from "@/lib/server/auth";

/** Suppression définitive du compte et de toutes les données privées associées (RGPD art. 17). */
export const DELETE = route(async ({ req, userId }) => {
  const { password, confirm } = await body(req, z.object({ password: z.string().min(1), confirm: z.literal("SUPPRIMER") }));
  const [u] = await sql<{ password_hash: string }[]>`select password_hash from users where id = ${userId}`;
  if (!u || !(await bcrypt.compare(password, u.password_hash))) throw new HttpError(403, "Mot de passe incorrect");
  void confirm;
  // Les tables privées référencent users(id) avec on delete cascade
  await sql`delete from users where id = ${userId}`;
  await clearSessionCookie();
  return { ok: true };
}, { limit: 5 });

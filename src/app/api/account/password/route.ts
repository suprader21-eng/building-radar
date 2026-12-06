import bcrypt from "bcryptjs";
import { z } from "zod";
import { route, body, HttpError } from "@/lib/server/api";
import { sql } from "@/lib/server/db";
import { setSessionCookie } from "@/lib/server/auth";

/** Changement de mot de passe (connecté) : les autres sessions sont invalidées, la session courante est renouvelée. */
export const POST = route(async ({ req, userId }) => {
  const p = await body(req, z.object({ current: z.string().min(1), next: z.string().min(10).max(200) }));
  const [u] = await sql<{ email: string; password_hash: string }[]>`select email, password_hash from users where id = ${userId}`;
  if (!u || !(await bcrypt.compare(p.current, u.password_hash))) throw new HttpError(403, "Mot de passe actuel incorrect");
  await sql`update users set password_hash = ${await bcrypt.hash(p.next, 12)}, password_changed_at = now() where id = ${userId}`;
  await sql`insert into audit_logs (user_id, action) values (${userId}, 'auth.password_changed')`;
  await setSessionCookie(userId, u.email);
  return { ok: true };
}, { limit: 5 });

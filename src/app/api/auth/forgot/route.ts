import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/server/db";
import { clientIp } from "@/lib/server/auth";
import { rateLimit } from "@/lib/server/rate-limit";
import { env, features } from "@/lib/env";
import { sendPasswordResetEmail } from "@/lib/notifications/email";
import { RESET_TTL_MINUTES, hashToken, newResetToken } from "@/lib/server/password-reset";

/** Demande de réinitialisation. Réponse identique que le compte existe ou non (pas d'énumération). */
export async function POST(req: Request) {
  const parsed = z.object({ email: z.string().trim().toLowerCase().email() }).safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Adresse e-mail invalide" }, { status: 400 });
  if (!features.email())
    return NextResponse.json({ error: "L'envoi d'e-mails n'est pas configuré sur ce serveur : contactez l'administrateur." }, { status: 503 });
  const ip = await clientIp();
  const email = parsed.data.email;
  if (!(await rateLimit(`forgot:${ip}`, 10, 3600)) || !(await rateLimit(`forgot:${email}`, 3, 3600)))
    return NextResponse.json({ error: "Trop de demandes. Réessayez plus tard." }, { status: 429 });
  const [u] = await sql<{ id: string }[]>`select id from users where email = ${email}`;
  if (u) {
    const token = newResetToken();
    await sql`update password_resets set used_at = now() where user_id = ${u.id} and used_at is null`;
    await sql`insert into password_resets (user_id, token_hash, expires_at)
              values (${u.id}, ${hashToken(token)}, now() + make_interval(mins => ${RESET_TTL_MINUTES}))`;
    await sql`insert into audit_logs (user_id, action, ip) values (${u.id}, 'auth.reset_requested', ${ip})`;
    await sendPasswordResetEmail(email, `${env().APP_URL}/reset-password?token=${token}`).catch((e) => console.error("[reset] e-mail", e));
  }
  return NextResponse.json({ ok: true });
}

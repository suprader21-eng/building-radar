import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { sql } from "@/lib/server/db";
import { clientIp } from "@/lib/server/auth";
import { rateLimit } from "@/lib/server/rate-limit";
import { hashToken } from "@/lib/server/password-reset";

/** Nouveau mot de passe à partir d'un jeton valide (1 heure, usage unique). Toutes les sessions existantes sont invalidées. */
export async function POST(req: Request) {
  const parsed = z.object({ token: z.string().min(20).max(200), password: z.string().min(10).max(200) }).safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Mot de passe trop court (10 caractères minimum) ou lien invalide" }, { status: 400 });
  const ip = await clientIp();
  if (!(await rateLimit(`reset:${ip}`, 20, 3600))) return NextResponse.json({ error: "Trop de tentatives." }, { status: 429 });
  const hash = await bcrypt.hash(parsed.data.password, 12);
  const done = await sql.begin(async (tx) => {
    const [r] = await tx<{ user_id: string }[]>`
      update password_resets set used_at = now()
       where token_hash = ${hashToken(parsed.data.token)} and used_at is null and expires_at > now() returning user_id`;
    if (!r) return null;
    await tx`update users set password_hash = ${hash}, password_changed_at = now() where id = ${r.user_id}`;
    await tx`insert into audit_logs (user_id, action, ip) values (${r.user_id}, 'auth.password_reset', ${ip})`;
    return r.user_id;
  });
  if (!done) return NextResponse.json({ error: "Lien expiré ou déjà utilisé. Refaites une demande." }, { status: 400 });
  return NextResponse.json({ ok: true });
}

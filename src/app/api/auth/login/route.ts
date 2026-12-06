import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { sql } from "@/lib/server/db";
import { clientIp, setSessionCookie } from "@/lib/server/auth";
import { rateLimit } from "@/lib/server/rate-limit";

const schema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) });
// Hash factice : temps de réponse identique que le compte existe ou non
const DUMMY = bcrypt.hashSync("timing-equalizer-not-a-password", 12);

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Identifiants invalides" }, { status: 400 });
  const { email, password } = parsed.data;
  const ip = await clientIp();
  if (!(await rateLimit(`login:${ip}:${email}`, 8, 900)) || !(await rateLimit(`login-ip:${ip}`, 40, 900)))
    return NextResponse.json({ error: "Trop de tentatives. Réessayez dans 15 minutes." }, { status: 429 });
  const [u] = await sql<{ id: string; password_hash: string }[]>`select id, password_hash from users where email = ${email}`;
  const ok = await bcrypt.compare(password, u?.password_hash ?? DUMMY);
  if (!u || !ok) return NextResponse.json({ error: "E-mail ou mot de passe incorrect" }, { status: 401 });
  await sql`update users set last_login_at = now() where id = ${u.id}`;
  await sql`insert into audit_logs (user_id, action, ip) values (${u.id}, 'auth.login', ${ip})`;
  await setSessionCookie(u.id, email);
  return NextResponse.json({ ok: true });
}

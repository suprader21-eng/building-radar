import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { sql } from "@/lib/server/db";
import { clientIp, setSessionCookie } from "@/lib/server/auth";
import { rateLimit } from "@/lib/server/rate-limit";

const schema = z.object({
  email: z.string().trim().toLowerCase().email("Adresse e-mail invalide").max(200),
  password: z.string().min(10, "Le mot de passe doit contenir au moins 10 caractères").max(200),
  fullName: z.string().trim().max(120).optional(),
  companyName: z.string().trim().max(160).optional(),
  acceptTerms: z.literal(true, { message: "Vous devez accepter les conditions et la politique de confidentialité" }),
});

export async function POST(req: Request) {
  if (!(await rateLimit(`register:${await clientIp()}`, 10, 3600))) return NextResponse.json({ error: "Trop de tentatives. Réessayez plus tard." }, { status: 429 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Données invalides" }, { status: 400 });
  const { email, password, fullName, companyName } = parsed.data;
  const hash = await bcrypt.hash(password, 12);
  try {
    const user = await sql.begin(async (tx) => {
      const [u] = await tx<{ id: string }[]>`insert into users (email, password_hash, full_name, company_name) values (${email}, ${hash}, ${fullName ?? null}, ${companyName ?? null}) returning id`;
      await tx`insert into user_settings (user_id) values (${u.id})`;
      await tx`insert into audit_logs (user_id, action, details) values (${u.id}, 'account.created', ${tx.json({ termsAcceptedAt: new Date().toISOString() } as never)})`;
      return u;
    });
    await setSessionCookie(user.id, email);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return NextResponse.json({ error: "Un compte existe déjà avec cette adresse." }, { status: 409 });
    throw e;
  }
}

import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { sql } from "./db";
import { SESSION_COOKIE, SESSION_DAYS, signSession, verifySession } from "./session";

export async function getSession() {
  const store = await cookies();
  const s = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!s) return null;
  // Le compte doit toujours exister, et la session être postérieure au dernier changement de mot de passe
  const [u] = await sql<{ id: string; changed: number | null }[]>`
    select id, extract(epoch from password_changed_at)::float8 changed from users where id = ${s.userId}`;
  if (!u) return null;
  if (u.changed && s.issuedAt < Math.floor(u.changed)) return null;
  return { userId: s.userId, email: s.email };
}

/** Pour les pages : redirige vers /login si non connecté. */
export async function requireUser() {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

/** Pour les routes API : renvoie la session ou une réponse 401. */
export async function apiUser(): Promise<{ userId: string; email: string } | NextResponse> {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  return s;
}

export async function setSessionCookie(userId: string, email: string) {
  const token = await signSession(userId, email);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "local";
}

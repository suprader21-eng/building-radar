/** Jeton de session (JWT HS256 dans un cookie HttpOnly). Compatible Edge (middleware). */
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "br_session";
export const SESSION_DAYS = 7;

const key = () => new TextEncoder().encode(process.env.AUTH_SECRET ?? "");

export async function signSession(userId: string, email: string) {
  return new SignJWT({ email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(key());
}

export async function verifySession(token: string | undefined): Promise<{ userId: string; email: string; issuedAt: number } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    return { userId: payload.sub, email: String(payload.email ?? ""), issuedAt: Number(payload.iat ?? 0) };
  } catch {
    return null;
  }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser } from "./auth";
import { rateLimit } from "./rate-limit";

type Ctx<P> = { params: Promise<P> };

/**
 * Enveloppe des routes API : authentification, limitation de débit par utilisateur,
 * validation Zod et gestion d'erreurs homogène.
 */
export function route<P = Record<string, string>>(handler: (args: { req: Request; userId: string; params: P }) => Promise<Response | unknown>, opts: { limit?: number } = {}) {
  return async (req: Request, ctx: Ctx<P>) => {
    const s = await apiUser();
    if (s instanceof NextResponse) return s;
    // Limite globale par utilisateur + limite spécifique à la route (actions coûteuses : export, synchro…)
    const tooMany = () => NextResponse.json({ error: "Trop de requêtes, réessayez dans une minute." }, { status: 429 });
    if (!(await rateLimit(`api:${s.userId}`, 300, 60))) return tooMany();
    if (opts.limit && !(await rateLimit(`api:${req.method}:${new URL(req.url).pathname.replace(/[0-9a-f-]{36}/g, ":id")}:${s.userId}`, opts.limit, 60))) return tooMany();
    try {
      const res = await handler({ req, userId: s.userId, params: await ctx.params });
      return res instanceof Response ? res : NextResponse.json(res ?? { ok: true });
    } catch (e) {
      if (e instanceof z.ZodError) return NextResponse.json({ error: "Données invalides", issues: e.issues }, { status: 400 });
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      // Identifiant mal formé (uuid invalide…) ou référence inexistante : erreur client, pas erreur serveur
      const code = (e as { code?: string })?.code;
      if (code === "22P02") return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
      if (code === "23503" || code === "42501") return NextResponse.json({ error: "Ressource introuvable" }, { status: 404 });
      console.error(e);
      return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
    }
  };
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const json = await req.json().catch(() => {
    throw new HttpError(400, "JSON invalide");
  });
  return schema.parse(json);
}

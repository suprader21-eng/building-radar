import { z } from "zod";
import { route, body } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";

/** Marque des notifications comme lues (toutes, ou une liste d'identifiants). */
export const PATCH = route(async ({ req, userId }) => {
  const p = await body(req, z.object({ ids: z.array(z.string().uuid()).max(500).optional(), all: z.boolean().optional() }));
  return withUser(userId, async (tx) => {
    if (p.all) await tx`update notifications set read_at = now() where read_at is null`;
    else if (p.ids?.length) await tx`update notifications set read_at = now() where id = any(${p.ids}::uuid[]) and read_at is null`;
    return { ok: true };
  });
});

export const DELETE = route(async ({ userId }) =>
  withUser(userId, async (tx) => {
    await tx`delete from notifications where read_at is not null`;
    return { ok: true };
  }),
);

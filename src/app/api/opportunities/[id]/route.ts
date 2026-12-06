import { z } from "zod";
import { route, body, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";

const STATUSES = ["new", "to_contact", "contacted", "waiting", "meeting", "quote_sent", "won", "lost", "no_follow_up"] as const;
const patchSchema = z.object({
  status: z.enum(STATUSES).optional(),
  quoteAmount: z.number().min(0).max(100_000_000).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  pinned: z.boolean().optional(),
  outcome: z.string().max(2000).nullable().optional(),
});

export const PATCH = route<{ id: string }>(async ({ req, userId, params }) => {
  const p = await body(req, patchSchema);
  return withUser(userId, async (tx) => {
    const [before] = await tx<{ status: string; quote_amount: number | null }[]>`select status, quote_amount from opportunities where id = ${params.id}`;
    if (!before) throw new HttpError(404, "Opportunité introuvable");
    await tx`update opportunities set
        status = coalesce(${p.status ?? null}, status),
        quote_amount = ${p.quoteAmount !== undefined ? tx`${p.quoteAmount}` : tx`quote_amount`},
        tags = coalesce(${p.tags ?? null}::text[], tags),
        pinned = coalesce(${p.pinned ?? null}::boolean, pinned),
        outcome = ${p.outcome !== undefined ? tx`${p.outcome}` : tx`outcome`},
        updated_at = now()
      where id = ${params.id}`;
    const changes: Record<string, unknown> = {};
    if (p.status && p.status !== before.status) changes.status = [before.status, p.status];
    if (p.quoteAmount !== undefined) changes.quoteAmount = [before.quote_amount, p.quoteAmount];
    if (p.tags) changes.tags = p.tags;
    if (p.pinned !== undefined) changes.pinned = p.pinned;
    if (p.outcome !== undefined) changes.outcome = true;
    await audit(tx, userId, "opportunity.update", changes, { entityType: "opportunity", entityId: params.id, opportunityId: params.id });
    return { ok: true };
  });
});

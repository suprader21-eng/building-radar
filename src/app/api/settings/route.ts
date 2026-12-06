import { z } from "zod";
import { route, body, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { tradeByCode } from "@/lib/engine/trades";

const schema = z.object({
  fullName: z.string().trim().max(120).nullable().optional(),
  companyName: z.string().trim().max(160).nullable().optional(),
  tradeCode: z.string().max(40).optional(),
  notifyInApp: z.boolean().optional(),
  notifyEmail: z.boolean().optional(),
  digestFrequency: z.enum(["none", "daily", "weekly"]).optional(),
  dataRetentionDays: z.number().int().min(30).max(3650).optional(),
});

export const PATCH = route(async ({ req, userId }) => {
  const p = await body(req, schema);
  if (p.tradeCode) {
    const t = tradeByCode(p.tradeCode);
    if (t.code !== p.tradeCode || !t.enabled) throw new HttpError(422, "Ce métier n'est pas encore disponible.");
  }
  return withUser(userId, async (tx) => {
    if (p.fullName !== undefined || p.companyName !== undefined)
      await tx`update users set full_name = ${p.fullName !== undefined ? tx`${p.fullName}` : tx`full_name`}, company_name = ${p.companyName !== undefined ? tx`${p.companyName}` : tx`company_name`} where id = ${userId}`;
    await tx`update user_settings set
      trade_code = coalesce(${p.tradeCode ?? null}, trade_code),
      notify_in_app = coalesce(${p.notifyInApp ?? null}::boolean, notify_in_app),
      notify_email = coalesce(${p.notifyEmail ?? null}::boolean, notify_email),
      digest_frequency = coalesce(${p.digestFrequency ?? null}, digest_frequency),
      data_retention_days = coalesce(${p.dataRetentionDays ?? null}::int, data_retention_days),
      updated_at = now()`;
    if (p.tradeCode) await tx`update sectors set trade_codes = ${[p.tradeCode]}`;
    await audit(tx, userId, "settings.update", { fields: Object.keys(p) });
    return { ok: true };
  });
});

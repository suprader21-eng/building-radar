import { z } from "zod";
import { route, body, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { alertConfigSchema, resolveZone, sectorFiltersSchema, sectorInputSchema } from "@/lib/server/sectors";
import { enqueueSectorSync, requestSectorSync } from "@/lib/jobs/queue";

export const GET = route(async ({ userId }) =>
  withUser(userId, (tx) => tx`
    select z.id, z.name, z.mode, z.commune_codes, z.department_code, z.postal_codes, z.center_label, z.radius_m, z.trade_codes, z.filters,
           z.alert_config, z.auto_sync, z.last_sync_at, z.created_at, st_asgeojson(z.geometry) geometry,
           (select count(*)::int from opportunities o where z.id = any(o.sector_ids) and not o.is_cancelled) opportunities
      from sectors z order by z.created_at`),
);

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  zone: sectorInputSchema,
  alertConfig: alertConfigSchema.optional(),
  filters: sectorFiltersSchema.optional(),
  autoSync: z.boolean().default(true),
  syncNow: z.boolean().default(true),
});

export const POST = route(async ({ req, userId }) => {
  const input = await body(req, createSchema);
  const zone = await resolveZone(input.zone);
  if (!zone.communeCodes.length) throw new HttpError(422, "Aucune commune trouvée dans cette zone.");
  const res = await withUser(userId, async (tx) => {
    const [dup] = await tx`select 1 from sectors where name = ${input.name}`;
    if (dup) throw new HttpError(409, "Un secteur porte déjà ce nom.");
    const [settings] = await tx<{ trade_code: string }[]>`select trade_code from user_settings`;
    const [s] = await tx<{ id: string }[]>`
      insert into sectors (user_id, name, mode, commune_codes, department_code, postal_codes, center, center_label, radius_m, geometry, trade_codes, filters, alert_config, auto_sync)
      values (${userId}, ${input.name}, ${input.zone.mode}, ${zone.communeCodes}, ${zone.departmentCode}, ${zone.postalCodes},
              ${zone.center ? tx`st_setsrid(st_makepoint(${zone.center.lon}, ${zone.center.lat}), 4326)` : null}, ${zone.centerLabel}, ${zone.radiusM},
              ${zone.geometry ? tx`st_setsrid(st_geomfromgeojson(${zone.geometry}), 4326)` : null}, ${[settings?.trade_code ?? "electricite"]},
              ${tx.json((input.filters ?? {}) as never)},
              ${input.alertConfig ? tx.json(input.alertConfig as never) : tx`default`}, ${input.autoSync})
      returning id`;
    await audit(tx, userId, "sector.create", { name: input.name, mode: input.zone.mode, communes: zone.communeCodes.length }, { entityType: "sector", entityId: s.id });
    const run = input.syncNow ? await requestSectorSync(tx, s.id, userId, "manual") : null;
    return { id: s.id, communes: zone.communeCodes.length, run };
  });
  if (res.run && !res.run.alreadyQueued) await enqueueSectorSync(res.run.runId, res.id);
  return res;
}, { limit: 30 });

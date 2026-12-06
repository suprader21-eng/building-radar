import { z } from "zod";
import { route, body, HttpError } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { alertConfigSchema, resolveZone, sectorFiltersSchema, sectorInputSchema } from "@/lib/server/sectors";

const patchSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  zone: sectorInputSchema.optional(),
  alertConfig: alertConfigSchema.optional(),
  filters: sectorFiltersSchema.optional(),
  autoSync: z.boolean().optional(),
});

export const PATCH = route<{ id: string }>(async ({ req, userId, params }) => {
  const input = await body(req, patchSchema);
  const zone = input.zone ? await resolveZone(input.zone) : null;
  if (zone && !zone.communeCodes.length) throw new HttpError(422, "Aucune commune trouvée dans cette zone.");
  return withUser(userId, async (tx) => {
    const [s] = await tx`
      update sectors set
        name = coalesce(${input.name ?? null}, name),
        alert_config = coalesce(${input.alertConfig ? tx.json(input.alertConfig as never) : null}::jsonb, alert_config),
        filters = coalesce(${input.filters ? tx.json(input.filters as never) : null}::jsonb, filters),
        auto_sync = coalesce(${input.autoSync ?? null}::boolean, auto_sync),
        ${zone && input.zone ? tx`mode = ${input.zone.mode}, commune_codes = ${zone.communeCodes}, department_code = ${zone.departmentCode},
            postal_codes = ${zone.postalCodes}, radius_m = ${zone.radiusM}, center_label = ${zone.centerLabel},
            center = ${zone.center ? tx`st_setsrid(st_makepoint(${zone.center.lon}, ${zone.center.lat}), 4326)` : null},
            geometry = ${zone.geometry ? tx`st_setsrid(st_geomfromgeojson(${zone.geometry}), 4326)` : null},` : tx``}
        updated_at = now()
      where id = ${params.id} returning id`;
    if (!s) throw new HttpError(404, "Secteur introuvable");
    await audit(tx, userId, "sector.update", { fields: Object.keys(input) }, { entityType: "sector", entityId: params.id });
    return { ok: true };
  });
});

export const DELETE = route<{ id: string }>(async ({ userId, params }) =>
  withUser(userId, async (tx) => {
    const [s] = await tx<{ name: string }[]>`delete from sectors where id = ${params.id} returning name`;
    if (!s) throw new HttpError(404, "Secteur introuvable");
    // Les opportunités qui ne relèvent plus d'aucun secteur et sans suivi CRM sont supprimées
    await tx`update opportunities set sector_ids = array_remove(sector_ids, ${params.id}::uuid) where ${params.id}::uuid = any(sector_ids)`;
    await tx`delete from opportunities o where cardinality(o.sector_ids) = 0 and o.status = 'new' and not o.pinned
        and not exists (select 1 from crm_notes n where n.opportunity_id = o.id) and not exists (select 1 from crm_tasks k where k.opportunity_id = o.id)`;
    await audit(tx, userId, "sector.delete", { name: s.name }, { entityType: "sector", entityId: params.id });
    return { ok: true };
  }),
);

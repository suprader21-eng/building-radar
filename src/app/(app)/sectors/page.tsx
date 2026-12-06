import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { PageHeader } from "@/components/ui/states";
import { SectorsManager, type SectorView } from "./sectors-manager";

export const metadata = { title: "Mes secteurs — Building Radar" };

export default async function SectorsPage() {
  const s = await requireUser();
  const sectors = await withUser(s.userId, (tx) => tx<SectorView[]>`
    select z.id, z.name, z.mode, z.commune_codes, z.department_code, z.postal_codes, z.center_label, z.radius_m, z.alert_config, z.filters, z.auto_sync,
           z.last_sync_at::text,
           (select coalesce(json_agg(c.name order by c.population desc nulls last), '[]') from communes c where c.code = any(z.commune_codes)) commune_names,
           (select count(*)::int from opportunities o where z.id = any(o.sector_ids) and not o.is_cancelled) opportunities,
           (select count(*)::int from opportunities o where z.id = any(o.sector_ids) and not o.is_cancelled and o.score >= 60) priority,
           (select row_to_json(r) from (select id, status, queued_at::text, finished_at::text, error from sync_runs r where r.sector_id = z.id order by queued_at desc limit 1) r) last_run
      from sectors z order by z.created_at`);
  return (
    <>
      <PageHeader title="Mes secteurs" description="Zones surveillées : la collecte des sources et les alertes portent sur ces communes." />
      <SectorsManager sectors={[...sectors]} />
    </>
  );
}

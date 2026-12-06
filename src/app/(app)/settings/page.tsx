import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { features } from "@/lib/env";
import { TRADES } from "@/lib/engine/trades";
import { PageHeader } from "@/components/ui/states";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Paramètres — Building Radar" };

export default async function SettingsPage() {
  const s = await requireUser();
  const d = await withUser(s.userId, async (tx) => {
    const [u] = await tx<{ email: string; full_name: string | null; company_name: string | null }[]>`select email, full_name, company_name from users where id = ${s.userId}`;
    const [st] = await tx<{ trade_code: string; notify_in_app: boolean; notify_email: boolean; digest_frequency: string; data_retention_days: number }[]>`
      select trade_code, notify_in_app, notify_email, digest_frequency, data_retention_days from user_settings`;
    return { u, st };
  });
  return (
    <>
      <PageHeader title="Paramètres" />
      <SettingsForm user={d.u} settings={d.st} trades={TRADES.map((t) => ({ code: t.code, name: t.name, enabled: t.enabled }))} emailEnabled={features.email()} aiEnabled={features.ai()} />
    </>
  );
}

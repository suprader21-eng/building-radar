import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { PageHeader, StateMessage } from "@/components/ui/states";
import { Card } from "@/components/ui/card";
import { cn, fmtRelative } from "@/lib/utils";
import { NotificationActions } from "./actions";

export const metadata = { title: "Notifications — Building Radar" };

const TYPES: Record<string, string> = {
  high_score: "Score élevé", new_opportunity: "Nouvelle opportunité", new_permit: "Permis de construire", new_dp: "Déclaration préalable", new_construction: "Construction",
  new_sale: "Vente", multi_units: "Logements multiples", status_change: "Changement de statut", score_up: "Score en hausse", task_reminder: "Rappel",
};

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ unread?: string }> }) {
  const s = await requireUser();
  const { unread } = await searchParams;
  const rows = await withUser(s.userId, (tx) => tx<{ id: string; type: string; title: string; body: string | null; opportunity_id: string | null; read_at: string | null; emailed_at: string | null; created_at: string; sector: string | null }[]>`
    select n.id, n.type, n.title, n.body, n.opportunity_id, n.read_at::text, n.emailed_at::text, n.created_at::text, z.name sector
      from notifications n left join sectors z on z.id = n.sector_id
     where ${unread ? tx`n.read_at is null` : tx`true`} order by n.created_at desc limit 300`);
  return (
    <>
      <PageHeader title="Notifications" description="Alertes générées à chaque synchronisation selon les réglages de vos secteurs." actions={<NotificationActions unreadOnly={!!unread} />} />
      {rows.length === 0 ? <StateMessage title={unread ? "Aucune notification non lue" : "Aucune notification"}>Les alertes apparaîtront après la prochaine synchronisation.</StateMessage> : (
        <Card className="divide-y divide-border">
          {rows.map((n) => {
            const inner = (
              <div className="flex items-start gap-3 px-4 py-3">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-accent")} />
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm", !n.read_at && "font-medium")}>{n.title}</p>
                  {n.body && <p className="truncate text-xs text-muted">{n.body}</p>}
                </div>
                <div className="shrink-0 text-right text-[11px] text-muted">
                  <p>{fmtRelative(n.created_at)}</p>
                  <p>{TYPES[n.type] ?? n.type}{n.sector ? ` · ${n.sector}` : ""}{n.emailed_at ? " · e-mail envoyé" : ""}</p>
                </div>
              </div>
            );
            return n.opportunity_id ? <Link key={n.id} href={`/opportunities/${n.opportunity_id}`} className="block hover:bg-surface-2/60">{inner}</Link> : <div key={n.id}>{inner}</div>;
          })}
        </Card>
      )}
    </>
  );
}

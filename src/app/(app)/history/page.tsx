import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { PageHeader, StateMessage } from "@/components/ui/states";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { RUN_STATUS } from "@/lib/labels";
import { cn, fmtDate } from "@/lib/utils";

export const metadata = { title: "Historique des analyses — Building Radar" };

const dur = (a: string | null, b: string | null) => (a && b ? `${Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000)} s` : "—");

export default async function HistoryPage() {
  const s = await requireUser();
  const runs = await withUser(s.userId, (tx) => tx<{ id: string; sector: string | null; trigger: string; status: string; stats: Record<string, Record<string, number>>; steps: { at: string; level: string; message: string }[]; error: string | null; queued_at: string; started_at: string | null; finished_at: string | null }[]>`
    select r.id, z.name sector, r.trigger, r.status, r.stats, r.steps, r.error, r.queued_at::text, r.started_at::text, r.finished_at::text
      from sync_runs r left join sectors z on z.id = r.sector_id order by r.queued_at desc limit 50`);
  return (
    <>
      <PageHeader title="Historique des analyses" description="Journal des synchronisations : collecte, géolocalisation, rapprochement, enrichissement, scoring, alertes." />
      {runs.length === 0 ? <StateMessage title="Aucune synchronisation">Lancez une synchronisation depuis « Mes secteurs ».</StateMessage> : (
        <div className="space-y-3">
          {runs.map((r) => {
            const st = RUN_STATUS[r.status];
            const opp = r.stats?.opportunities;
            return (
              <Card key={r.id} className="p-4">
                <details open={r.status === "running" || r.status === "failed"}>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-3 text-sm">
                    <Badge className={st?.color}>{st?.label ?? r.status}</Badge>
                    <span className="font-medium">{r.sector ?? "—"}</span>
                    <span className="text-xs text-muted">{fmtDate(r.queued_at, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} · {r.trigger === "schedule" ? "automatique" : "manuelle"} · durée {dur(r.started_at, r.finished_at)}</span>
                    {opp && <span className="ml-auto text-xs text-muted">{opp.analyzed} biens analysés · {opp.created} nouvelles opportunités · {opp.notifications} alertes</span>}
                  </summary>
                  {r.error && <p className="mt-2 rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-300">{r.error}</p>}
                  <ol className="mt-3 space-y-1 border-l border-border pl-4 font-mono text-[11px]">
                    {r.steps.map((x, i) => (
                      <li key={i} className={cn(x.level === "error" ? "text-red-300" : x.level === "warn" ? "text-amber-300" : "text-muted")}>
                        <span className="opacity-60">{new Date(x.at).toLocaleTimeString("fr-FR")}</span> {x.message}
                      </li>
                    ))}
                  </ol>
                </details>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

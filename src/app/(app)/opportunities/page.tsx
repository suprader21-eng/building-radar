import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, Download, MapPin, Pin } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { listOpportunities, parseFilters } from "@/lib/server/opportunity-query";
import { OpportunityFilters } from "@/components/opportunities/filters";
import { PageHeader, StateMessage } from "@/components/ui/states";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PriorityBadge, ScoreRing } from "@/components/ui/score";
import { CATEGORY, PROPERTY_TYPE, SOURCE_NAMES, crmLabel } from "@/lib/labels";
import { fmtDate, fmtEuro, fmtNumber, fmtSurface } from "@/lib/utils";

export const metadata = { title: "Opportunités — Building Radar" };

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requireUser();
  const raw = await searchParams;
  const f = parseFilters(raw);
  const { sectors, list, syncing } = await withUser(s.userId, async (tx) => {
    const sectors = await tx<{ id: string; name: string }[]>`select id, name from sectors order by created_at`;
    const [{ syncing }] = await tx<{ syncing: number }[]>`select count(*)::int syncing from sync_runs where status in ('queued','running')`;
    return { sectors, list: await listOpportunities(tx, f, 40), syncing };
  });
  const qs = new URLSearchParams(Object.entries(raw).filter(([, v]) => typeof v === "string") as [string, string][]);
  const pageHref = (p: number) => { const n = new URLSearchParams(qs); n.set("page", String(p)); return `/opportunities?${n}`; };
  const exportQs = new URLSearchParams(qs); exportQs.delete("page");

  return (
    <>
      <PageHeader
        title="Opportunités"
        description={`${fmtNumber(list.total)} résultat${list.total > 1 ? "s" : ""} · score d'intérêt commercial (non une probabilité de signature)`}
        actions={<Button asChild variant="outline"><a href={`/api/opportunities/export?${exportQs}`}><Download className="size-4" /> Exporter CSV</a></Button>}
      />
      <Suspense><OpportunityFilters sectors={[...sectors]} /></Suspense>
      {syncing > 0 && <p className="mt-3 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs text-blue-300">Une synchronisation est en cours : de nouvelles opportunités peuvent apparaître.</p>}
      <div className="mt-4">
        {!sectors.length ? (
          <StateMessage kind="nodata" title="Aucun secteur surveillé" action={<Button asChild><Link href="/sectors">Créer un secteur</Link></Button>} />
        ) : list.rows.length === 0 ? (
          <StateMessage title="Aucune opportunité ne correspond à ces filtres">Élargissez la période, la zone ou baissez le score minimum.</StateMessage>
        ) : (
          <Card className="divide-y divide-border">
            {list.rows.map((o) => (
              <Link key={o.id} href={`/opportunities/${o.id}`} className="grid grid-cols-[auto_1fr] gap-4 px-4 py-3 transition-colors hover:bg-surface-2/60 md:grid-cols-[auto_1fr_auto]">
                <ScoreRing score={o.score} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {o.pinned && <Pin className="size-3.5 text-amber-400" />}
                    <p className="truncate text-sm font-medium">{o.title}</p>
                    <PriorityBadge priority={o.priority} />
                    <span className={`text-[11px] ${CATEGORY[o.category]?.color ?? ""}`}>{CATEGORY[o.category]?.label ?? o.category}</span>
                  </div>
                  <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted">
                    <MapPin className="size-3 shrink-0" />{o.address ?? "Adresse non publiée"}{o.city ? ` — ${o.city}` : ""}{o.lon === null ? " · non localisé" : ""}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {o.property_type && o.property_type !== "inconnu" && <Badge>{PROPERTY_TYPE[o.property_type] ?? o.property_type}</Badge>}
                    {o.surface ? <Badge>{fmtSurface(o.surface)}</Badge> : null}
                    {o.needs.slice(0, 3).map((n) => <Badge key={n} className="text-fg/80">{n}</Badge>)}
                    {o.needs.length > 3 && <Badge>+{o.needs.length - 3}</Badge>}
                  </div>
                </div>
                <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted md:col-span-1 md:flex-col md:items-end md:justify-center">
                  <span>Événement : <span className="text-fg">{fmtDate(o.last_event_date)}</span></span>
                  {o.estimated_min ? <span title="Estimation indicative, non contractuelle">≈ {fmtEuro(o.estimated_min)} – {fmtEuro(o.estimated_max)}</span> : <span>Estimation : —</span>}
                  <span>{crmLabel(o.status)} · {o.sources.map((x) => SOURCE_NAMES[x]?.split(" ")[0] ?? x).join(", ")}</span>
                </div>
              </Link>
            ))}
          </Card>
        )}
        {list.pages > 1 && (
          <div className="mt-4 flex items-center justify-center gap-2 text-sm">
            <Button asChild variant="outline" size="sm" disabled={list.page <= 1}><Link href={pageHref(Math.max(1, list.page - 1))} aria-disabled={list.page <= 1}><ChevronLeft className="size-4" /></Link></Button>
            <span className="text-muted">Page {list.page} / {list.pages}</span>
            <Button asChild variant="outline" size="sm"><Link href={pageHref(Math.min(list.pages, list.page + 1))} aria-disabled={list.page >= list.pages}><ChevronRight className="size-4" /></Link></Button>
          </div>
        )}
      </div>
    </>
  );
}

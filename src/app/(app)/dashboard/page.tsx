import Link from "next/link";
import { Activity, ArrowRight, Building2, FileCheck2, Flame, HardHat, Hammer, Home, Megaphone, Sparkles, TrendingUp } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { inUserSectors } from "@/lib/server/opportunity-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader, StateMessage } from "@/components/ui/states";
import { Button } from "@/components/ui/button";
import { StatCard } from "@/components/stat-card";
import { HorizontalBars, MonthlyBars, MonthlyStacked } from "@/components/charts/charts";
import { ScoreRing, PriorityBadge } from "@/components/ui/score";
import { CATEGORY, PRIORITY, RUN_STATUS } from "@/lib/labels";
import { cn, fmtDate, fmtEuro, fmtRelative } from "@/lib/utils";

export const metadata = { title: "Tableau de bord — Building Radar" };

const NOTIF_ICON: Record<string, typeof Activity> = { high_score: Flame, score_up: Flame, new_permit: FileCheck2, new_dp: FileCheck2, new_sale: TrendingUp, new_construction: HardHat, multi_units: Building2 };

export default async function DashboardPage() {
  const s = await requireUser();
  const d = await withUser(s.userId, async (tx) => {
    const sectors = await tx<{ id: string; name: string; last_sync_at: string | null; run_status: string | null }[]>`
      select z.id, z.name, z.last_sync_at::text,
             (select r.status from sync_runs r where r.sector_id = z.id order by r.queued_at desc limit 1) run_status
        from sectors z order by z.created_at`;
    if (!sectors.length) return null;
    const u = inUserSectors(tx, "u");
    const t = inUserSectors(tx, "t");
    const l = inUserSectors(tx, "l");
    const [permits] = await tx<{ total: number; authorized: number; started: number; pc: number; dp: number }[]>`
      select count(*)::int total,
             count(*) filter (where status in ('authorized','started','completed'))::int authorized,
             count(*) filter (where status = 'started')::int started,
             count(*) filter (where authorization_type in ('PC','PCMI'))::int pc,
             count(*) filter (where authorization_type = 'DP')::int dp
        from urban_planning_records u where ${u} and coalesce(u.decision_date, u.submission_date) >= current_date - 365`;
    const [sales] = await tx<{ c: number }[]>`select count(distinct mutation_id)::int c from real_estate_transactions t where ${t} and t.transaction_date >= current_date - 365`;
    const [listings] = await tx<{ c: number }[]>`select count(*)::int c from real_estate_listings l where l.commune_code is not null and ${l} and l.availability_status in ('available','under_offer','unknown')`;
    const [opp] = await tx<{ total: number; new7: number; prio: number; construction: number; renovation: number }[]>`
      select count(*)::int total,
             count(*) filter (where first_detected_at >= now() - interval '7 days')::int new7,
             count(*) filter (where priority in ('very_high','high'))::int prio,
             count(*) filter (where category = 'construction_neuve')::int construction,
             count(*) filter (where category = 'renovation')::int renovation
        from opportunities where not is_cancelled`;
    const permitsMonthly = await tx<{ month: string; pc: number; dp: number }[]>`
      select to_char(date_trunc('month', coalesce(u.decision_date, u.submission_date)), 'YYYY-MM') as month,
             count(*) filter (where authorization_type in ('PC','PCMI'))::int pc,
             count(*) filter (where authorization_type = 'DP')::int dp
        from urban_planning_records u where ${u} and coalesce(u.decision_date, u.submission_date) >= date_trunc('month', current_date) - interval '17 months'
       group by 1 order by 1`;
    const salesMonthly = await tx<{ month: string; value: number }[]>`
      select to_char(date_trunc('month', transaction_date), 'YYYY-MM') as month, count(distinct mutation_id)::int value
        from real_estate_transactions t where ${t} and t.transaction_date >= date_trunc('month', current_date) - interval '23 months'
       group by 1 order by 1`;
    const byCategory = await tx<{ name: string; value: number }[]>`select category name, count(*)::int value from opportunities where not is_cancelled group by 1 order by 2 desc`;
    const byCommune = await tx<{ name: string; value: number }[]>`
      select coalesce(p.city, p.commune_code) name, count(*)::int value from opportunities o join properties p on p.id = o.property_id
       where not o.is_cancelled and o.score >= 40 group by 1 order by 2 desc limit 10`;
    const byPriority = await tx<{ name: string; value: number }[]>`select priority name, count(*)::int value from opportunities where not is_cancelled group by 1`;
    const oppMonthly = await tx<{ month: string; value: number }[]>`
      select to_char(date_trunc('month', last_event_date), 'YYYY-MM') as month, count(*)::int value from opportunities
       where not is_cancelled and score >= 40 and last_event_date >= date_trunc('month', current_date) - interval '17 months' group by 1 order by 1`;
    const top = await tx<{ id: string; title: string; score: number; priority: string; city: string | null; estimated_min: number | null; estimated_max: number | null; last_event_date: string | null }[]>`
      select o.id, o.title, o.score, o.priority, p.city, o.estimated_min, o.estimated_max, o.last_event_date::text
        from opportunities o join properties p on p.id = o.property_id
       where not o.is_cancelled and o.status in ('new','to_contact') order by o.score desc, o.last_event_date desc nulls last limit 6`;
    const feed = await tx<{ id: string; type: string; title: string; body: string | null; created_at: string; opportunity_id: string | null; read_at: string | null }[]>`
      select id, type, title, body, created_at::text, opportunity_id, read_at::text from notifications order by created_at desc limit 10`;
    return { sectors, permits, sales: sales.c, listings: listings.c, opp, permitsMonthly, salesMonthly, byCategory, byCommune, byPriority, oppMonthly, top, feed };
  });

  if (!d)
    return (
      <>
        <PageHeader title="Tableau de bord" />
        <StateMessage kind="nodata" title="Aucun secteur surveillé" action={<Button asChild><Link href="/sectors">Créer mon premier secteur</Link></Button>}>
          Définissez une zone (communes, code postal, rayon autour d&apos;une adresse ou zone dessinée). Building Radar collectera alors les
          autorisations d&apos;urbanisme, les ventes DVF et les diagnostics énergétiques publics de cette zone.
        </StateMessage>
      </>
    );

  const running = d.sectors.filter((z) => z.run_status === "queued" || z.run_status === "running");
  const neverSynced = d.sectors.filter((z) => !z.last_sync_at);
  const prioOrder = ["very_high", "high", "medium", "low"];
  const lastSync = d.sectors.map((z) => z.last_sync_at).filter(Boolean).sort().at(-1) ?? null;

  return (
    <>
      <PageHeader
        title="Tableau de bord"
        description={<>Secteurs : {d.sectors.map((z) => z.name).join(", ")} · Dernière synchronisation {lastSync ? fmtRelative(lastSync) : "jamais"} · Indicateurs sur 12 mois glissants</>}
        actions={<Button asChild variant="outline"><Link href="/opportunities?priority=very_high,high">Opportunités prioritaires <ArrowRight className="size-4" /></Link></Button>}
      />
      {running.length > 0 && (
        <StateMessage kind="syncing" className="mb-6 py-6" title={`Synchronisation en cours : ${running.map((z) => z.name).join(", ")}`}>
          Les indicateurs seront mis à jour à la fin du traitement. <Link className="text-accent underline" href="/history">Suivre l&apos;avancement</Link>
        </StateMessage>
      )}
      {neverSynced.length > 0 && running.length === 0 && (
        <StateMessage kind="nodata" className="mb-6 py-6" title={`Secteur jamais synchronisé : ${neverSynced.map((z) => z.name).join(", ")}`}>
          Lancez une synchronisation depuis la page <Link href="/sectors" className="text-accent underline">Mes secteurs</Link>.
        </StateMessage>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Autorisations (12 mois)" value={d.permits.total} icon={FileCheck2} hint={`${d.permits.pc} PC · ${d.permits.dp} DP`} />
        <StatCard label="Permis acceptés" value={d.permits.authorized} icon={FileCheck2} hint="Sitadel : autorisations délivrées" />
        <StatCard label="Chantiers ouverts" value={d.permits.started} icon={HardHat} hint="Ouverture de chantier déclarée" />
        <StatCard label="Permis refusés" value={null} icon={FileCheck2} unavailable="Sitadel ne publie pas les refus ; nécessite un accès Plat'AU ou open data communal." />
        <StatCard label="Dossiers en instruction" value={null} icon={FileCheck2} unavailable="Les dépôts non décidés ne sont pas publiés en open data national." />
        <StatCard label="Biens vendus (DVF)" value={d.sales} icon={TrendingUp} hint="Mutations publiées (délai ~6 mois)" />
        <StatCard label="Annonces actives" value={d.listings} icon={Megaphone} hint={d.listings ? "Sources autorisées importées" : "Aucune source d'annonces connectée"} />
        <StatCard label="Nouvelles opportunités (7 j)" value={d.opp.new7} icon={Sparkles} accent />
        <StatCard label="Opportunités prioritaires" value={d.opp.prio} icon={Flame} accent hint="Score ≥ 60" />
        <StatCard label="Projets de construction" value={d.opp.construction} icon={Home} />
        <StatCard label="Rénovations potentielles" value={d.opp.renovation} icon={Hammer} />
        <StatCard label="Opportunités au total" value={d.opp.total} icon={Activity} />
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader><div><CardTitle>Autorisations d&apos;urbanisme par mois</CardTitle><CardDescription>Permis de construire et déclarations préalables autorisés (date de décision)</CardDescription></div></CardHeader>
          <CardContent>
            {d.permitsMonthly.length ? <MonthlyStacked height={420} data={d.permitsMonthly} keys={[{ key: "pc", label: "Permis de construire" }, { key: "dp", label: "Déclarations préalables" }]} /> : <StateMessage title="Aucune autorisation sur la période" />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Activité récente</CardTitle><CardDescription>Alertes générées par les synchronisations</CardDescription></div><Link href="/notifications" className="text-xs text-accent">Tout voir</Link></CardHeader>
          <CardContent className="space-y-1">
            {d.feed.length === 0 && <p className="py-8 text-center text-xs text-muted">Aucune alerte pour le moment.</p>}
            {d.feed.map((n) => {
              const Icon = NOTIF_ICON[n.type] ?? Activity;
              const inner = (
                <div className="flex gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
                  <Icon className={cn("mt-0.5 size-4 shrink-0", n.read_at ? "text-muted" : "text-accent")} />
                  <div className="min-w-0">
                    <p className={cn("truncate text-xs", !n.read_at && "font-medium")}>{n.title}</p>
                    <p className="truncate text-[11px] text-muted">{n.body} · {fmtRelative(n.created_at)}</p>
                  </div>
                </div>
              );
              return n.opportunity_id ? <Link key={n.id} href={`/opportunities/${n.opportunity_id}`}>{inner}</Link> : <div key={n.id}>{inner}</div>;
            })}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader><div><CardTitle>Meilleures opportunités à traiter</CardTitle><CardDescription>Statut CRM « Nouveau » ou « À contacter », triées par score</CardDescription></div></CardHeader>
          <CardContent className="divide-y divide-border">
            {d.top.length === 0 && <p className="py-8 text-center text-xs text-muted">Aucune opportunité à traiter.</p>}
            {d.top.map((o) => (
              <Link key={o.id} href={`/opportunities/${o.id}`} className="flex items-center gap-3 py-2.5 hover:opacity-90">
                <ScoreRing score={o.score} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{o.title}</p>
                  <p className="text-xs text-muted">{o.city ?? "—"} · dernier événement {fmtDate(o.last_event_date)}{o.estimated_min ? ` · estimation indicative ${fmtEuro(o.estimated_min)} – ${fmtEuro(o.estimated_max)}` : ""}</p>
                </div>
                <PriorityBadge priority={o.priority} className="hidden sm:inline-flex" />
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Opportunités par priorité</CardTitle><CardDescription>Score ≥ 80 · 60–79 · 40–59 · &lt; 40</CardDescription></div></CardHeader>
          <CardContent>
            <HorizontalBars label="Opportunités" data={prioOrder.map((k) => ({ name: PRIORITY[k as keyof typeof PRIORITY].short, value: d.byPriority.find((p) => p.name === k)?.value ?? 0 }))} />
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader><div><CardTitle>Ventes immobilières par mois</CardTitle><CardDescription>Mutations DVF (publication semestrielle, ~6 mois de décalage)</CardDescription></div></CardHeader>
          <CardContent>{d.salesMonthly.length ? <MonthlyBars data={d.salesMonthly} label="Ventes" /> : <StateMessage title="Aucune vente sur la période" />}</CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Opportunités par mois</CardTitle><CardDescription>Score ≥ 40, mois du dernier événement source</CardDescription></div></CardHeader>
          <CardContent>{d.oppMonthly.length ? <MonthlyBars data={d.oppMonthly} label="Opportunités" /> : <StateMessage title="Aucune opportunité" />}</CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Opportunités par catégorie</CardTitle></div></CardHeader>
          <CardContent><HorizontalBars label="Opportunités" data={d.byCategory.map((c) => ({ name: CATEGORY[c.name]?.label ?? c.name, value: c.value }))} /></CardContent>
        </Card>
        <Card className="lg:col-span-2 xl:col-span-3">
          <CardHeader><div><CardTitle>Opportunités par commune</CardTitle><CardDescription>Score ≥ 40 — 10 premières communes</CardDescription></div></CardHeader>
          <CardContent><HorizontalBars label="Opportunités" data={d.byCommune} /></CardContent>
        </Card>
      </div>
      <p className="mt-6 text-[11px] text-muted">
        Le score mesure l&apos;intérêt commercial potentiel à partir d&apos;événements publics ; ce n&apos;est pas une probabilité de signature.
        Statut des synchronisations : {d.sectors.map((z) => `${z.name} — ${z.run_status ? RUN_STATUS[z.run_status]?.label : "jamais lancée"}`).join(" · ")}.
      </p>
    </>
  );
}

import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, MapPin } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { LEAD_STATUS, leadLabel, listBusinesses, offerFor, parseBusinessFilters } from "@/lib/server/business-query";
import { WEB_PROFILES } from "@/lib/engine/web";
import { PageHeader, StateMessage } from "@/components/ui/states";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { ScoreRing } from "@/components/ui/score";
import { fmtDate, fmtEuro, fmtNumber } from "@/lib/utils";

export const metadata = { title: "Entreprises à équiper d'un site — Building Radar" };

const EVENTS: Record<string, string> = {
  creation: "Création", takeover: "Rachat de fonds", rebrand: "Changement de nom", move: "Déménagement", activity: "Nouvelle activité",
};

export default async function BusinessesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requireUser();
  const raw = await searchParams;
  const f = parseBusinessFilters(raw);
  const { sectors, list } = await withUser(s.userId, async (tx) => ({
    sectors: await tx<{ id: string; name: string }[]>`select id, name from sectors order by created_at`,
    list: await listBusinesses(tx, f, 40),
  }));
  const qs = new URLSearchParams(Object.entries(raw).filter(([, v]) => typeof v === "string" && v) as [string, string][]);
  const pageHref = (p: number) => { const n = new URLSearchParams(qs); n.set("page", String(p)); return `/businesses?${n}`; };
  const exportQs = new URLSearchParams(qs); exportQs.delete("page");
  const profiles = Object.values(WEB_PROFILES).filter((p) => !p.excluded);

  return (
    <>
      <PageHeader
        title="Création de site web : entreprises à démarcher"
        description={`${fmtNumber(list.total)} entreprise${list.total > 1 ? "s" : ""} de vos secteurs, de la plus susceptible d'acheter un site à la moins susceptible · sources officielles BODACC et SIRENE`}
        actions={<Button asChild variant="outline"><a href={`/api/businesses/export?${exportQs}`}><Download className="size-4" /> Exporter CSV</a></Button>}
      />

      <form method="get" className="grid gap-2 rounded-xl border border-border bg-surface p-3 sm:grid-cols-2 lg:grid-cols-6">
        <Input name="q" defaultValue={f.q ?? ""} placeholder="Nom, activité ou SIREN" className="lg:col-span-2" aria-label="Recherche" />
        <NativeSelect name="profile" defaultValue={f.profile ?? ""} aria-label="Activité">
          <option value="">Toutes activités</option>
          {profiles.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </NativeSelect>
        <NativeSelect name="event" defaultValue={f.event ?? ""} aria-label="Événement">
          <option value="">Tous événements</option>
          {Object.entries(EVENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </NativeSelect>
        <NativeSelect name="minScore" defaultValue={f.minScore?.toString() ?? ""} aria-label="Score minimum">
          <option value="">Tous scores</option>
          <option value="80">80 et plus</option>
          <option value="60">60 et plus</option>
          <option value="40">40 et plus</option>
        </NativeSelect>
        <NativeSelect name="status" defaultValue={f.status ?? ""} aria-label="Statut">
          <option value="">Tous statuts (sauf ignorés)</option>
          {LEAD_STATUS.map((st) => <option key={st.key} value={st.key}>{st.label}</option>)}
        </NativeSelect>
        {sectors.length > 1 && (
          <NativeSelect name="sector" defaultValue={f.sector ?? ""} aria-label="Secteur" className="lg:col-span-2">
            <option value="">Tous les secteurs</option>
            {sectors.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </NativeSelect>
        )}
        <div className="flex gap-2 lg:col-span-1">
          <Button type="submit" className="flex-1">Filtrer</Button>
          <Button asChild variant="ghost"><Link href="/businesses">Effacer</Link></Button>
        </div>
      </form>

      <p className="mt-3 text-xs text-muted">
        Le score mesure un intérêt commercial expliqué point par point, pas une probabilité d'achat. Les sources officielles ne disent pas si l'entreprise a déjà un site : vérifiez-le avant de la contacter.
      </p>

      <div className="mt-4">
        {!sectors.length ? (
          <StateMessage kind="nodata" title="Aucun secteur surveillé" action={<Button asChild><Link href="/sectors">Créer un secteur</Link></Button>}>
            Les entreprises sont recherchées dans les communes de vos secteurs.
          </StateMessage>
        ) : list.rows.length === 0 ? (
          <StateMessage title="Aucune entreprise ne correspond">
            Lancez une synchronisation d'un secteur (page « Mes secteurs ») ou élargissez les filtres.
          </StateMessage>
        ) : (
          <Card className="divide-y divide-border">
            {list.rows.map((b) => {
              const { profile, price } = offerFor(b);
              return (
                <Link key={b.siren} href={`/businesses/${b.siren}`} className="grid grid-cols-[auto_1fr] gap-4 px-4 py-3 transition-colors hover:bg-surface-2/60 md:grid-cols-[auto_1fr_auto]">
                  <ScoreRing score={b.score} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium">{b.name}</p>
                      <Badge>{profile.label.split(" (")[0]}</Badge>
                      {b.status !== "new" && <Badge className="border-accent/40 text-accent">{leadLabel(b.status)}</Badge>}
                    </div>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted">
                      <MapPin className="size-3 shrink-0" />{b.address ?? b.city ?? "Adresse non publiée"}{b.commune && !(b.address ?? "").includes(b.commune) ? ` — ${b.commune}` : ""}
                    </p>
                    {b.activity && <p className="mt-1 line-clamp-1 text-xs text-fg/70">{b.activity}</p>}
                  </div>
                  <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted md:col-span-1 md:flex-col md:items-end md:justify-center">
                    <span className="text-fg">{b.last_event_label ?? "—"}</span>
                    <span>{fmtDate(b.last_event_on)}</span>
                    <span title="Fourchette indicative du marché, à ajuster avec le client" className="font-medium text-emerald-400">
                      {fmtEuro(price.setup[0])} – {fmtEuro(price.setup[1])}
                    </span>
                  </div>
                </Link>
              );
            })}
          </Card>
        )}
        {list.pages > 1 && (
          <div className="mt-4 flex items-center justify-center gap-2 text-sm">
            <Button asChild variant="outline" size="sm"><Link href={pageHref(Math.max(1, list.page - 1))} aria-disabled={list.page <= 1}><ChevronLeft className="size-4" /></Link></Button>
            <span className="text-muted">Page {list.page} / {list.pages}</span>
            <Button asChild variant="outline" size="sm"><Link href={pageHref(Math.min(list.pages, list.page + 1))} aria-disabled={list.page >= list.pages}><ChevronRight className="size-4" /></Link></Button>
          </div>
        )}
      </div>
    </>
  );
}

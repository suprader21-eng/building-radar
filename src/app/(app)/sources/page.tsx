import { AlertTriangle, CheckCircle2, ExternalLink, KeyRound, Lock, PlugZap } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { sourceById } from "@/lib/connectors/catalog";
import { features } from "@/lib/env";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/states";
import { SOURCE_STATUS } from "@/lib/labels";
import { fmtNumber, fmtRelative } from "@/lib/utils";
import { ListingImport } from "./listing-import";

export const metadata = { title: "Sources de données — Building Radar" };

const CATEGORIES: Record<string, string> = { urbanisme: "Urbanisme", transactions: "Transactions", energie: "Énergie", batiment: "Bâtiment", annonces: "Annonces immobilières", geographie: "Géographie et adresses", entreprises: "Entreprises" };

interface SourceRow {
  id: string; name: string; category: string; url: string; access_type: string; data_available: string; coverage: string; update_frequency: string;
  limitations: string; terms: string; license: string | null; status: string; sync_frequency: string | null; last_sync_at: string | null;
  last_success_at: string | null; last_error: string | null; records_count: number;
}

export default async function SourcesPage() {
  const s = await requireUser();
  const { sources, imports } = await withUser(s.userId, async (tx) => ({
    sources: await tx<SourceRow[]>`select *, records_count::int, last_sync_at::text, last_success_at::text from data_sources order by category, (status = 'connected') desc, name`,
    imports: await tx<{ id: string; file_name: string; provider: string; status: string; stats: Record<string, number>; error: string | null; created_at: string }[]>`
      select id, file_name, provider, status, stats, error, created_at::text from listing_imports order by created_at desc limit 10`,
  }));
  // Statut effectif : une source dont la clé n'est pas configurée n'est jamais présentée comme connectée
  const effective = (r: SourceRow) => (r.id === "listings_partner" && !features.listingsPartner() ? "requires_partnership" : r.status);
  const connected = sources.filter((r) => effective(r) === "connected").length;
  const grouped = Object.keys(CATEGORIES).map((c) => [c, sources.filter((r) => r.category === c)] as const).filter(([, l]) => l.length);

  return (
    <>
      <PageHeader title="Sources de données" description={`${connected} source(s) connectée(s) sur ${sources.length} étudiées. Les statuts reflètent les dernières synchronisations réelles.`} />
      <div className="space-y-8">
        {grouped.map(([cat, list]) => (
          <section key={cat}>
            <h2 className="mb-3 text-sm font-semibold text-muted">{CATEGORIES[cat]}</h2>
            <div className="grid gap-3 xl:grid-cols-2">
              {list.map((r) => {
                const st = effective(r);
                const def = sourceById(r.id);
                const Icon = st === "connected" ? CheckCircle2 : st === "error" || st === "degraded" ? AlertTriangle : st === "requires_key" ? KeyRound : st === "requires_partnership" ? Lock : PlugZap;
                return (
                  <Card key={r.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 gap-3">
                        <Icon className={`mt-0.5 size-5 shrink-0 ${st === "connected" ? "text-emerald-400" : st === "error" ? "text-red-400" : st === "degraded" ? "text-amber-400" : "text-muted"}`} />
                        <div className="min-w-0">
                          <p className="text-sm font-medium leading-snug">{r.name}</p>
                          <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 truncate text-[11px] text-accent">{r.url.replace(/^https?:\/\//, "").slice(0, 60)} <ExternalLink className="size-3" /></a>
                        </div>
                      </div>
                      <Badge className={SOURCE_STATUS[st]?.color}>{SOURCE_STATUS[st]?.label ?? st}</Badge>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                      <div><p className="text-muted">Enregistrements</p><p className="font-medium tabular-nums">{fmtNumber(r.records_count)}</p></div>
                      <div><p className="text-muted">Dernière synchro</p><p className="font-medium">{r.last_sync_at ? fmtRelative(r.last_sync_at) : "—"}</p></div>
                      <div><p className="text-muted">Dernier succès</p><p className="font-medium">{r.last_success_at ? fmtRelative(r.last_success_at) : "—"}</p></div>
                      <div><p className="text-muted">Fréquence</p><p className="font-medium">{r.update_frequency}</p></div>
                    </div>
                    {r.last_error && <p className="mt-2 rounded-md bg-red-500/10 px-2 py-1.5 text-[11px] text-red-300">Dernière erreur : {r.last_error}</p>}
                    {!def?.implemented && <p className="mt-2 text-[11px] text-amber-300">Connecteur non implémenté : la source n&apos;est pas interrogée.</p>}
                    <details className="mt-3 text-xs">
                      <summary className="cursor-pointer text-muted hover:text-fg">Documentation de la source</summary>
                      <dl className="mt-2 space-y-1.5">
                        {([["Accès", r.access_type], ["Données", r.data_available], ["Couverture", r.coverage], ["Limites", r.limitations], ["Conditions d'utilisation", r.terms], ["Licence", r.license], ["Synchronisation", r.sync_frequency]] as const).map(([k, v]) => v && (
                          <div key={k}><dt className="text-muted">{k}</dt><dd className="leading-relaxed">{v}</dd></div>
                        ))}
                      </dl>
                    </details>
                  </Card>
                );
              })}
            </div>
          </section>
        ))}
        <ListingImport imports={[...imports]} />
      </div>
    </>
  );
}

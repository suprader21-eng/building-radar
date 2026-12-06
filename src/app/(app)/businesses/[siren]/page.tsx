import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, ExternalLink, HelpCircle, MapPin } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { getBusiness, offerFor } from "@/lib/server/business-query";
import { EMPLOYEE_BANDS } from "@/lib/engine/web";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScoreRing } from "@/components/ui/score";
import { fmtDate, fmtEuro } from "@/lib/utils";
import { CopyPrompt } from "./copy-prompt";
import { LeadPanel } from "./lead-panel";

export const metadata = { title: "Fiche entreprise — Building Radar" };

const BAND: Record<string, string> = { very_high: "Très intéressante", high: "Intéressante", medium: "À surveiller", low: "Faible potentiel" };

export default async function BusinessPage({ params }: { params: Promise<{ siren: string }> }) {
  const { siren } = await params;
  if (!/^\d{9}$/.test(siren)) notFound();
  const s = await requireUser();
  const b = await withUser(s.userId, (tx) => getBusiness(tx, siren));
  if (!b) notFound();
  const { profile, price, prompt } = offerFor(b);
  const excluded = b.score_band === "excluded";

  const facts: [string, string | null][] = [
    ["SIREN", b.siren.replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3")],
    ["Dénomination", b.legal_name && b.legal_name !== b.name ? b.legal_name : null],
    ["Forme juridique", b.legal_form],
    ["Activité déclarée", b.activity],
    ["Code NAF", b.naf_code && b.naf_code !== "00.00Z" ? b.naf_code : null],
    ["Date de création", b.created_on ? fmtDate(b.created_on) : null],
    ["Effectif", b.employees_band ? EMPLOYEE_BANDS[b.employees_band] ?? b.employees_band : null],
    ["Capital", b.capital_eur ? fmtEuro(Number(b.capital_eur)) : null],
  ];

  return (
    <>
      <Link href="/businesses" className="mb-4 inline-flex items-center gap-1 text-xs text-muted hover:text-fg"><ArrowLeft className="size-3.5" /> Entreprises</Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <ScoreRing score={b.score} size={64} />
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">{b.name}</h1>
          <p className="mt-1 flex items-center gap-1 text-sm text-muted"><MapPin className="size-3.5" />{b.address ?? b.city ?? "Adresse non publiée"}{b.commune && !(b.address ?? "").includes(b.commune) ? ` — ${b.commune}` : ""}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Badge>{profile.label}</Badge>
            {!excluded && <Badge className="text-fg">{BAND[b.score_band] ?? b.score_band} · {b.score}/100</Badge>}
            <a href={`https://annuaire-entreprises.data.gouv.fr/entreprise/${b.siren}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-accent hover:underline">
              Fiche officielle (Annuaire des entreprises) <ExternalLink className="size-3" />
            </a>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid gap-4 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle>Pourquoi ce score</CardTitle></CardHeader>
            <CardContent className="grid gap-3">
              {excluded ? <p className="text-sm text-muted">{b.lines.length ? "" : "Entreprise exclue."}</p> : null}
              {b.lines.map((l) => (
                <div key={l.label} className="flex gap-3">
                  <span className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums text-accent">+{l.points}</span>
                  <div><p className="text-sm font-medium">{l.label}</p><p className="text-xs text-muted">{l.fact}</p></div>
                </div>
              ))}
              <p className="border-t border-border pt-3 text-xs text-muted">Score d'intérêt commercial (0 à 100), pas une probabilité d'achat.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Prix conseillé</CardTitle></CardHeader>
            <CardContent>
              <p className="text-sm text-muted">{price.siteType}</p>
              <p className="mt-1 text-2xl font-semibold text-emerald-400">{fmtEuro(price.setup[0])} – {fmtEuro(price.setup[1])} <span className="text-sm font-normal text-muted">HT, création</span></p>
              <p className="mt-1 text-sm">+ {fmtEuro(price.monthly[0])} à {fmtEuro(price.monthly[1])} <span className="text-muted">HT par mois (hébergement, maintenance, mises à jour)</span></p>
              <ul className="mt-3 grid gap-1 text-xs text-muted">{price.reasons.map((r) => <li key={r}>• {r}</li>)}</ul>
              <p className="mt-3 text-xs text-muted">Fourchette indicative des tarifs pratiqués en France par les indépendants et petites agences. À ajuster selon les besoins réels du client.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
              <CardTitle>Prompt pour créer le site avec Claude Code</CardTitle>
              <CopyPrompt text={prompt} />
            </CardHeader>
            <CardContent>
              <p className="mb-2 text-xs text-muted">Il ne contient que des informations officielles vérifiées. Tout le reste est marqué « À COMPLÉTER » : à obtenir auprès du client.</p>
              <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-bg p-3 text-xs leading-relaxed">{prompt}</pre>
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-4">
          <LeadPanel siren={b.siren} status={b.status} note={b.note} quote={b.quote_eur ? Number(b.quote_eur) : null} />

          <Card>
            <CardHeader><CardTitle>Informations vérifiées</CardTitle></CardHeader>
            <CardContent className="grid gap-2">
              {facts.filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="grid grid-cols-[110px_1fr] gap-2 text-sm"><span className="text-muted">{k}</span><span className="break-words">{v}</span></div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Informations inconnues</CardTitle></CardHeader>
            <CardContent className="grid gap-2">
              {[
                "Site web existant : non publié par les sources officielles, à vérifier (recherche du nom + ville).",
                "Téléphone et e-mail : non publiés. Contactez l'entreprise par ses canaux publics (vitrine, page professionnelle).",
                "Budget et besoins réels du dirigeant.",
              ].map((u) => <p key={u} className="flex gap-2 text-xs text-muted"><HelpCircle className="mt-0.5 size-3.5 shrink-0" />{u}</p>)}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Annonces légales (BODACC)</CardTitle></CardHeader>
            <CardContent className="grid gap-3">
              {b.events.map((e) => (
                <div key={e.id} className="text-sm">
                  <p className="flex items-center gap-1.5 font-medium"><CheckCircle2 className="size-3.5 text-emerald-400" />{e.label}</p>
                  <p className="text-xs text-muted">Publiée le {fmtDate(e.published_on)}{e.effective_on ? ` · effet le ${fmtDate(e.effective_on)}` : ""}</p>
                  {typeof e.details.descriptif === "string" && <p className="mt-0.5 text-xs text-muted">{e.details.descriptif}</p>}
                  {e.url && <a href={e.url} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs text-accent hover:underline">Voir l'annonce <ExternalLink className="size-3" /></a>}
                </div>
              ))}
            </CardContent>
          </Card>

          <p className="text-xs text-muted">
            Prospection entre professionnels : présentez-vous clairement, proposez de ne plus être recontacté, et ne conservez pas les données d'une entreprise qui s'y oppose (bouton « Ignoré »).
          </p>
        </div>
      </div>
    </>
  );
}

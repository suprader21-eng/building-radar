import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, BadgeCheck, Bot, CalendarClock, CircleHelp, ExternalLink, FileText, Home, Lightbulb, Map as MapIcon, Receipt, Zap } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import type { AnalysisResult } from "@/lib/engine/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PriorityBadge, ScoreRing } from "@/components/ui/score";
import { AUTH_TYPE, CATEGORY, CONFIDENCE, PERMIT_STATUS, PROJECT_TYPE, PROPERTY_TYPE, SOURCE_NAMES } from "@/lib/labels";
import { cn, fmtDate, fmtEuro, fmtNumber, fmtSurface } from "@/lib/utils";
import { CrmPanel } from "./crm-panel";

export const metadata = { title: "Opportunité — Building Radar" };

const TL_ICON: Record<string, typeof FileText> = { permit: FileText, permit_status: CalendarClock, transaction: Receipt, dpe: Zap, listing: Home };
const TL_LABEL: Record<string, string> = { permit: "Autorisation d'urbanisme", permit_status: "Changement de statut", transaction: "Vente (DVF)", dpe: "Diagnostic énergétique", listing: "Annonce" };

function Row({ label, children, stacked }: { label: string; children: React.ReactNode; stacked?: boolean }) {
  if (stacked)
    return (
      <div className="py-1">
        <dt className="text-[11px] text-muted">{label}</dt>
        <dd className="break-words text-xs">{children ?? "—"}</dd>
      </div>
    );
  return (
    <div className="grid grid-cols-[150px_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children ?? "—"}</dd>
    </div>
  );
}

export default async function OpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const s = await requireUser();
  const d = await withUser(s.userId, async (tx) => {
    const [o] = await tx<{
      id: string; property_id: string; title: string; score: number; priority: string; category: string; project_type: string; needs: string[];
      estimated_min: number | null; estimated_max: number | null; estimate_basis: string | null; confidence: string; analysis: AnalysisResult;
      ai_summary: string | null; ai_model: string | null; ai_generated_at: string | null; status: string; quote_amount: number | null; outcome: string | null;
      tags: string[]; pinned: boolean; first_detected_at: string; analysis_updated_at: string; is_cancelled: boolean; last_event_date: string | null;
    }[]>`select o.*, o.quote_amount::float8 quote_amount, o.first_detected_at::text, o.analysis_updated_at::text, o.ai_generated_at::text, o.last_event_date::text
           from opportunities o where o.id = ${id}`;
    if (!o) return null;
    const [p] = await tx<{ address: string | null; postal_code: string | null; city: string | null; commune_code: string; parcel_refs: string[]; ban_ids: string[];
      property_type: string | null; surface: number | null; construction_year: number | null; construction_year_source: string | null; location_source: string | null; lon: number | null; lat: number | null; enriched_at: string | null }[]>`
      select address, postal_code, city, commune_code, parcel_refs, ban_ids, property_type, surface::float8 surface, construction_year, construction_year_source,
             location_source, st_x(location) lon, st_y(location) lat, enriched_at::text from properties where id = ${o.property_id}`;
    const permits = await tx`select id, source_id, external_id, authorization_type, status, submission_date::text, decision_date::text, works_start_date::text, completion_date::text,
        description, project_nature, housing_units_created, surface_created::float8, land_area::float8, levels_max, has_pool, has_garage, has_veranda, photovoltaic,
        applicant_name, applicant_siren, applicant_ape, source_updated_month, geocode_label, geocode_score::float8,
        (select coalesce(json_agg(json_build_object('old', h.old_status, 'new', h.new_status, 'at', h.detected_at) order by h.detected_at), '[]') from urban_planning_status_history h where h.record_id = u.id) history
      from urban_planning_records u where property_id = ${o.property_id} order by coalesce(decision_date, submission_date) desc nulls last`;
    const sales = await tx`select id, mutation_id, transaction_date::text, nature, transaction_price::float8, property_type, local_types, built_surface::float8, land_surface::float8, rooms, lots_count, parcel_ref, address
      from real_estate_transactions where property_id = ${o.property_id} order by transaction_date desc`;
    const dpes = await tx`select id, external_id, diagnostic_date::text, energy_label, ghg_label, building_type, construction_year, construction_period, living_area::float8, heating_energy, heating_system, address
      from energy_diagnostics where property_id = ${o.property_id} order by diagnostic_date desc`;
    const listings = await tx`select id, source_id, listing_date::text, listing_price::float8, property_type, surface::float8, rooms, description, detected_keywords, source_url, availability_status
      from real_estate_listings where property_id = ${o.property_id} order by listing_date desc nulls last`;
    const timeline = await tx<{ event_type: string; event_date: string | null; source_id: string; summary: string; detail: string | null }[]>`
      select event_type, event_date::text, source_id, summary, detail from property_timeline where property_id = ${o.property_id} order by event_date desc nulls last limit 60`;
    const notes = await tx`select id, body, created_at::text from crm_notes where opportunity_id = ${id} order by created_at desc`;
    const tasks = await tx`select id, title, due_date::text, remind_at::text, status, completed_at::text from crm_tasks where opportunity_id = ${id} order by status, due_date nulls last`;
    const contacts = await tx`select id, contact_name, contact_information, lawful_basis, data_origin, notes, collected_at::text, erase_after::text from crm_contacts where opportunity_id = ${id} order by collected_at desc`;
    const documents = await tx`select id, file_name, mime_type, size_bytes, created_at::text from crm_documents where opportunity_id = ${id} order by created_at desc`;
    const history = await tx`select action, details, created_at::text from audit_logs where opportunity_id = ${id} order by created_at desc limit 50`;
    const scores = await tx<{ score: number; computed_at: string }[]>`select score, computed_at::text from opportunity_score_history where opportunity_id = ${id} order by computed_at desc limit 10`;
    await tx`update notifications set read_at = now() where opportunity_id = ${id} and read_at is null`;
    return { o, p, permits, sales, dpes, listings, timeline, notes, tasks, contacts, documents, history, scores };
  });
  if (!d) notFound();
  const { o, p } = d;
  const a = o.analysis;
  const cat = CATEGORY[o.category];

  return (
    <div className="space-y-4">
      <Link href="/opportunities" className="inline-flex items-center gap-1 text-xs text-muted hover:text-fg"><ArrowLeft className="size-3.5" /> Opportunités</Link>
      <Card className="p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center">
          <ScoreRing score={o.score} size={72} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight">{o.title}</h1>
              {o.is_cancelled && <Badge className="border-zinc-500/40 text-zinc-300">Annulé</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted">{p.address ?? "Adresse non publiée par la source"}{p.city ? ` — ${p.postal_code ?? ""} ${p.city}` : ""}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <PriorityBadge priority={o.priority} />
              <Badge className={cat?.color}>{cat?.label ?? o.category}</Badge>
              {o.project_type.split(",").filter(Boolean).map((t) => <Badge key={t}>{PROJECT_TYPE[t] ?? t}</Badge>)}
              <Badge title={a.confidenceReasons.join(" · ")}>Confiance : {CONFIDENCE[o.confidence]}</Badge>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {p.lon !== null && <Button asChild variant="outline" size="sm"><Link href={`/map?q=${encodeURIComponent(p.address ?? "")}`}><MapIcon className="size-4" /> Carte</Link></Button>}
            {p.lon !== null && <Button asChild variant="outline" size="sm"><a href={`https://www.geoportail.gouv.fr/carte?c=${p.lon},${p.lat}&z=19&l0=ORTHOIMAGERY.ORTHOPHOTOS::GEOPORTAIL:OGC:WMTS(1)&l1=CADASTRALPARCELS.PARCELLAIRE_EXPRESS::GEOPORTAIL:OGC:WMTS(1)&permalink=yes`} target="_blank" rel="noreferrer"><ExternalLink className="size-4" /> Géoportail</a></Button>}
          </div>
        </div>
        <p className="mt-4 rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
          <Lightbulb className="mr-1 inline size-3.5 text-accent" /> <span className="text-fg">Action recommandée :</span> {a.recommendedAction}
        </p>
      </Card>

      <div className="grid gap-4 xl:grid-cols-[1fr_400px]">
        <div className="space-y-4">
          {/* Analyse commerciale */}
          <Card>
            <CardHeader><div><CardTitle>Analyse commerciale — Électricité</CardTitle><CardDescription>Score explicable : chaque point provient d&apos;un fait source. Ce score n&apos;est pas une probabilité de signature.</CardDescription></div></CardHeader>
            <CardContent className="grid gap-6 lg:grid-cols-2">
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Pourquoi ce score ({o.score}/100)</p>
                <ul className="space-y-1.5">
                  {a.factors.map((f) => (
                    <li key={f.code} className="flex items-start gap-2 text-sm">
                      <span className={cn("mt-0.5 w-10 shrink-0 text-right font-mono text-xs tabular-nums", f.points >= 0 ? "text-emerald-400" : "text-red-400")}>{f.points > 0 ? "+" : ""}{f.points}</span>
                      <span><span className="font-medium">{f.label}</span>{f.detail && <span className="text-muted"> — {f.detail}</span>}</span>
                    </li>
                  ))}
                </ul>
                {d.scores.length > 1 && <p className="mt-3 text-[11px] text-muted">Historique : {d.scores.map((x) => `${x.score} (${fmtDate(x.computed_at)})`).join(" ← ")}</p>}
              </div>
              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Besoins électriques potentiels</p>
                  <div className="flex flex-wrap gap-1.5">{o.needs.map((n) => <Badge key={n} className="whitespace-normal text-left text-fg/90">{n}</Badge>)}</div>
                  <p className="mt-2 text-[11px] text-muted">Hypothèses déduites du type de projet ; l&apos;installation existante n&apos;a pas été inspectée.</p>
                </div>
                <div>
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Estimation indicative</p>
                  {o.estimated_min ? (
                    <>
                      <p className="text-lg font-semibold tabular-nums">{fmtEuro(o.estimated_min)} – {fmtEuro(o.estimated_max)} <span className="text-xs font-normal text-muted">HT</span></p>
                      <p className="text-[11px] text-muted">{o.estimate_basis} — ordre de grandeur non contractuel, à confirmer par une visite.</p>
                    </>
                  ) : <p className="text-sm text-muted">Données insuffisantes pour estimer (surface ou nature du projet inconnue).</p>}
                </div>
              </div>
              <div>
                <p className="mb-2 flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-muted"><BadgeCheck className="size-3.5 text-emerald-400" /> Faits vérifiés</p>
                <dl className="divide-y divide-border">
                  {a.verifiedFacts.map((f, i) => (
                    <div key={i} className="flex justify-between gap-3 py-1.5 text-sm">
                      <dt className="text-muted">{f.label}</dt>
                      <dd className="text-right">{f.value} <span className="block text-[10px] text-muted">{SOURCE_NAMES[f.sourceId] ?? f.sourceId}{f.date ? ` · ${fmtDate(f.date)}` : ""}</span></dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div>
                <p className="mb-2 flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-muted"><CircleHelp className="size-3.5 text-amber-400" /> Informations inconnues</p>
                <ul className="list-inside list-disc space-y-1 text-sm text-muted">{a.unknowns.map((u) => <li key={u}>{u}</li>)}</ul>
              </div>
              {o.ai_summary && (
                <div className="rounded-lg border border-accent/30 bg-accent/5 p-3 lg:col-span-2">
                  <p className="mb-1 flex items-center gap-1 text-xs font-medium text-accent"><Bot className="size-3.5" /> Synthèse générée par IA ({o.ai_model}, {fmtDate(o.ai_generated_at)})</p>
                  <p className="whitespace-pre-line text-sm">{o.ai_summary}</p>
                  <p className="mt-2 text-[10px] text-muted">Rédigée uniquement à partir des faits ci-dessus ; à vérifier avant toute utilisation.</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Informations générales */}
          <Card>
            <CardHeader><CardTitle>Informations générales</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid md:grid-cols-2 md:gap-x-8">
                <Row label="Adresse">{p.address}</Row>
                <Row label="Commune">{p.city} ({p.commune_code})</Row>
                <Row label="Parcelle(s)">{p.parcel_refs.length ? p.parcel_refs.join(", ") : null}</Row>
                <Row label="Type de bien">{p.property_type ? PROPERTY_TYPE[p.property_type] : null}</Row>
                <Row label="Surface">{p.surface ? fmtSurface(p.surface) : null}</Row>
                <Row label="Année de construction">{p.construction_year ? `${p.construction_year} (${p.construction_year_source ?? "source"})` : null}</Row>
                <Row label="Localisation">{p.lat !== null ? `${p.lat.toFixed(5)}, ${p.lon!.toFixed(5)} (${p.location_source ?? "?"})` : "Non localisé"}</Row>
                <Row label="Identifiant BAN">{p.ban_ids[0] ?? null}</Row>
                <Row label="Détectée le">{fmtDate(o.first_detected_at)}</Row>
                <Row label="Analyse mise à jour">{fmtDate(o.analysis_updated_at)}</Row>
              </dl>
            </CardContent>
          </Card>

          {/* Administratif */}
          <Card>
            <CardHeader><div><CardTitle>Informations administratives</CardTitle><CardDescription>Source : Sitadel (SDES) — seules les autorisations délivrées sont publiées ; demandeurs nommés uniquement s&apos;il s&apos;agit de personnes morales.</CardDescription></div></CardHeader>
            <CardContent className="space-y-3">
              {d.permits.length === 0 && <p className="text-sm text-muted">Aucune autorisation d&apos;urbanisme rattachée à ce bien.</p>}
              {d.permits.map((u) => (
                <div key={u.id} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className="text-fg">{AUTH_TYPE[u.authorization_type] ?? u.authorization_type}</Badge>
                    <span className="font-mono text-xs">{u.external_id}</span>
                    <Badge className={u.status === "cancelled" ? "text-zinc-400" : "text-emerald-300"}>{PERMIT_STATUS[u.status] ?? u.status}</Badge>
                  </div>
                  {u.description && <p className="mt-2 text-sm">{u.description}</p>}
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 sm:grid-cols-3 lg:grid-cols-5">
                    <Row stacked label="Dépôt">{fmtDate(u.submission_date)}</Row>
                    <Row stacked label="Autorisation">{fmtDate(u.decision_date)}</Row>
                    <Row stacked label="Ouverture chantier">{fmtDate(u.works_start_date)}</Row>
                    <Row stacked label="Achèvement">{fmtDate(u.completion_date)}</Row>
                    <Row stacked label="Logements créés">{u.housing_units_created ?? null}</Row>
                    <Row stacked label="Surface créée">{u.surface_created ? fmtSurface(u.surface_created) : null}</Row>
                    <Row stacked label="Terrain">{u.land_area ? fmtSurface(u.land_area) : null}</Row>
                    <Row stacked label="Niveaux">{u.levels_max ?? null}</Row>
                    <Row stacked label="Demandeur">{u.applicant_name ? `${u.applicant_name}${u.applicant_siren ? ` (SIREN ${u.applicant_siren})` : ""}` : "Particulier (non publié)"}</Row>
                  </dl>
                  {[u.has_pool && "Piscine", u.has_garage && "Garage", u.has_veranda && "Véranda", u.photovoltaic && "Photovoltaïque"].filter(Boolean).length > 0 && (
                    <p className="mt-1 text-xs text-muted">Équipements déclarés : {[u.has_pool && "piscine", u.has_garage && "garage", u.has_veranda && "véranda", u.photovoltaic && "photovoltaïque"].filter(Boolean).join(", ")}</p>
                  )}
                  {(u.history as { old: string; new: string; at: string }[]).filter((h) => h.old).map((h, i) => (
                    <p key={i} className="mt-1 text-xs text-amber-300">Statut modifié le {fmtDate(h.at)} : {PERMIT_STATUS[h.old]} → {PERMIT_STATUS[h.new]}</p>
                  ))}
                  <p className="mt-2 text-[10px] text-muted">Données Sitadel, millésime {u.source_updated_month ?? "—"}{u.geocode_label ? ` · géocodé « ${u.geocode_label} » (score ${fmtNumber(u.geocode_score, 2)})` : ""}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Immobilier */}
          <Card>
            <CardHeader><div><CardTitle>Informations immobilières</CardTitle><CardDescription>DVF (DGFiP), DPE (ADEME), annonces de sources autorisées</CardDescription></div></CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Ventes</p>
                {d.sales.length === 0 ? <p className="text-sm text-muted">Aucune vente publiée dans DVF pour ce bien sur la période collectée.</p> : (
                  <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted"><tr><th className="py-1 pr-3 font-normal">Date</th><th className="pr-3 font-normal">Nature</th><th className="pr-3 font-normal">Bien</th><th className="pr-3 font-normal">Surface</th><th className="pr-3 font-normal">Terrain</th><th className="font-normal">Valeur foncière</th></tr></thead>
                    <tbody>{d.sales.map((t) => (
                      <tr key={t.id} className="border-t border-border">
                        <td className="py-1.5 pr-3">{fmtDate(t.transaction_date)}</td><td className="pr-3">{t.nature}</td>
                        <td className="pr-3">{t.property_type ?? (t.local_types as string[]).join(", ") ?? "—"}{t.lots_count > 1 ? ` (${t.lots_count} lots)` : ""}</td>
                        <td className="pr-3">{t.built_surface ? fmtSurface(t.built_surface) : "—"}</td><td className="pr-3">{t.land_surface ? fmtSurface(t.land_surface) : "—"}</td>
                        <td className="tabular-nums">{fmtEuro(t.transaction_price)}</td>
                      </tr>))}</tbody>
                  </table><p className="mt-1 text-[10px] text-muted">La valeur foncière peut couvrir plusieurs lots ou parcelles d&apos;une même mutation.</p></div>
                )}
              </div>
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Diagnostics de performance énergétique</p>
                {d.dpes.length === 0 ? <p className="text-sm text-muted">Aucun DPE rattaché.</p> : d.dpes.map((x) => (
                  <p key={x.id} className="text-sm">DPE <b>{x.energy_label ?? "?"}</b> / GES {x.ghg_label ?? "?"} — {fmtDate(x.diagnostic_date)} — {x.building_type ?? ""}{x.living_area ? `, ${fmtSurface(x.living_area)}` : ""}{x.construction_year ? `, construit en ${x.construction_year}` : x.construction_period ? `, période ${x.construction_period}` : ""}{x.heating_energy ? ` — chauffage : ${x.heating_energy}` : ""} <span className="text-[10px] text-muted">n° {x.external_id}</span></p>
                ))}
              </div>
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Annonces</p>
                {d.listings.length === 0 ? <p className="text-sm text-muted">Aucune annonce. Les portails ne sont pas collectés automatiquement (pas de scraping) : importez un flux dont vous détenez les droits depuis la page Sources.</p> : d.listings.map((l) => (
                  <div key={l.id} className="rounded-lg border border-border p-3 text-sm">
                    <p>{fmtDate(l.listing_date)} — {fmtEuro(l.listing_price)} — {l.property_type} {l.surface ? fmtSurface(l.surface) : ""} <Badge>{l.availability_status}</Badge></p>
                    {(l.detected_keywords as string[]).length > 0 && <p className="mt-1 text-xs text-muted">Mots-clés détectés : {(l.detected_keywords as string[]).join(", ")}</p>}
                    {l.source_url && <a href={l.source_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-accent">Voir l&apos;annonce <ExternalLink className="size-3" /></a>}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Chronologie */}
          <Card>
            <CardHeader><div><CardTitle>Chronologie du bien</CardTitle><CardDescription>Tous les événements sources rattachés à ce bien</CardDescription></div></CardHeader>
            <CardContent>
              <ol className="relative ml-2 border-l border-border">
                {d.timeline.map((e, i) => {
                  const Icon = TL_ICON[e.event_type] ?? FileText;
                  return (
                    <li key={i} className="mb-4 ml-5">
                      <span className="absolute -left-3 flex size-6 items-center justify-center rounded-full border border-border bg-surface"><Icon className="size-3 text-accent" /></span>
                      <p className="text-xs text-muted">{fmtDate(e.event_date)} · {TL_LABEL[e.event_type]} · {SOURCE_NAMES[e.source_id] ?? e.source_id}</p>
                      <p className="text-sm">{e.summary}{e.detail && e.event_type === "permit_status" ? ` (${e.detail})` : e.detail && e.event_type === "permit" ? ` — ${PERMIT_STATUS[e.detail] ?? e.detail}` : ""}</p>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
          <p className="flex items-start gap-1 text-[11px] text-muted"><AlertTriangle className="mt-0.5 size-3 shrink-0" /> Les données publiques ne permettent pas d&apos;affirmer qu&apos;une personne a besoin de travaux ou souhaite être contactée. Toute prise de contact doit respecter le RGPD et les règles de démarchage (Bloctel, opposition).</p>
        </div>

        <CrmPanel
          opportunityId={o.id}
          initial={{ status: o.status, quoteAmount: o.quote_amount, tags: o.tags, pinned: o.pinned, outcome: o.outcome }}
          notes={d.notes as never} tasks={d.tasks as never} contacts={d.contacts as never} documents={d.documents as never} history={d.history as never}
        />
      </div>
    </div>
  );
}

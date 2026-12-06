"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Bell, Loader2, MapPin, Plus, RefreshCw, Settings2, Trash2, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, inputClass } from "@/components/ui/input";
import { StateMessage } from "@/components/ui/states";
import { AddressSearch, type AddressHit } from "@/components/map/address-search";
import { RUN_STATUS } from "@/lib/labels";
import { cn, fmtNumber, fmtRelative } from "@/lib/utils";

const ZoneMap = dynamic(() => import("@/components/map/zone-map").then((m) => m.ZoneMap), { ssr: false });

export interface SectorView {
  id: string; name: string; mode: string; commune_codes: string[]; department_code: string | null; postal_codes: string[]; center_label: string | null; radius_m: number | null;
  alert_config: { enabled: boolean; minScore: number; events: string[] }; filters: Record<string, number>; auto_sync: boolean; last_sync_at: string | null;
  commune_names: string[]; opportunities: number; priority: number; last_run: { id: string; status: string; queued_at: string; finished_at: string | null; error: string | null } | null;
}

const MODES = [
  { key: "communes", label: "Communes" }, { key: "postal_codes", label: "Codes postaux" }, { key: "department", label: "Département" },
  { key: "radius", label: "Rayon autour d'une adresse" }, { key: "polygon", label: "Zone dessinée" },
] as const;
const EVENTS: [string, string][] = [
  ["high_score", "Opportunité à fort score"], ["new_opportunity", "Nouvelle opportunité"], ["new_permit", "Nouveau permis de construire"], ["new_dp", "Nouvelle déclaration préalable"],
  ["new_construction", "Nouveau projet de construction"], ["new_sale", "Nouvelle vente"], ["multi_units", "Projet de plusieurs logements"], ["status_change", "Changement de statut d'un dossier"], ["score_up", "Opportunité passée en priorité très élevée"],
];
const DEFAULT_ALERTS = { enabled: true, minScore: 60, events: ["new_opportunity", "high_score", "new_permit", "new_sale", "multi_units"] };

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`);
  return data;
}

function RunBadge({ run }: { run: SectorView["last_run"] }) {
  if (!run) return <Badge>Jamais synchronisé</Badge>;
  const st = RUN_STATUS[run.status];
  return <Badge className={st?.color}>{(run.status === "running" || run.status === "queued") && <Loader2 className="size-3 animate-spin" />}{st?.label ?? run.status}</Badge>;
}

export function SectorsManager({ sectors }: { sectors: SectorView[] }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<SectorView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [progress, setProgress] = useState<Record<string, string>>({});
  const active = sectors.filter((s) => s.last_run && ["queued", "running"].includes(s.last_run.status));

  // Suivi des synchronisations en cours
  const activeKey = active.map((s) => s.last_run!.id).join(",");
  useEffect(() => {
    if (!activeKey) return;
    const t = setInterval(async () => {
      let done = false;
      for (const s of active) {
        try {
          const r = await api(`/api/runs/${s.last_run!.id}`, "GET");
          const steps = r.steps as { message: string }[];
          setProgress((p) => ({ ...p, [s.id]: steps.at(-1)?.message ?? "En file d'attente…" }));
          if (!["queued", "running"].includes(r.status)) done = true;
        } catch { /* réseau : on réessaie au prochain tick */ }
      }
      if (done) router.refresh();
    }, 3000);
    return () => clearInterval(t);
  }, [activeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = (fn: () => Promise<unknown>) => { setError(null); start(async () => { try { await fn(); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Erreur"); } }); };

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        {error ? <p className="rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p> : <span />}
        <Button onClick={() => setCreating(true)}><Plus className="size-4" /> Nouveau secteur</Button>
      </div>
      {sectors.length === 0 && (
        <StateMessage kind="nodata" title="Aucun secteur" action={<Button onClick={() => setCreating(true)}>Créer un secteur</Button>}>
          Exemple : « Montpellier Nord » avec Saint-Mathieu-de-Tréviers, Saint-Gély-du-Fesc, Assas, Clapiers, Prades-le-Lez, Jacou, Teyran et Castelnau-le-Lez.
        </StateMessage>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {sectors.map((s) => (
          <Card key={s.id} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-semibold">{s.name}</h3>
                <p className="mt-0.5 text-xs text-muted">
                  {MODES.find((m) => m.key === s.mode)?.label}
                  {s.mode === "radius" && s.radius_m ? ` — ${s.radius_m / 1000} km autour de ${s.center_label ?? "l'adresse"}` : ""}
                  {s.mode === "department" ? ` ${s.department_code}` : ""}{s.mode === "postal_codes" ? ` ${s.postal_codes.join(", ")}` : ""} · {s.commune_codes.length} commune(s)
                </p>
              </div>
              <RunBadge run={s.last_run} />
            </div>
            <p className="mt-3 line-clamp-2 text-xs text-muted"><MapPin className="mr-1 inline size-3" />{s.commune_names.join(", ")}</p>
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-lg bg-surface-2 py-2"><p className="text-lg font-semibold tabular-nums">{fmtNumber(s.opportunities)}</p><p className="text-[11px] text-muted">opportunités</p></div>
              <div className="rounded-lg bg-surface-2 py-2"><p className="text-lg font-semibold tabular-nums">{fmtNumber(s.priority)}</p><p className="text-[11px] text-muted">score ≥ 60</p></div>
              <div className="rounded-lg bg-surface-2 py-2"><p className="text-sm font-medium">{s.last_sync_at ? fmtRelative(s.last_sync_at) : "—"}</p><p className="text-[11px] text-muted">dernière synchro</p></div>
            </div>
            {progress[s.id] && s.last_run && ["queued", "running"].includes(s.last_run.status) && <p className="mt-3 truncate text-xs text-blue-300"><Loader2 className="mr-1 inline size-3 animate-spin" />{progress[s.id]}</p>}
            {s.last_run?.status === "failed" && <p className="mt-3 text-xs text-red-300">Échec : {s.last_run.error} — <Link href="/history" className="underline">voir le journal</Link></p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={pending || active.some((a) => a.id === s.id)} onClick={() => act(() => api(`/api/sectors/${s.id}/sync`, "POST"))}><RefreshCw className="size-4" /> Synchroniser</Button>
              <Button size="sm" variant="outline" asChild><Link href={`/opportunities?sector=${s.id}`}>Opportunités</Link></Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(s)}><Settings2 className="size-4" /> Alertes et réglages</Button>
              <Button size="sm" variant="ghost" className="ml-auto hover:text-red-400" onClick={() => confirm(`Supprimer le secteur « ${s.name} » ? Les opportunités sans suivi CRM seront retirées.`) && act(() => api(`/api/sectors/${s.id}`, "DELETE"))}><Trash2 className="size-4" /></Button>
            </div>
            <p className="mt-3 text-[11px] text-muted"><Bell className="mr-1 inline size-3" />{s.alert_config.enabled ? `Alertes actives dès un score de ${s.alert_config.minScore}` : "Alertes désactivées"} · {s.auto_sync ? "synchronisation automatique quotidienne" : "synchronisation manuelle uniquement"}</p>
          </Card>
        ))}
      </div>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent title="Nouveau secteur" description="La zone est convertie en liste de communes interrogées auprès des sources publiques." className="max-w-2xl">
          <CreateSector onDone={() => { setCreating(false); router.refresh(); }} />
        </DialogContent>
      </Dialog>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={`Réglages — ${editing.name}`} className="max-w-xl">
            <EditSector sector={editing} onDone={() => { setEditing(null); router.refresh(); }} />
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function AlertEditor({ value, onChange }: { value: typeof DEFAULT_ALERTS; onChange: (v: typeof DEFAULT_ALERTS) => void }) {
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.enabled} onChange={(e) => onChange({ ...value, enabled: e.target.checked })} className="accent-[var(--accent)]" /> Alertes activées</label>
      <Field label="Score minimum pour alerter">
        <select className={inputClass} value={value.minScore} onChange={(e) => onChange({ ...value, minScore: Number(e.target.value) })}>
          {[40, 50, 60, 70, 80].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </Field>
      <div className="grid gap-1 sm:grid-cols-2">
        {EVENTS.map(([k, l]) => (
          <label key={k} className="flex items-center gap-2 text-xs">
            <input type="checkbox" className="accent-[var(--accent)]" checked={value.events.includes(k)} onChange={(e) => onChange({ ...value, events: e.target.checked ? [...value.events, k] : value.events.filter((x) => x !== k) })} /> {l}
          </label>
        ))}
      </div>
    </div>
  );
}

function CreateSector({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [mode, setMode] = useState<(typeof MODES)[number]["key"]>("communes");
  const [communes, setCommunes] = useState<{ code: string; name: string; postal_codes: string[] }[]>([]);
  const [cq, setCq] = useState("");
  const [hits, setHits] = useState<{ code: string; name: string; postal_codes: string[]; dep_code: string }[]>([]);
  const [postal, setPostal] = useState("");
  const [dep, setDep] = useState("");
  const [center, setCenter] = useState<AddressHit | null>(null);
  const [km, setKm] = useState(10);
  const [polygon, setPolygon] = useState<GeoJSON.Polygon | null>(null);
  const [alerts, setAlerts] = useState(DEFAULT_ALERTS);
  const [lookback, setLookback] = useState(36);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    clearTimeout(timer.current);
    if (cq.trim().length < 2) return setHits([]);
    timer.current = setTimeout(async () => { try { setHits(await api(`/api/communes/search?q=${encodeURIComponent(cq)}`, "GET")); } catch { setHits([]); } }, 250);
  }, [cq]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const zone =
      mode === "communes" ? { mode, communeCodes: communes.map((c) => c.code) }
      : mode === "postal_codes" ? { mode, postalCodes: postal.split(/[\s,;]+/).filter(Boolean) }
      : mode === "department" ? { mode, departmentCode: dep.trim().toUpperCase() }
      : mode === "radius" ? { mode, center: center ? { lon: center.lon, lat: center.lat, label: center.label } : null, radiusKm: km }
      : { mode, polygon };
    if ((mode === "radius" && !center) || (mode === "polygon" && !polygon) || (mode === "communes" && !communes.length)) return setError("Zone incomplète.");
    setBusy(true);
    try {
      await api("/api/sectors", "POST", { name, zone, alertConfig: alerts, filters: { permitsLookbackMonths: lookback }, autoSync: true, syncNow: true });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Nom du secteur"><Input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Montpellier Nord" /></Field>
      <div className="flex flex-wrap gap-1.5">
        {MODES.map((m) => <button type="button" key={m.key} onClick={() => setMode(m.key)} className={cn("rounded-md border px-2.5 py-1 text-xs", mode === m.key ? "border-accent bg-accent/10 text-fg" : "border-border text-muted")}>{m.label}</button>)}
      </div>
      {mode === "communes" && (
        <div className="space-y-2">
          <div className="relative">
            <Input placeholder="Nom de commune, code INSEE ou code postal" value={cq} onChange={(e) => setCq(e.target.value)} />
            {hits.length > 0 && (
              <div className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-border bg-surface shadow-xl">
                {hits.map((h) => (
                  <button type="button" key={h.code} className="block w-full px-3 py-1.5 text-left text-sm hover:bg-surface-2"
                    onClick={() => { if (!communes.some((c) => c.code === h.code)) setCommunes([...communes, h]); setCq(""); setHits([]); }}>
                    {h.name} <span className="text-xs text-muted">{h.postal_codes.join(", ")} · {h.dep_code}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {communes.map((c) => <Badge key={c.code} className="text-fg">{c.name}<button type="button" onClick={() => setCommunes(communes.filter((x) => x.code !== c.code))}><X className="size-3" /></button></Badge>)}
          </div>
        </div>
      )}
      {mode === "postal_codes" && <Field label="Codes postaux" hint="Séparés par des virgules"><Input value={postal} onChange={(e) => setPostal(e.target.value)} placeholder="34980, 34270" /></Field>}
      {mode === "department" && <Field label="Code du département" hint="Limité à 120 communes par secteur (quotas des API publiques)"><Input value={dep} onChange={(e) => setDep(e.target.value)} placeholder="34" maxLength={3} /></Field>}
      {(mode === "radius" || mode === "polygon") && (
        <div className="space-y-2">
          {mode === "radius" && (
            <div className="flex gap-2">
              <AddressSearch className="flex-1" onSelect={setCenter} placeholder="Adresse du centre (ex. votre entreprise)" />
              <select className={cn(inputClass, "w-24")} value={km} onChange={(e) => setKm(Number(e.target.value))} aria-label="Rayon">
                {[2, 5, 10, 15, 20, 30, 40, 50].map((k) => <option key={k} value={k}>{k} km</option>)}
              </select>
            </div>
          )}
          <ZoneMap mode={mode} center={center} radiusKm={km} onPolygon={setPolygon} />
        </div>
      )}
      <Field label="Historique des autorisations à collecter">
        <select className={inputClass} value={lookback} onChange={(e) => setLookback(Number(e.target.value))}>
          {[12, 24, 36, 48].map((m) => <option key={m} value={m}>{m} mois</option>)}
        </select>
      </Field>
      <AlertEditor value={alerts} onChange={setAlerts} />
      {error && <p className="rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="submit" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />} Créer et synchroniser</Button>
      </div>
    </form>
  );
}

function EditSector({ sector, onDone }: { sector: SectorView; onDone: () => void }) {
  const [name, setName] = useState(sector.name);
  const [alerts, setAlerts] = useState({ ...DEFAULT_ALERTS, ...sector.alert_config });
  const [autoSync, setAutoSync] = useState(sector.auto_sync);
  const [lookback, setLookback] = useState(sector.filters.permitsLookbackMonths ?? 36);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError(null);
      try { await api(`/api/sectors/${sector.id}`, "PATCH", { name, alertConfig: alerts, autoSync, filters: { ...sector.filters, permitsLookbackMonths: lookback } }); onDone(); }
      catch (err) { setError(err instanceof Error ? err.message : "Erreur"); } finally { setBusy(false); }
    }}>
      <Field label="Nom"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={autoSync} onChange={(e) => setAutoSync(e.target.checked)} className="accent-[var(--accent)]" /> Synchronisation automatique quotidienne (5 h)</label>
      <Field label="Historique des autorisations">
        <select className={inputClass} value={lookback} onChange={(e) => setLookback(Number(e.target.value))}>{[12, 24, 36, 48].map((m) => <option key={m} value={m}>{m} mois</option>)}</select>
      </Field>
      <AlertEditor value={alerts} onChange={setAlerts} />
      {error && <p className="rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
      <div className="flex justify-end"><Button type="submit" disabled={busy}>Enregistrer</Button></div>
    </form>
  );
}

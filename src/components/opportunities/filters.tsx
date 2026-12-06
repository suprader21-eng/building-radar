"use client";
/** Filtres combinables des opportunités, synchronisés avec l'URL (partagés entre liste et carte). */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ChevronDown, Loader2, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/input";
import { CATEGORY, CRM_STATUS, PERMIT_STATUS, PRIORITY, PROJECT_TYPE, PROPERTY_TYPE } from "@/lib/labels";
import { cn } from "@/lib/utils";

const PERIODS = [["", "Toute période"], ["1d", "24 h"], ["7d", "7 jours"], ["30d", "30 jours"], ["3m", "3 mois"], ["6m", "6 mois"], ["12m", "12 mois"], ["custom", "Personnalisée"]];
const SURFACES = [["", "Toute surface"], ["lt50", "< 50 m²"], ["50-100", "50–100 m²"], ["100-200", "100–200 m²"], ["gt200", "> 200 m²"]];
const ADMIN = ["authorized", "started", "completed", "cancelled", "unknown"];

function Multi({ label, name, options, sp, set }: { label: string; name: string; options: [string, string][]; sp: URLSearchParams; set: (k: string, v: string) => void }) {
  const current = (sp.get(name) ?? "").split(",").filter(Boolean);
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} onBlur={(e) => !e.currentTarget.parentElement?.contains(e.relatedTarget) && setOpen(false)}
        className={cn(inputClass, "w-auto min-w-36 items-center justify-between gap-2", current.length && "border-accent/60")}>
        <span className="truncate">{label}{current.length ? ` (${current.length})` : ""}</span><ChevronDown className="size-3.5 text-muted" />
      </button>
      {open && (
        <div className="absolute z-40 mt-1 max-h-72 w-60 overflow-auto rounded-lg border border-border bg-surface p-1 shadow-xl" onMouseDown={(e) => e.preventDefault()}>
          {options.map(([k, l]) => {
            const on = current.includes(k);
            return (
              <label key={k} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2">
                <input type="checkbox" checked={on} className="accent-[var(--accent)]"
                  onChange={() => set(name, (on ? current.filter((c) => c !== k) : [...current, k]).join(","))} />
                {l}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function OpportunityFilters({ sectors, showSort = true }: { sectors: { id: string; name: string }[]; showSort?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [advanced, setAdvanced] = useState(() => ["ptype", "project", "admin", "surface", "crm", "postal", "commune", "dep", "cancelled"].some((k) => params.get(k)));
  const sp = new URLSearchParams(params.toString());

  function set(k: string, v: string) {
    const n = new URLSearchParams(params.toString());
    if (v) n.set(k, v); else n.delete(k);
    n.delete("page");
    start(() => router.replace(`${pathname}?${n}`, { scroll: false }));
  }
  useEffect(() => {
    const t = setTimeout(() => { if ((params.get("q") ?? "") !== q) set("q", q.trim()); }, 400);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const sel = (name: string, options: string[][], label: string) => (
    <select aria-label={label} value={sp.get(name) ?? ""} onChange={(e) => set(name, e.target.value)} className={cn(inputClass, "w-auto", sp.get(name) && "border-accent/60")}>
      {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Adresse, commune, mot-clé (piscine, logements, SCI…)" className={cn(inputClass, "pl-8")} aria-label="Recherche" />
        </div>
        {sectors.length > 1 && sel("sector", [["", "Tous les secteurs"], ...sectors.map((s) => [s.id, s.name])], "Secteur")}
        <Multi label="Priorité" name="priority" sp={sp} set={set} options={Object.entries(PRIORITY).map(([k, v]) => [k, v.short])} />
        <Multi label="Catégorie" name="category" sp={sp} set={set} options={Object.entries(CATEGORY).map(([k, v]) => [k, v.label])} />
        {sel("period", PERIODS, "Période")}
        {sp.get("period") === "custom" && (
          <>
            <input type="date" aria-label="Du" value={sp.get("from") ?? ""} onChange={(e) => set("from", e.target.value)} className={cn(inputClass, "w-auto")} />
            <input type="date" aria-label="Au" value={sp.get("to") ?? ""} onChange={(e) => set("to", e.target.value)} className={cn(inputClass, "w-auto")} />
          </>
        )}
        {showSort && sel("sort", [["", "Tri : score"], ["recent", "Tri : événement récent"], ["detected", "Tri : détection récente"], ["estimate", "Tri : estimation"]], "Tri")}
        <Button variant="ghost" size="sm" onClick={() => setAdvanced(!advanced)}><SlidersHorizontal className="size-4" /> Plus de filtres</Button>
        {params.toString() && <Button variant="ghost" size="sm" onClick={() => { setQ(""); start(() => router.replace(pathname)); }}><RotateCcw className="size-4" /> Réinitialiser</Button>}
        {pending && <Loader2 className="size-4 animate-spin text-muted" />}
      </div>
      {advanced && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-2">
          <Multi label="Type de bien" name="ptype" sp={sp} set={set} options={Object.entries(PROPERTY_TYPE)} />
          <Multi label="Type de projet" name="project" sp={sp} set={set} options={Object.entries(PROJECT_TYPE)} />
          <Multi label="Statut administratif" name="admin" sp={sp} set={set} options={ADMIN.map((k) => [k, k === "unknown" ? "Sans autorisation connue" : PERMIT_STATUS[k]])} />
          <Multi label="Statut CRM" name="crm" sp={sp} set={set} options={CRM_STATUS.map((s) => [s.key, s.label])} />
          {sel("surface", SURFACES, "Surface")}
          {sel("minScore", [["", "Score minimum"], ["40", "≥ 40"], ["60", "≥ 60"], ["80", "≥ 80"]], "Score minimum")}
          <input placeholder="Code postal" defaultValue={sp.get("postal") ?? ""} maxLength={5} onBlur={(e) => set("postal", e.target.value.trim())} className={cn(inputClass, "w-28")} aria-label="Code postal" />
          <input placeholder="Code INSEE" defaultValue={sp.get("commune") ?? ""} maxLength={5} onBlur={(e) => set("commune", e.target.value.trim())} className={cn(inputClass, "w-28")} aria-label="Code INSEE" />
          <input placeholder="Département" defaultValue={sp.get("dep") ?? ""} maxLength={3} onBlur={(e) => set("dep", e.target.value.trim())} className={cn(inputClass, "w-28")} aria-label="Département" />
          <label className="flex items-center gap-2 px-2 text-sm text-muted">
            <input type="checkbox" checked={sp.get("cancelled") === "1"} onChange={(e) => set("cancelled", e.target.checked ? "1" : "")} className="accent-[var(--accent)]" /> Inclure annulés
          </label>
        </div>
      )}
    </div>
  );
}

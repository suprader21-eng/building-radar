"use client";
import { useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, fmtEuro } from "@/lib/utils";

const RATIO_LABELS: Record<string, string> = {
  new_house_m2: "Maison neuve (€/m²)", collective_unit: "Logement collectif (€/logement)", extension_m2: "Extension (€/m²)", commercial_m2: "Local professionnel (€/m²)",
  renovation_full_m2: "Rénovation complète (€/m²)", renovation_partial: "Rénovation partielle (forfait)", pool: "Piscine (forfait)", garage: "Garage (forfait)",
  veranda: "Véranda (forfait)", small_works: "Petits travaux (forfait)",
};

export function WeightsEditor({ factors, minScore, ratios, overrides }: {
  factors: { code: string; label: string; points: number }[]; minScore: number; ratios: Record<string, [number, number]>;
  overrides: { weights?: Record<string, number>; minScore?: number; ratios?: Record<string, [number, number]> };
}) {
  const [weights, setWeights] = useState<Record<string, number>>(() => Object.fromEntries(factors.map((f) => [f.code, overrides.weights?.[f.code] ?? f.points])));
  const [min, setMin] = useState(overrides.minScore ?? minScore);
  const [r, setR] = useState<Record<string, [number, number]>>(() => ({ ...ratios, ...(overrides.ratios ?? {}) }));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const defaults = Object.fromEntries(factors.map((f) => [f.code, f.points]));

  async function save(reset = false) {
    setBusy(true); setMsg(null);
    const changed = Object.fromEntries(Object.entries(weights).filter(([k, v]) => v !== defaults[k]));
    const changedRatios = Object.fromEntries(Object.entries(r).filter(([k, v]) => v[0] !== ratios[k]?.[0] || v[1] !== ratios[k]?.[1]));
    const payload = reset ? null : { weights: changed, minScore: min !== minScore ? min : undefined, ratios: Object.keys(changedRatios).length ? changedRatios : undefined };
    const res = await fetch("/api/settings/scoring", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: data.error ?? "Erreur" });
    if (reset) { setWeights(defaults); setMin(minScore); setR(ratios); }
    setMsg({ ok: true, text: "Enregistré. Le re-scoring de vos secteurs est en cours (quelques secondes, sans nouvelle collecte)." });
  }

  return (
    <div className="mt-4 space-y-6">
      <div className="grid gap-x-8 gap-y-1 md:grid-cols-2">
        {factors.map((f) => (
          <label key={f.code} className="flex items-center justify-between gap-3 border-b border-border py-1.5 text-sm">
            <span className={cn(weights[f.code] !== f.points && "text-accent")}>{f.label}</span>
            <Input type="number" min={-100} max={100} step={1} className="w-20 text-right tabular-nums" value={weights[f.code]} onChange={(e) => setWeights({ ...weights, [f.code]: Math.round(Number(e.target.value)) })} />
          </label>
        ))}
      </div>
      <label className="flex max-w-md items-center justify-between gap-3 text-sm">
        <span>Score minimum pour créer une opportunité</span>
        <Input type="number" min={0} max={100} className="w-20 text-right" value={min} onChange={(e) => setMin(Number(e.target.value))} />
      </label>
      <div>
        <p className="mb-2 text-sm font-medium">Ratios d&apos;estimation indicative (fourchette basse / haute, € HT)</p>
        <div className="grid gap-x-8 gap-y-1 md:grid-cols-2">
          {Object.entries(r).map(([k, [lo, hi]]) => (
            <div key={k} className="flex items-center justify-between gap-2 border-b border-border py-1.5 text-sm">
              <span title={`Défaut : ${fmtEuro(ratios[k]?.[0])} – ${fmtEuro(ratios[k]?.[1])}`}>{RATIO_LABELS[k] ?? k}</span>
              <span className="flex gap-1">
                <Input type="number" min={0} className="w-24 text-right" value={lo} onChange={(e) => setR({ ...r, [k]: [Number(e.target.value), hi] })} />
                <Input type="number" min={0} className="w-24 text-right" value={hi} onChange={(e) => setR({ ...r, [k]: [lo, Number(e.target.value)] })} />
              </span>
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted">Le score final est borné entre 0 et 100. Bandes : 80–100 très intéressante, 60–79 intéressante, 40–59 à surveiller, 0–39 faible potentiel. Ce score mesure un potentiel commercial, pas une probabilité de signature.</p>
      {msg && <p className={`rounded-md px-3 py-2 text-xs ${msg.ok ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"}`}>{msg.text}</p>}
      <div className="flex gap-2">
        <Button onClick={() => save()} disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />} Enregistrer et recalculer</Button>
        <Button variant="ghost" onClick={() => save(true)} disabled={busy}><RotateCcw className="size-4" /> Valeurs par défaut</Button>
      </div>
    </div>
  );
}

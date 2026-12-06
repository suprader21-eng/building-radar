"use client";
import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Search } from "lucide-react";
import { inputClass } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface AddressHit { label: string; lon: number; lat: number; type: string; citycode: string | null; score: number }

/** Recherche d'adresse (Géoplateforme IGN) avec suggestions. */
export function AddressSearch({ onSelect, placeholder = "Rechercher une adresse…", className }: { onSelect: (h: AddressHit) => void; placeholder?: string; className?: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<AddressHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    clearTimeout(timer.current);
    if (q.trim().length < 3) { setHits([]); return; }
    timer.current = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Erreur");
        setHits(data);
        setOpen(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Service indisponible");
      } finally {
        setLoading(false);
      }
    }, 300);
  }, [q]);

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => hits.length && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder} className={cn(inputClass, "pl-8")} aria-label="Adresse" />
      {loading && <Loader2 className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted" />}
      {open && (hits.length > 0 || error) && (
        <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-lg border border-border bg-surface shadow-xl">
          {error && <p className="px-3 py-2 text-xs text-red-400">{error}</p>}
          {hits.map((h, i) => (
            <button key={i} type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2"
              onMouseDown={(e) => e.preventDefault()} onClick={() => { onSelect(h); setQ(h.label); setOpen(false); }}>
              <MapPin className="size-3.5 shrink-0 text-muted" /> <span className="truncate">{h.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

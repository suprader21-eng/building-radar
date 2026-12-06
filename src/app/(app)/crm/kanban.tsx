"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CRM_STATUS } from "@/lib/labels";
import { cn, fmtEuro } from "@/lib/utils";

export interface KanbanCard { id: string; title: string; score: number; priority: string; status: string; quote_amount: number | null; tags: string[]; city: string | null; updated_at: string; total: number }

export function Kanban({ cards: initial }: { cards: KanbanCard[] }) {
  const router = useRouter();
  const [cards, setCards] = useState(initial);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function move(id: string, status: string) {
    const prev = cards;
    setCards(cards.map((c) => (c.id === id ? { ...c, status } : c)));
    const res = await fetch(`/api/opportunities/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
    if (!res.ok) { setCards(prev); setError("Impossible de mettre à jour le statut."); } else router.refresh();
  }

  return (
    <>
      {error && <p className="mb-2 text-xs text-red-300">{error}</p>}
      <div className="flex gap-3 overflow-x-auto pb-4">
        {CRM_STATUS.map((s) => {
          const col = cards.filter((c) => c.status === s.key);
          const total = initial.find((c) => c.status === s.key)?.total ?? 0;
          return (
            <div key={s.key} onDragOver={(e) => { e.preventDefault(); setOver(s.key); }} onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData("text/plain"); if (id) void move(id, s.key); }}
              className={cn("flex w-64 shrink-0 flex-col rounded-xl border border-border bg-surface/60 p-2", over === s.key && "border-accent bg-accent/5")}>
              <div className="mb-2 flex items-center gap-2 px-1 text-xs font-medium"><span className={cn("size-2 rounded-full", s.color)} />{s.label}<span className="ml-auto text-muted">{Math.max(total, col.length)}</span></div>
              <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
                {col.map((c) => (
                  <Link key={c.id} href={`/opportunities/${c.id}`} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", c.id)}
                    className="cursor-grab rounded-lg border border-border bg-surface p-2.5 text-xs hover:border-accent/50 active:cursor-grabbing">
                    <div className="flex items-start justify-between gap-2"><p className="line-clamp-2 font-medium">{c.title}</p><span className={cn("shrink-0 rounded px-1 font-mono tabular-nums", c.score >= 80 ? "bg-red-500/15 text-red-300" : c.score >= 60 ? "bg-orange-500/15 text-orange-300" : "bg-surface-2 text-muted")}>{c.score}</span></div>
                    <p className="mt-1 text-muted">{c.city}{c.quote_amount ? ` · ${fmtEuro(c.quote_amount)}` : ""}</p>
                    {c.tags.length > 0 && <p className="mt-1 truncate text-[10px] text-accent">{c.tags.map((t) => `#${t}`).join(" ")}</p>}
                  </Link>
                ))}
                {col.length === 0 && <p className="px-1 py-6 text-center text-[11px] text-muted">Déposez une carte ici</p>}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

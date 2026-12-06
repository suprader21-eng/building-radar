"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn, fmtDate } from "@/lib/utils";

export function TaskList({ tasks }: { tasks: { id: string; title: string; due_date: string | null; opportunity_id: string | null; opp_title: string | null }[] }) {
  const router = useRouter();
  if (!tasks.length) return null;
  const now = Date.now();
  return (
    <Card className="mb-4">
      <CardHeader><CardTitle>Tâches à faire</CardTitle></CardHeader>
      <CardContent className="grid gap-x-6 gap-y-1.5 md:grid-cols-2">
        {tasks.map((t) => (
          <div key={t.id} className="flex items-center gap-2 text-sm">
            <button aria-label="Terminer" className="flex size-4 shrink-0 items-center justify-center rounded border border-border hover:border-emerald-500"
              onClick={async () => { await fetch(`/api/tasks/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "done" }) }); router.refresh(); }}>
              <Check className="size-3 opacity-0 hover:opacity-100" />
            </button>
            <span className="truncate">{t.title}</span>
            {t.opportunity_id && <Link href={`/opportunities/${t.opportunity_id}`} className="truncate text-xs text-muted hover:text-accent">— {t.opp_title}</Link>}
            <span className={cn("ml-auto shrink-0 text-xs", t.due_date && new Date(t.due_date).getTime() < now ? "text-red-400" : "text-muted")}>{t.due_date ? fmtDate(t.due_date) : ""}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

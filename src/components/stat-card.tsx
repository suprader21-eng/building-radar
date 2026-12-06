import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn, fmtNumber } from "@/lib/utils";

export function StatCard({ label, value, icon: Icon, hint, unavailable, accent }: { label: string; value: number | null; icon: LucideIcon; hint?: string; unavailable?: string; accent?: boolean }) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-muted">{label}</p>
        <Icon className={cn("size-4", accent ? "text-accent" : "text-muted")} />
      </div>
      {unavailable ? (
        <p className="mt-2 text-sm text-muted" title={unavailable}>Non disponible</p>
      ) : (
        <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{fmtNumber(value)}</p>
      )}
      {(hint || unavailable) && <p className="mt-1 text-[11px] leading-snug text-muted">{unavailable ?? hint}</p>}
    </Card>
  );
}

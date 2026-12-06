import { cn } from "@/lib/utils";
import { PRIORITY, type PriorityKey } from "@/lib/labels";

export function ScoreRing({ score, size = 44 }: { score: number; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const color = score >= 80 ? "#ef4444" : score >= 60 ? "#f97316" : score >= 40 ? "#38bdf8" : "#71717a";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} title={`Score ${score}/100`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--surface-2)" strokeWidth={4} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={4} fill="none" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} strokeLinecap="round" />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold tabular-nums">{score}</span>
    </div>
  );
}

export function PriorityBadge({ priority, className }: { priority: string; className?: string }) {
  const p = PRIORITY[priority as PriorityKey] ?? PRIORITY.low;
  return <span className={cn("inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium", p.color, className)}>{p.short}</span>;
}

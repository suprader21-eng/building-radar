import * as React from "react";
import { AlertTriangle, DatabaseZap, Inbox, Loader2, PlugZap } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = { empty: Inbox, error: AlertTriangle, unavailable: PlugZap, syncing: Loader2, nodata: DatabaseZap };

/** États d'interface : chargement, aucun résultat, erreur de source, données indisponibles, synchronisation en cours. */
export function StateMessage({ kind = "empty", title, children, action, className }: { kind?: keyof typeof ICONS; title: string; children?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  const Icon = ICONS[kind];
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border px-6 py-12 text-center", className)}>
      <div className={cn("rounded-full p-3", kind === "error" ? "bg-red-500/10 text-red-400" : "bg-surface-2 text-muted")}>
        <Icon className={cn("size-5", kind === "syncing" && "animate-spin")} />
      </div>
      <div className="max-w-md">
        <p className="text-sm font-medium">{title}</p>
        {children && <div className="mt-1 text-xs text-muted">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-surface-2", className)} />;
}

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

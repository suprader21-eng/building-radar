import { Radar } from "lucide-react";

export function AuthShell({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.12),transparent_60%)] px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-center gap-2">
          <div className="rounded-lg bg-accent/15 p-2 text-accent"><Radar className="size-5" /></div>
          <span className="text-lg font-semibold tracking-tight">Building Radar</span>
        </div>
        <div className="space-y-4 rounded-xl border border-border bg-surface p-6 shadow-xl">
          <div>
            <h1 className="text-base font-semibold">{title}</h1>
            {description && <p className="mt-1 text-xs text-muted">{description}</p>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

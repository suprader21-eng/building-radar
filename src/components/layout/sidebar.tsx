"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  Bell, Database, Globe, History, KanbanSquare, LayoutDashboard, ListFilter, LogOut, Map, Menu, Radar, Settings, Wrench, X, Crosshair,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/dashboard", label: "Tableau de bord", icon: LayoutDashboard },
  { href: "/map", label: "Carte", icon: Map },
  { href: "/opportunities", label: "Opportunités", icon: ListFilter },
  { href: "/businesses", label: "Sites web : entreprises", icon: Globe },
  { href: "/crm", label: "CRM", icon: KanbanSquare },
  { href: "/sectors", label: "Mes secteurs", icon: Crosshair },
  { section: "Données" },
  { href: "/sources", label: "Sources de données", icon: Database },
  { href: "/history", label: "Historique des analyses", icon: History },
  { section: "Compte" },
  { href: "/notifications", label: "Notifications", icon: Bell, badge: true },
  { href: "/trades", label: "Métiers", icon: Wrench },
  { href: "/settings", label: "Paramètres", icon: Settings },
] as const;

export function Sidebar({ email, company, unread, trade }: { email: string; company: string | null; unread: number; trade: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const nav = (
    <nav className="flex h-full flex-col gap-1 p-3">
      <Link href="/dashboard" className="mb-4 flex items-center gap-2 px-2 pt-1" onClick={() => setOpen(false)}>
        <div className="rounded-lg bg-accent/15 p-1.5 text-accent"><Radar className="size-4" /></div>
        <div className="leading-tight">
          <div className="text-sm font-semibold tracking-tight">Building Radar</div>
          <div className="text-[10px] uppercase tracking-wider text-muted">{trade}</div>
        </div>
      </Link>
      {NAV.map((item, i) =>
        "section" in item ? (
          <div key={i} className="mt-4 mb-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-muted/70">{item.section}</div>
        ) : (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setOpen(false)}
            className={cn(
              "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
              pathname === item.href || pathname.startsWith(item.href + "/") ? "bg-accent/10 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            <item.icon className={cn("size-4", pathname.startsWith(item.href) && "text-accent")} />
            <span className="flex-1">{item.label}</span>
            {"badge" in item && unread > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white tabular-nums">{unread > 99 ? "99+" : unread}</span>}
          </Link>
        ),
      )}
      <div className="mt-auto rounded-lg border border-border p-3">
        <div className="truncate text-xs font-medium">{company ?? email}</div>
        {company && <div className="truncate text-[11px] text-muted">{email}</div>}
        <button onClick={logout} className="mt-2 flex items-center gap-1.5 text-[11px] text-muted hover:text-fg cursor-pointer">
          <LogOut className="size-3" /> Déconnexion
        </button>
      </div>
    </nav>
  );

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-border bg-surface lg:block">{nav}</aside>
      <div className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-border bg-surface/90 px-4 backdrop-blur lg:hidden">
        <button onClick={() => setOpen(true)} aria-label="Ouvrir le menu" className="text-muted"><Menu className="size-5" /></button>
        <span className="text-sm font-semibold">Building Radar</span>
        <Link href="/notifications" className="ml-auto relative text-muted" aria-label="Notifications">
          <Bell className="size-5" />
          {unread > 0 && <span className="absolute -right-1 -top-1 size-2 rounded-full bg-accent" />}
        </Link>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-border bg-surface animate-fade-in">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-3 text-muted" aria-label="Fermer"><X className="size-4" /></button>
            {nav}
          </aside>
        </div>
      )}
    </>
  );
}

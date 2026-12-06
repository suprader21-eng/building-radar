"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Radar, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const fd = new FormData(e.currentTarget);
    const payload = Object.fromEntries(fd.entries()) as Record<string, unknown>;
    if (mode === "register") payload.acceptTerms = fd.get("acceptTerms") === "on";
    const res = await fetch(`/api/auth/${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    setLoading(false);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "Erreur");
      return;
    }
    const next = params.get("next");
    router.replace(mode === "register" ? "/sectors?welcome=1" : next && next.startsWith("/") ? next : "/dashboard");
    router.refresh();
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.12),transparent_60%)] px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-center gap-2">
          <div className="rounded-lg bg-accent/15 p-2 text-accent"><Radar className="size-5" /></div>
          <span className="text-lg font-semibold tracking-tight">Building Radar</span>
        </div>
        <form onSubmit={onSubmit} className="space-y-4 rounded-xl border border-border bg-surface p-6 shadow-xl">
          <div>
            <h1 className="text-base font-semibold">{mode === "login" ? "Connexion" : "Créer un compte"}</h1>
            <p className="mt-1 text-xs text-muted">{mode === "login" ? "Retrouvez vos chantiers détectés." : "Trouvez des chantiers avant que les clients ne vous contactent."}</p>
          </div>
          {mode === "register" && (
            <>
              <Field label="Nom"><Input name="fullName" autoComplete="name" /></Field>
              <Field label="Entreprise"><Input name="companyName" autoComplete="organization" /></Field>
            </>
          )}
          <Field label="E-mail"><Input name="email" type="email" required autoComplete="email" /></Field>
          <Field label="Mot de passe" hint={mode === "register" ? "10 caractères minimum" : undefined}>
            <Input name="password" type="password" required minLength={mode === "register" ? 10 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"} />
          </Field>
          {mode === "login" && <p className="-mt-2 text-right text-xs"><Link href="/forgot-password" className="text-muted hover:text-accent">Mot de passe oublié ?</Link></p>}
          {mode === "register" && (
            <label className="flex items-start gap-2 text-xs text-muted">
              <input type="checkbox" name="acceptTerms" required className="mt-0.5 accent-blue-500" />
              <span>
                J&apos;accepte les conditions d&apos;utilisation et la <Link href="/legal/privacy" className="text-accent hover:underline" target="_blank">politique de confidentialité</Link>. Je m&apos;engage à respecter le RGPD dans mes actions de prospection.
              </span>
            </label>
          )}
          {error && <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300" role="alert">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading && <Loader2 className="animate-spin" />} {mode === "login" ? "Se connecter" : "Créer mon compte"}
          </Button>
          <p className="text-center text-xs text-muted">
            {mode === "login" ? <>Pas encore de compte ? <Link href="/register" className="text-accent hover:underline">Inscription</Link></> : <>Déjà inscrit ? <Link href="/login" className="text-accent hover:underline">Connexion</Link></>}
          </p>
        </form>
      </div>
    </div>
  );
}

"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { AuthShell } from "../auth-shell";

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  if (!token) return <p className="text-sm text-red-300">Lien incomplet. <Link href="/forgot-password" className="text-accent underline">Refaire une demande</Link></p>;
  if (state === "done")
    return <p className="rounded-md bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">Mot de passe modifié. <Link href="/login" className="underline">Se connecter</Link></p>;
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      if (fd.get("password") !== fd.get("confirm")) return setError("Les deux mots de passe ne correspondent pas.");
      setState("loading"); setError(null);
      const res = await fetch("/api/auth/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password: fd.get("password") }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setState("done"); else { setError(data.error ?? "Erreur"); setState("idle"); }
    }}>
      <Field label="Nouveau mot de passe" hint="10 caractères minimum"><Input name="password" type="password" required minLength={10} autoComplete="new-password" /></Field>
      <Field label="Confirmation"><Input name="confirm" type="password" required minLength={10} autoComplete="new-password" /></Field>
      {error && <p className="rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-300" role="alert">{error}</p>}
      <Button type="submit" className="w-full" disabled={state === "loading"}>{state === "loading" && <Loader2 className="animate-spin" />} Enregistrer</Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthShell title="Nouveau mot de passe" description="Toutes vos autres sessions seront déconnectées.">
      <Suspense><ResetForm /></Suspense>
    </AuthShell>
  );
}

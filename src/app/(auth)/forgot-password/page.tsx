"use client";
import Link from "next/link";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { AuthShell } from "../auth-shell";

export default function ForgotPasswordPage() {
  const [state, setState] = useState<"idle" | "loading" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  return (
    <AuthShell title="Mot de passe oublié" description="Recevez un lien pour choisir un nouveau mot de passe.">
      {state === "sent" ? (
        <p className="rounded-md bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300" role="status">
          Si un compte existe pour cette adresse, un e-mail vient d&apos;être envoyé. Le lien est valable 1 heure.
        </p>
      ) : (
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          setState("loading"); setError(null);
          const res = await fetch("/api/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: new FormData(e.currentTarget).get("email") }) });
          const data = await res.json().catch(() => ({}));
          if (res.ok) setState("sent"); else { setError(data.error ?? "Erreur"); setState("idle"); }
        }}>
          <Field label="E-mail"><Input name="email" type="email" required autoComplete="email" /></Field>
          {error && <p className="rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-300" role="alert">{error}</p>}
          <Button type="submit" className="w-full" disabled={state === "loading"}>{state === "loading" && <Loader2 className="animate-spin" />} Envoyer le lien</Button>
        </form>
      )}
      <p className="text-center text-xs"><Link href="/login" className="text-accent hover:underline">Retour à la connexion</Link></p>
    </AuthShell>
  );
}

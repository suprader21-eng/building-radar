"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { LEAD_STATUS } from "@/lib/labels";

export function LeadPanel({ siren, status, note, quote }: { siren: string; status: string; note: string | null; quote: number | null }) {
  const router = useRouter();
  const [form, setForm] = useState({ status, note: note ?? "", quote: quote?.toString() ?? "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function save() {
    setMsg(null);
    start(async () => {
      const res = await fetch(`/api/businesses/${siren}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: form.status, note: form.note || null, quoteEur: form.quote ? Number(form.quote) : null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setMsg(data.error ?? `Erreur ${res.status}`);
      else {
        setMsg("Enregistré");
        router.refresh();
      }
    });
  }

  return (
    <Card>
      <CardHeader><CardTitle>Suivi commercial</CardTitle></CardHeader>
      <CardContent className="grid gap-3">
        <Field label="Statut">
          <NativeSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
            {LEAD_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Montant du devis (€ HT)">
          <Input type="number" min={0} step={50} inputMode="numeric" value={form.quote} onChange={(e) => setForm({ ...form, quote: e.target.value })} />
        </Field>
        <Field label="Note">
          <Textarea maxLength={5000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Ex. : vitrine sans site, rappeler mardi" />
        </Field>
        <div className="flex items-center gap-3">
          <Button type="button" onClick={save} disabled={pending}>{pending && <Loader2 className="size-4 animate-spin" />}Enregistrer</Button>
          {msg && <span className="text-xs text-muted" role="status">{msg}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

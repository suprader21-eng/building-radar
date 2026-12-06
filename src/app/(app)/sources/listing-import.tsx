"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { fmtRelative } from "@/lib/utils";

const COLUMNS = "external_id;listing_date;price;property_type;surface;rooms;construction_year;description;url;status;street_number;street_name;postal_code;commune_code;latitude;longitude";

export function ListingImport({ imports }: { imports: { id: string; file_name: string; provider: string; status: string; stats: Record<string, number>; error: string | null; created_at: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <Card id="import">
      <CardHeader><div><CardTitle>Importer des annonces (source autorisée)</CardTitle>
        <CardDescription>Building Radar ne collecte aucun portail d&apos;annonces (pas de scraping). Vous pouvez importer un fichier CSV dont vous détenez les droits : export de votre logiciel d&apos;agence, flux d&apos;un partenaire sous contrat, données fournies par un mandant.</CardDescription></div></CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true); setMsg(null);
          const form = e.currentTarget;
          try {
            const res = await fetch("/api/listings/import", { method: "POST", body: new FormData(form) });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error ?? "Erreur");
            setMsg({ ok: true, text: "Import mis en file : il sera traité par le worker (géocodage, mots-clés, rapprochement, re-scoring)." });
            form.reset();
            router.refresh();
          } catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : "Erreur" }); } finally { setBusy(false); }
        }}>
          <Field label="Fichier CSV (séparateur virgule ou point-virgule, UTF-8)"><Input type="file" name="file" accept=".csv,text/csv" required /></Field>
          <Field label="Fournisseur / origine du flux"><Input name="provider" required placeholder="ex. export-logiciel-agence" /></Field>
          <Field label="Attestation de droit d'usage"><Textarea name="attestation" required minLength={10} rows={2} placeholder="ex. Export de nos propres mandats, contrat de diffusion n°…" /></Field>
          <label className="flex items-start gap-2 text-xs text-muted"><input type="checkbox" name="accept" required className="mt-0.5 accent-[var(--accent)]" /> J&apos;atteste détenir les droits d&apos;utilisation de ces données et qu&apos;elles ne proviennent pas d&apos;une extraction non autorisée d&apos;un site tiers.</label>
          {msg && <p className={`rounded-md px-3 py-2 text-xs ${msg.ok ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"}`}>{msg.text}</p>}
          <Button type="submit" disabled={busy}>{busy ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />} Importer</Button>
        </form>
        <div className="space-y-3 text-xs">
          <p className="text-muted">Colonnes attendues (en-tête) :</p>
          <code className="block break-all rounded-lg bg-surface-2 p-2 text-[11px]">{COLUMNS}</code>
          <p className="text-muted">Seul <code>external_id</code> est obligatoire. Sans coordonnées, l&apos;adresse est géocodée via la Géoplateforme IGN. Les descriptions sont analysées par mots-clés (et par IA si une clé est configurée), avec citation des extraits.</p>
          <p className="font-medium">Derniers imports</p>
          {imports.length === 0 && <p className="text-muted">Aucun import.</p>}
          {imports.map((i) => (
            <div key={i.id} className="flex items-center justify-between gap-2 border-t border-border pt-2">
              <span className="truncate">{i.file_name} <span className="text-muted">({i.provider}) · {fmtRelative(i.created_at)}</span></span>
              <Badge className={i.status === "done" ? "text-emerald-300" : i.status === "failed" ? "text-red-300" : "text-blue-300"} title={i.error ?? undefined}>
                {i.status === "done" ? `${i.stats.stored ?? 0} enregistrées / ${i.stats.received ?? 0}` : i.status === "failed" ? "Échec" : "En cours"}
              </Badge>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

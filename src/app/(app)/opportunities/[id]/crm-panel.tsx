"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bell, Check, Download, FileUp, Loader2, Pin, PinOff, ShieldCheck, Trash2, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea, inputClass } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { CRM_STATUS, LAWFUL_BASIS, crmLabel } from "@/lib/labels";
import { cn, fmtDate, fmtEuro, fmtRelative } from "@/lib/utils";

type Note = { id: string; body: string; created_at: string };
type Task = { id: string; title: string; due_date: string | null; remind_at: string | null; status: string };
type Contact = { id: string; contact_name: string; contact_information: string | null; lawful_basis: string; data_origin: string; notes: string | null; collected_at: string; erase_after: string | null };
type Doc = { id: string; file_name: string; size_bytes: number; created_at: string };
type Hist = { action: string; details: Record<string, unknown>; created_at: string };

const ACTIONS: Record<string, string> = {
  "opportunity.update": "Mise à jour", "note.create": "Note ajoutée", "note.delete": "Note supprimée", "task.create": "Tâche créée", "task.update": "Tâche mise à jour",
  "contact.create": "Contact ajouté", "contact.delete": "Contact supprimé", "document.upload": "Document ajouté", "document.delete": "Document supprimé",
};

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body instanceof FormData || !body ? undefined : { "Content-Type": "application/json" }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`);
  return data;
}

function histLabel(h: Hist) {
  const d = h.details ?? {};
  if (h.action === "opportunity.update" && Array.isArray(d.status)) return `Statut : ${crmLabel(String(d.status[0]))} → ${crmLabel(String(d.status[1]))}`;
  if (h.action === "opportunity.update" && Array.isArray(d.quoteAmount)) return `Montant du devis : ${fmtEuro(d.quoteAmount[1] as number)}`;
  return ACTIONS[h.action] ?? h.action;
}

export function CrmPanel({ opportunityId, initial, notes, tasks, contacts, documents, history }: {
  opportunityId: string; initial: { status: string; quoteAmount: number | null; tags: string[]; pinned: boolean; outcome: string | null };
  notes: Note[]; tasks: Task[]; contacts: Contact[]; documents: Doc[]; history: Hist[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [task, setTask] = useState({ title: "", due: "", remind: "" });
  const [quote, setQuote] = useState(initial.quoteAmount?.toString() ?? "");
  const [tag, setTag] = useState("");
  const [contactOpen, setContactOpen] = useState(false);
  const [contact, setContact] = useState({ contactName: "", contactInformation: "", lawfulBasis: "", dataOrigin: "", notes: "" });
  const base = `/api/opportunities/${opportunityId}`;

  const run = (fn: () => Promise<unknown>, after?: () => void) => {
    setError(null);
    start(async () => {
      try { await fn(); after?.(); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Erreur"); }
    });
  };
  const patch = (p: Record<string, unknown>) => run(() => api(base, "PATCH", p));
  const toIso = (v: string) => (v ? new Date(v).toISOString() : null);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Suivi commercial</CardTitle>
          <div className="flex items-center gap-1">
            {pending && <Loader2 className="size-4 animate-spin text-muted" />}
            <Button size="sm" variant="ghost" onClick={() => patch({ pinned: !initial.pinned })} title={initial.pinned ? "Désépingler" : "Épingler en tête de liste"}>
              {initial.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && <p className="rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
          <div className="grid grid-cols-3 gap-1.5">
            {CRM_STATUS.map((s) => (
              <button key={s.key} onClick={() => patch({ status: s.key })}
                className={cn("flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-xs", initial.status === s.key ? "border-accent bg-accent/10 text-fg" : "border-border text-muted hover:text-fg")}>
                <span className={cn("size-2 rounded-full", s.color)} /> {s.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <Input type="number" min={0} step={100} placeholder="Montant du devis (€ HT)" value={quote} onChange={(e) => setQuote(e.target.value)} />
            <Button variant="outline" onClick={() => patch({ quoteAmount: quote ? Number(quote) : null })}>Enregistrer</Button>
          </div>
          <div>
            <div className="flex flex-wrap gap-1.5">
              {initial.tags.map((t) => (
                <Badge key={t} className="text-fg">{t}<button aria-label={`Retirer ${t}`} onClick={() => patch({ tags: initial.tags.filter((x) => x !== t) })}><X className="size-3" /></button></Badge>
              ))}
            </div>
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (tag.trim()) { patch({ tags: [...new Set([...initial.tags, tag.trim()])] }); setTag(""); } }}>
              <Input placeholder="Ajouter une étiquette" value={tag} onChange={(e) => setTag(e.target.value)} maxLength={40} />
              <Button variant="outline" type="submit">Ajouter</Button>
            </form>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Tâches et rappels</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {tasks.map((t) => (
            <div key={t.id} className="flex items-start gap-2 text-sm">
              <button onClick={() => run(() => api(`/api/tasks/${t.id}`, "PATCH", { status: t.status === "done" ? "todo" : "done" }))}
                className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border", t.status === "done" ? "border-emerald-500 bg-emerald-500/20" : "border-border")} aria-label="Terminer">
                {t.status === "done" && <Check className="size-3 text-emerald-400" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className={cn(t.status === "done" && "text-muted line-through")}>{t.title}</p>
                <p className="text-[11px] text-muted">{t.due_date ? `Échéance ${fmtDate(t.due_date, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}` : "Sans échéance"}{t.remind_at ? <> · <Bell className="inline size-3" /> {fmtDate(t.remind_at, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</> : null}</p>
              </div>
              <button className="text-muted hover:text-red-400" onClick={() => run(() => api(`/api/tasks/${t.id}`, "DELETE"))} aria-label="Supprimer"><Trash2 className="size-3.5" /></button>
            </div>
          ))}
          <form className="space-y-2 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); run(() => api(`${base}/tasks`, "POST", { title: task.title, dueDate: toIso(task.due), remindAt: toIso(task.remind) }), () => setTask({ title: "", due: "", remind: "" })); }}>
            <Input placeholder="Nouvelle tâche (ex. rappeler le maître d'ouvrage)" value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} required />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-muted">Échéance<input type="datetime-local" className={inputClass} value={task.due} onChange={(e) => setTask({ ...task, due: e.target.value })} /></label>
              <label className="text-[11px] text-muted">Rappel<input type="datetime-local" className={inputClass} value={task.remind} onChange={(e) => setTask({ ...task, remind: e.target.value })} /></label>
            </div>
            <Button size="sm" type="submit" disabled={!task.title.trim()}>Ajouter la tâche</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Notes</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={(e) => { e.preventDefault(); run(() => api(`${base}/notes`, "POST", { text: note }), () => setNote("")); }} className="space-y-2">
            <Textarea placeholder="Compte rendu d'appel, informations de visite…" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
            <Button size="sm" type="submit" disabled={!note.trim()}>Ajouter la note</Button>
          </form>
          {notes.map((n) => (
            <div key={n.id} className="group rounded-lg bg-surface-2 p-3 text-sm">
              <p className="whitespace-pre-line">{n.body}</p>
              <div className="mt-1 flex justify-between text-[11px] text-muted">{fmtRelative(n.created_at)}
                <button className="opacity-0 group-hover:opacity-100 hover:text-red-400" onClick={() => run(() => api(`${base}/notes?noteId=${n.id}`, "DELETE"))}>Supprimer</button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Contacts</CardTitle><Button size="sm" variant="outline" onClick={() => setContactOpen(!contactOpen)}>{contactOpen ? "Annuler" : "Ajouter"}</Button></CardHeader>
        <CardContent className="space-y-3">
          <p className="flex gap-1.5 text-[11px] text-muted"><ShieldCheck className="size-3.5 shrink-0 text-emerald-400" /> Aucune coordonnée n&apos;est collectée automatiquement. Saisissez uniquement des contacts obtenus légalement (appel entrant, recommandation, annuaire professionnel public…), avec leur base légale. Effacement automatique après 3 ans.</p>
          {contactOpen && (
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run(() => api(`${base}/contacts`, "POST", { ...contact, contactInformation: contact.contactInformation || undefined, notes: contact.notes || undefined }), () => { setContactOpen(false); setContact({ contactName: "", contactInformation: "", lawfulBasis: "", dataOrigin: "", notes: "" }); }); }}>
              <Input placeholder="Nom / raison sociale *" required value={contact.contactName} onChange={(e) => setContact({ ...contact, contactName: e.target.value })} />
              <Input placeholder="Téléphone / e-mail" value={contact.contactInformation} onChange={(e) => setContact({ ...contact, contactInformation: e.target.value })} />
              <select required className={inputClass} value={contact.lawfulBasis} onChange={(e) => setContact({ ...contact, lawfulBasis: e.target.value })}>
                <option value="">Base légale du traitement *</option>
                {Object.entries(LAWFUL_BASIS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <Input placeholder="Origine de la donnée * (ex. appel entrant du 12/03)" required minLength={3} value={contact.dataOrigin} onChange={(e) => setContact({ ...contact, dataOrigin: e.target.value })} />
              <Textarea placeholder="Notes" rows={2} value={contact.notes} onChange={(e) => setContact({ ...contact, notes: e.target.value })} />
              <Button size="sm" type="submit">Enregistrer le contact</Button>
            </form>
          )}
          {contacts.length === 0 && !contactOpen && <p className="text-sm text-muted">Aucun contact.</p>}
          {contacts.map((c) => (
            <div key={c.id} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex justify-between"><p className="font-medium">{c.contact_name}</p>
                <button className="text-muted hover:text-red-400" onClick={() => run(() => api(`${base}/contacts?contactId=${c.id}`, "DELETE"))} aria-label="Supprimer"><Trash2 className="size-3.5" /></button></div>
              {c.contact_information && <p>{c.contact_information}</p>}
              <p className="mt-1 text-[11px] text-muted">{LAWFUL_BASIS[c.lawful_basis]} · origine : {c.data_origin} · effacement le {fmtDate(c.erase_after)}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Documents</CardTitle>
          <label className={cn("inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs hover:bg-surface-2", pending && "opacity-50")}>
            <FileUp className="size-3.5" /> Ajouter
            <input type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.doc,.docx,.xls,.xlsx" onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const fd = new FormData(); fd.append("file", f);
              run(() => api(`${base}/documents`, "POST", fd));
              e.target.value = "";
            }} />
          </label>
        </CardHeader>
        <CardContent className="space-y-1.5">
          {documents.length === 0 && <p className="text-sm text-muted">Devis, plans, photos… (10 Mo max)</p>}
          {documents.map((doc) => (
            <div key={doc.id} className="flex items-center justify-between gap-2 text-sm">
              <a href={`/api/documents/${doc.id}`} className="flex min-w-0 items-center gap-1.5 hover:text-accent"><Download className="size-3.5 shrink-0" /><span className="truncate">{doc.file_name}</span></a>
              <span className="flex shrink-0 items-center gap-2 text-[11px] text-muted">{Math.ceil(doc.size_bytes / 1024)} Ko
                <button className="hover:text-red-400" onClick={() => run(() => api(`/api/documents/${doc.id}`, "DELETE"))} aria-label="Supprimer"><Trash2 className="size-3.5" /></button></span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Historique</CardTitle></CardHeader>
        <CardContent>
          {history.length === 0 ? <p className="text-sm text-muted">Aucune action enregistrée.</p> : (
            <ul className="space-y-1.5 text-xs">
              {history.map((h, i) => <li key={i} className="flex justify-between gap-2"><span>{histLabel(h)}</span><span className="shrink-0 text-muted">{fmtRelative(h.created_at)}</span></li>)}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

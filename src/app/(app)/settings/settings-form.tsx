"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Download, Loader2, Moon, Sun, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, inputClass } from "@/components/ui/input";

type Settings = { trade_code: string; notify_in_app: boolean; notify_email: boolean; digest_frequency: string; data_retention_days: number };

export function SettingsForm({ user, settings, trades, emailEnabled, aiEnabled }: { user: { email: string; full_name: string | null; company_name: string | null }; settings: Settings; trades: { code: string; name: string; enabled: boolean }[]; emailEnabled: boolean; aiEnabled: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState({ fullName: user.full_name ?? "", companyName: user.company_name ?? "", tradeCode: settings.trade_code, notifyInApp: settings.notify_in_app, notifyEmail: settings.notify_email, digestFrequency: settings.digest_frequency, dataRetentionDays: settings.data_retention_days });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [light, setLight] = useState(false);
  const [del, setDel] = useState({ password: "", confirm: "" });
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setLight(document.documentElement.classList.contains("light")), []);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const res = await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, fullName: form.fullName || null, companyName: form.companyName || null }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg(res.ok ? { ok: true, text: "Paramètres enregistrés." } : { ok: false, text: data.error ?? "Erreur" });
    if (res.ok) router.refresh();
  }
  function toggleTheme() {
    const next = !light;
    document.documentElement.classList.toggle("light", next);
    localStorage.setItem("br-theme", next ? "light" : "dark");
    setLight(next);
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <form onSubmit={save} className="space-y-4">
        <Card>
          <CardHeader><CardTitle>Profil</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <Field label="E-mail"><Input value={user.email} disabled /></Field>
            <Field label="Nom"><Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
            <Field label="Entreprise"><Input value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} /></Field>
            <Field label="Métier"><select className={inputClass} value={form.tradeCode} onChange={(e) => setForm({ ...form, tradeCode: e.target.value })}>
              {trades.map((t) => <option key={t.code} value={t.code} disabled={!t.enabled}>{t.name}{t.enabled ? "" : " (bientôt)"}</option>)}
            </select></Field>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Notifications</CardTitle><CardDescription>Les déclencheurs d&apos;alerte se règlent par secteur.</CardDescription></div></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" className="accent-[var(--accent)]" checked={form.notifyInApp} onChange={(e) => setForm({ ...form, notifyInApp: e.target.checked })} /> Notifications dans l&apos;application</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="accent-[var(--accent)]" checked={form.notifyEmail} onChange={(e) => setForm({ ...form, notifyEmail: e.target.checked })} /> Alertes par e-mail</label>
            <Field label="Résumé par e-mail"><select className={inputClass} value={form.digestFrequency} onChange={(e) => setForm({ ...form, digestFrequency: e.target.value })}>
              <option value="none">Aucun (alertes immédiates)</option><option value="daily">Quotidien (7 h 30)</option><option value="weekly">Hebdomadaire (lundi 7 h 30)</option>
            </select></Field>
            {!emailEnabled && <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-300">L&apos;envoi d&apos;e-mails n&apos;est pas configuré sur ce serveur (variables SMTP_*) : aucun e-mail ne sera envoyé tant qu&apos;il ne l&apos;est pas.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Conservation des données</CardTitle><CardDescription>Opportunités sans suivi commercial et notifications plus anciennes que ce délai sont supprimées automatiquement (chaque nuit).</CardDescription></div></CardHeader>
          <CardContent>
            <Field label="Durée de conservation"><select className={inputClass} value={form.dataRetentionDays} onChange={(e) => setForm({ ...form, dataRetentionDays: Number(e.target.value) })}>
              {[[90, "3 mois"], [180, "6 mois"], [365, "1 an"], [730, "2 ans"], [1095, "3 ans"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></Field>
          </CardContent>
        </Card>
        {msg && <p className={`rounded-md px-3 py-2 text-xs ${msg.ok ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"}`}>{msg.text}</p>}
        <Button type="submit" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />} Enregistrer</Button>
      </form>
      <div className="space-y-4">
        <Card>
          <CardHeader><CardTitle>Apparence</CardTitle></CardHeader>
          <CardContent><Button variant="outline" onClick={toggleTheme}>{light ? <Moon className="size-4" /> : <Sun className="size-4" />} Thème {light ? "sombre" : "clair"}</Button></CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Intelligence artificielle</CardTitle><CardDescription>Synthèses d&apos;opportunités et classification des annonces importées.</CardDescription></div></CardHeader>
          <CardContent className="text-sm">{aiEnabled ? <p className="text-emerald-300">Activée (clé API Anthropic configurée côté serveur).</p> : <p className="text-muted">Non configurée : l&apos;analyse reste entièrement déterministe (règles et mots-clés). Ajoutez ANTHROPIC_API_KEY pour activer les synthèses.</p>}</CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Mot de passe</CardTitle><CardDescription>Vos autres sessions ouvertes seront déconnectées.</CardDescription></div></CardHeader>
          <CardContent>
            <form className="space-y-2" onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const fd = new FormData(form);
              const res = await fetch("/api/account/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current: fd.get("current"), next: fd.get("next") }) });
              const d = await res.json().catch(() => ({}));
              setPwMsg(res.ok ? { ok: true, text: "Mot de passe modifié." } : { ok: false, text: d.error ?? "Erreur" });
              if (res.ok) form.reset();
            }}>
              <Input name="current" type="password" placeholder="Mot de passe actuel" required autoComplete="current-password" />
              <Input name="next" type="password" placeholder="Nouveau mot de passe (10 caractères minimum)" required minLength={10} autoComplete="new-password" />
              {pwMsg && <p className={`rounded-md px-3 py-2 text-xs ${pwMsg.ok ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"}`}>{pwMsg.text}</p>}
              <Button type="submit" variant="outline">Changer le mot de passe</Button>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Mes données (RGPD)</CardTitle><CardDescription>Droit d&apos;accès, de portabilité et d&apos;effacement.</CardDescription></div></CardHeader>
          <CardContent className="space-y-4">
            <Button asChild variant="outline"><a href="/api/account/export"><Download className="size-4" /> Exporter toutes mes données (JSON)</a></Button>
            <form className="space-y-2 rounded-lg border border-red-500/30 p-3" onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch("/api/account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(del) });
              if (res.ok) { window.location.href = "/login"; } else { const d = await res.json().catch(() => ({})); alert(d.error ?? "Erreur"); }
            }}>
              <p className="text-sm font-medium text-red-300">Supprimer mon compte</p>
              <p className="text-xs text-muted">Suppression immédiate et définitive : secteurs, opportunités, notes, contacts, documents, journal d&apos;audit.</p>
              <Input type="password" placeholder="Mot de passe" required value={del.password} onChange={(e) => setDel({ ...del, password: e.target.value })} />
              <Input placeholder="Tapez SUPPRIMER" required value={del.confirm} onChange={(e) => setDel({ ...del, confirm: e.target.value })} />
              <Button variant="destructive" type="submit" disabled={del.confirm !== "SUPPRIMER"}><Trash2 className="size-4" /> Supprimer définitivement</Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

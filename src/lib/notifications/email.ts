/**
 * Envoi des alertes et résumés par e-mail (SMTP). Sans configuration SMTP, rien n'est envoyé
 * et seules les notifications in-app existent — l'état est affiché dans les paramètres.
 */
import nodemailer from "nodemailer";
import { sql } from "@/lib/server/db";
import { env, features } from "@/lib/env";

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
function getTransport() {
  transport ??= nodemailer.createTransport({
    host: env().SMTP_HOST,
    port: env().SMTP_PORT,
    secure: env().SMTP_PORT === 465,
    auth: env().SMTP_USER ? { user: env().SMTP_USER, pass: env().SMTP_PASSWORD } : undefined,
  });
  return transport;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function render(title: string, items: { title: string; body: string | null; link: string }[]) {
  const rows = items.map((i) => `<tr><td style="padding:10px 0;border-bottom:1px solid #eee"><a href="${esc(i.link)}" style="color:#2563eb;font-weight:600;text-decoration:none">${esc(i.title)}</a><div style="color:#555;font-size:13px">${esc(i.body ?? "")}</div></td></tr>`).join("");
  return `<div style="font-family:system-ui,sans-serif;max-width:620px;margin:auto"><h2 style="color:#111">${esc(title)}</h2><table style="width:100%">${rows}</table>
  <p style="color:#888;font-size:12px;margin-top:24px">Building Radar — données publiques (Sitadel, DVF, ADEME). Le score indique un besoin potentiel, pas une intention du propriétaire.
  Gérer vos alertes : <a href="${env().APP_URL}/settings">paramètres</a>.</p></div>`;
}

/** Envoie immédiatement les notifications non envoyées d'un utilisateur ayant activé l'e-mail instantané. */
export async function deliverPendingEmails(userId: string) {
  if (!features.email()) return { skipped: "SMTP non configuré" };
  const [u] = await sql<{ email: string; notify_email: boolean; digest_frequency: string }[]>`
    select u.email, s.notify_email, s.digest_frequency from users u join user_settings s on s.user_id = u.id where u.id = ${userId}`;
  if (!u?.notify_email || u.digest_frequency !== "none") return { sent: 0 };
  const items = await sql<{ id: string; title: string; body: string | null; opportunity_id: string | null }[]>`
    select id, title, body, opportunity_id from notifications where user_id = ${userId} and emailed_at is null order by created_at desc limit 50`;
  if (!items.length) return { sent: 0 };
  await getTransport().sendMail({
    from: env().SMTP_FROM,
    to: u.email,
    subject: `Building Radar — ${items.length} nouvelle(s) alerte(s)`,
    html: render("Nouvelles alertes", items.map((i) => ({ title: i.title, body: i.body, link: `${env().APP_URL}/opportunities/${i.opportunity_id ?? ""}` }))),
  });
  await sql`update notifications set emailed_at = now() where id = any(${items.map((i) => i.id)})`;
  return { sent: items.length };
}

/** Résumés quotidiens / hebdomadaires. */
export async function sendDigests(frequency: "daily" | "weekly") {
  if (!features.email()) return { skipped: "SMTP non configuré" };
  const users = await sql<{ user_id: string; email: string; last_digest_at: Date | null }[]>`
    select s.user_id, u.email, s.last_digest_at from user_settings s join users u on u.id = s.user_id
     where s.digest_frequency = ${frequency} and s.notify_email`;
  let sent = 0;
  for (const u of users) {
    const since = u.last_digest_at ?? new Date(Date.now() - (frequency === "daily" ? 1 : 7) * 86_400_000);
    const opps = await sql<{ id: string; title: string; score: number; city: string | null }[]>`
      select o.id, o.title, o.score, p.city from opportunities o join properties p on p.id = o.property_id
       where o.user_id = ${u.user_id} and o.first_detected_at > ${since} and not o.is_cancelled order by o.score desc limit 30`;
    if (opps.length) {
      await getTransport().sendMail({
        from: env().SMTP_FROM,
        to: u.email,
        subject: `Building Radar — résumé ${frequency === "daily" ? "quotidien" : "hebdomadaire"} : ${opps.length} opportunité(s)`,
        html: render(`Vos nouvelles opportunités`, opps.map((o) => ({ title: `${o.title} (${o.score}/100)`, body: o.city, link: `${env().APP_URL}/opportunities/${o.id}` }))),
      });
      sent++;
    }
    await sql`update notifications set emailed_at = now() where user_id = ${u.user_id} and emailed_at is null`;
    await sql`update user_settings set last_digest_at = now() where user_id = ${u.user_id}`;
  }
  return { sent };
}

/** Rappels de tâches CRM arrivés à échéance (notification in-app + e-mail si configuré). */
export async function sendTaskReminders() {
  const due = await sql<{ id: string; user_id: string; title: string; opportunity_id: string | null }[]>`
    update crm_tasks set reminded_at = now()
     where status = 'todo' and reminded_at is null and remind_at is not null and remind_at <= now()
     returning id, user_id, title, opportunity_id`;
  for (const t of due) {
    await sql`insert into notifications (user_id, opportunity_id, type, title, body, dedupe_key)
              values (${t.user_id}, ${t.opportunity_id}, 'task_reminder', ${"Rappel : " + t.title}, null, ${"task:" + t.id})
              on conflict (user_id, dedupe_key) do nothing`;
  }
  return { reminders: due.length };
}

/** E-mail de réinitialisation du mot de passe. Renvoie false si l'envoi d'e-mails n'est pas configuré. */
export async function sendPasswordResetEmail(to: string, link: string) {
  if (!features.email()) return false;
  await getTransport().sendMail({
    from: env().SMTP_FROM,
    to,
    subject: "Building Radar — réinitialisation de votre mot de passe",
    text: `Bonjour,\n\nPour choisir un nouveau mot de passe, ouvrez ce lien (valable 1 heure, utilisable une seule fois) :\n${link}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message : votre mot de passe reste inchangé.`,
    html: `<p>Bonjour,</p><p>Pour choisir un nouveau mot de passe, cliquez sur le lien ci-dessous (valable 1 heure, utilisable une seule fois) :</p><p><a href="${esc(link)}">Choisir un nouveau mot de passe</a></p><p style="color:#666">Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : votre mot de passe reste inchangé.</p>`,
  });
  return true;
}

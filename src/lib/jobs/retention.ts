/**
 * Politique de conservation (RGPD) :
 *  - notifications et journaux : supprimés au-delà de la durée choisie par l'utilisateur (30 j à 10 ans, 2 ans par défaut) ;
 *  - contacts CRM : supprimés à la date d'effacement prévue (erase_after) ;
 *  - données brutes Open Data non revues depuis 3 ans : purgées (elles ont disparu de la source).
 */
import { sql } from "@/lib/server/db";

export async function runRetention() {
  const notifs = await sql`delete from notifications n using user_settings s
    where s.user_id = n.user_id and n.created_at < now() - make_interval(days => s.data_retention_days) returning n.id`;
  const audits = await sql`delete from audit_logs a using user_settings s
    where s.user_id = a.user_id and a.created_at < now() - make_interval(days => s.data_retention_days) returning a.id`;
  const contacts = await sql`delete from crm_contacts where erase_after is not null and erase_after < current_date returning id`;
  await sql`delete from password_resets where expires_at < now() - interval '1 day'`;
  const raws = await sql`delete from raw_records r where r.last_seen_at < now() - interval '3 years'
    and not exists (select 1 from urban_planning_records u where u.raw_record_id = r.id)
    and not exists (select 1 from real_estate_transactions t where t.raw_record_id = r.id) returning r.id`;
  const imports = await sql`delete from listing_imports where created_at < now() - interval '90 days' returning id`;
  return { notifications: notifs.length, auditLogs: audits.length, contacts: contacts.length, rawRecords: raws.length, imports: imports.length };
}

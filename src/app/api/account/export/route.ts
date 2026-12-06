import { route } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";

/** Export de toutes les données personnelles et privées de l'utilisateur (RGPD art. 15 et 20). */
export const GET = route(async ({ userId }) => {
  const data = await withUser(userId, async (tx) => {
    const q = async (t: string) => tx`select * from ${tx(t)}`;
    const out = {
      exported_at: new Date().toISOString(),
      user: (await tx`select id, email, full_name, company_name, created_at, last_login_at from users where id = ${userId}`)[0],
      settings: (await q("user_settings"))[0] ?? null,
      sectors: await tx`select id, name, mode, commune_codes, department_code, postal_codes, center_label, radius_m, st_asgeojson(geometry) geometry, trade_codes, filters, alert_config, auto_sync, last_sync_at, created_at from sectors`,
      opportunities: await tx`select id, property_id, trade_code, score, priority, category, title, needs, estimated_min, estimated_max, status, quote_amount, outcome, tags, pinned, first_detected_at, ai_summary from opportunities`,
      notes: await q("crm_notes"),
      tasks: await q("crm_tasks"),
      contacts: await q("crm_contacts"),
      documents: await tx`select id, opportunity_id, file_name, mime_type, size_bytes, created_at from crm_documents`,
      notifications: await q("notifications"),
      listing_imports: await tx`select id, file_name, provider, rights_attestation, status, stats, created_at from listing_imports`,
      business_leads: await tx`select siren, status, note, quote_eur, updated_at from business_leads`,
      audit_logs: await tx`select action, entity_type, entity_id, details, created_at from audit_logs order by created_at`,
    };
    await audit(tx, userId, "account.export");
    return out;
  });
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="building-radar-export-${new Date().toISOString().slice(0, 10)}.json"` },
  });
}, { limit: 5 });

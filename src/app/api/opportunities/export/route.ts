import Papa from "papaparse";
import { route } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { listOpportunities, parseFilters } from "@/lib/server/opportunity-query";
import { audit } from "@/lib/server/audit";
import { CATEGORY, PRIORITY, crmLabel } from "@/lib/labels";

/** Export CSV des opportunités filtrées (5 000 lignes max). Aucune donnée personnelle de propriétaire n'est exportée. */
export const GET = route(async ({ req, userId }) => {
  const f = parseFilters(new URL(req.url).searchParams);
  const rows = await withUser(userId, async (tx) => {
    const { rows } = await listOpportunities(tx, { ...f, page: 1 }, 5000);
    await audit(tx, userId, "opportunities.export", { count: rows.length });
    return rows;
  });
  const csv = Papa.unparse(rows.map((o) => ({
    titre: o.title, score: o.score, priorite: PRIORITY[o.priority as keyof typeof PRIORITY]?.label ?? o.priority, categorie: CATEGORY[o.category]?.label ?? o.category,
    adresse: o.address ?? "", commune: o.city ?? "", code_postal: o.postal_code ?? "", type_bien: o.property_type ?? "", surface_m2: o.surface ?? "",
    besoins_potentiels: o.needs.join(" | "), estimation_min_eur: o.estimated_min ?? "", estimation_max_eur: o.estimated_max ?? "",
    dernier_evenement: o.last_event_date ?? "", statut_crm: crmLabel(o.status), sources: o.sources.join(" "), latitude: o.lat ?? "", longitude: o.lon ?? "",
    lien: `${new URL(req.url).origin}/opportunities/${o.id}`,
  })), { delimiter: ";" });
  return new Response("﻿" + csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="opportunites-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}, { limit: 20 });

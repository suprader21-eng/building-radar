import Papa from "papaparse";
import { route } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { frDate, leadLabel, listBusinesses, offerFor, parseBusinessFilters } from "@/lib/server/business-query";

/** Export CSV des entreprises filtrées (2 000 lignes max), avec prix conseillé et prompt Claude Code. */
export const GET = route(async ({ req, userId }) => {
  const f = parseBusinessFilters(new URL(req.url).searchParams);
  const rows = await withUser(userId, async (tx) => {
    const { rows } = await listBusinesses(tx, { ...f, page: 1 }, 2000);
    await audit(tx, userId, "businesses.export", { count: rows.length });
    return rows;
  });
  const origin = new URL(req.url).origin;
  const csv = Papa.unparse(rows.map((b) => {
    const { profile, price, prompt } = offerFor(b);
    return {
      score: b.score, entreprise: b.name, siren: b.siren, activite_type: profile.label, activite_declaree: b.activity ?? "",
      adresse: b.address ?? "", commune: b.commune ?? b.city ?? "", evenement: b.last_event_label ?? "", date_evenement: frDate(b.last_event_on) ?? "",
      type_de_site: price.siteType, prix_min_ht: price.setup[0], prix_max_ht: price.setup[1],
      mensuel_min_ht: price.monthly[0], mensuel_max_ht: price.monthly[1], statut: leadLabel(b.status),
      site_existant: "inconnu (à vérifier)", annonce_bodacc: b.last_event_url ?? "", fiche: `${origin}/businesses/${b.siren}`,
      prompt_claude_code: prompt,
    };
  }), { delimiter: ";" });
  return new Response("﻿" + csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="entreprises-site-web-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}, { limit: 20 });

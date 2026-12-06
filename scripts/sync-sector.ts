/*
 * Lance une synchronisation de secteur en direct (sans file d'attente), utile en développement.
 *   npm run sync:sector -- <sectorId>
 *   npm run sync:sector -- --demo <email>   crée (si besoin) le secteur d'exemple « Montpellier Nord » pour ce compte
 */
import "./load-env";
import bcrypt from "bcryptjs";
import { sql } from "@/lib/server/db";
import { runSectorSync } from "@/lib/pipeline/sync-sector";
import { requestSectorSync } from "@/lib/jobs/queue";

const DEMO_COMMUNES = ["Saint-Mathieu-de-Tréviers", "Saint-Gély-du-Fesc", "Assas", "Clapiers", "Prades-le-Lez", "Jacou", "Teyran", "Castelnau-le-Lez"];

async function main() {
  let sectorId = process.argv[2];
  if (sectorId === "--demo") {
    const email = process.argv[3] ?? "demo@building-radar.local";
    let [user] = await sql<{ id: string }[]>`select id from users where email = ${email}`;
    if (!user) {
      [user] = await sql<{ id: string }[]>`insert into users (email, password_hash, full_name) values (${email}, ${await bcrypt.hash("demo-password-123", 10)}, 'Compte démo') returning id`;
      await sql`insert into user_settings (user_id) values (${user.id})`;
    }
    const codes = await sql<{ code: string }[]>`select code from communes where dep_code = '34' and name = any(${DEMO_COMMUNES})`;
    const [s] = await sql<{ id: string }[]>`
      insert into sectors (user_id, name, mode, commune_codes) values (${user.id}, 'Montpellier Nord', 'communes', ${codes.map((c) => c.code)})
      on conflict (user_id, name) do update set commune_codes = excluded.commune_codes returning id`;
    sectorId = s.id;
    console.log(`Secteur ${sectorId} (${codes.length} communes) pour ${email}`);
  }
  const [sector] = await sql<{ id: string; user_id: string }[]>`select id, user_id from sectors where id = ${sectorId}`;
  if (!sector) throw new Error("Secteur introuvable");
  const { runId } = await requestSectorSync(sql, sector.id, sector.user_id, "manual");
  const t0 = Date.now();
  await runSectorSync(runId);
  const [run] = await sql`select status, stats, steps from sync_runs where id = ${runId}`;
  for (const s of run.steps as { level: string; message: string }[]) console.log(`[${s.level}] ${s.message}`);
  console.log(`Statut : ${run.status} en ${Math.round((Date.now() - t0) / 1000)} s`);
  await sql.end();
}
main().catch(async (e) => {
  console.error(e);
  await sql.end();
  process.exit(1);
});

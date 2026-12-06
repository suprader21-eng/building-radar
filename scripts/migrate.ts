/* Applique les migrations SQL de supabase/migrations dans l'ordre (idempotent). */
import "./load-env";
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquant");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  // La base peut encore redémarrer (premier lancement Docker) : on réessaie pendant ~60 s.
  for (let attempt = 1; ; attempt++) {
    try {
      await sql`select 1`;
      break;
    } catch (e) {
      if (attempt >= 30) throw e;
      console.log(`Base pas encore prête (${(e as Error).message}), nouvel essai…`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const dir = path.join(process.cwd(), "supabase/migrations");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const applied = new Set((await sql<{ name: string }[]>`select name from schema_migrations`).map((r) => r.name));
  for (const f of files) {
    if (applied.has(f)) continue;
    process.stdout.write(`→ ${f} ... `);
    const content = fs.readFileSync(path.join(dir, f), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(content);
      await tx`insert into schema_migrations (name) values (${f})`;
    });
    console.log("ok");
  }
  console.log("Migrations à jour.");
  await sql.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

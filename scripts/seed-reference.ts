/* Initialise les référentiels : documentation des sources, métiers, communes. */
import "./load-env";
import { sql } from "@/lib/server/db";
import { seedReferenceData } from "@/lib/connectors/seed";
import { importCommunes } from "@/lib/connectors/communes";

async function main() {
  await seedReferenceData();
  console.log("Sources et métiers enregistrés.");
  console.log(`${await importCommunes()} communes importées.`);
  await sql.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

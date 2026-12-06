/** Référentiel des communes (API Découpage administratif) : recherche, résolution de zones. */
import { sql } from "@/lib/server/db";
import { fetchJson } from "@/lib/http";
import { markSourceSync } from "./store";

interface GeoCommune {
  nom: string;
  code: string;
  codesPostaux?: string[];
  codeDepartement: string;
  population?: number;
  centre?: { type: "Point"; coordinates: [number, number] };
}

/** Importe (ou met à jour) les ~35 000 communes françaises. */
export async function importCommunes() {
  try {
    const list = await fetchJson<GeoCommune[]>(
      "https://geo.api.gouv.fr/communes?fields=nom,code,codesPostaux,codeDepartement,population,centre&format=json",
      { timeoutMs: 180_000, retries: 5 },
    );
    const rows = list.filter((c) => c.code && c.codeDepartement).map((c) => ({
      code: c.code, name: c.nom, postal_codes: c.codesPostaux ?? [], dep_code: c.codeDepartement, population: c.population ?? null,
      lon: c.centre?.coordinates[0] ?? null, lat: c.centre?.coordinates[1] ?? null,
    }));
    for (let i = 0; i < rows.length; i += 5000) {
      await sql`
        insert into communes (code, name, postal_codes, dep_code, population, centroid)
        select code, name, postal_codes, dep_code, population,
               case when lon is not null then st_setsrid(st_makepoint(lon, lat), 4326) end
          from jsonb_to_recordset(${sql.json(rows.slice(i, i + 5000) as never)})
            as t(code text, name text, postal_codes text[], dep_code text, population int, lon float8, lat float8)
        on conflict (code) do update set name = excluded.name, postal_codes = excluded.postal_codes, dep_code = excluded.dep_code,
          population = excluded.population, centroid = excluded.centroid, updated_at = now()`;
    }
    await sql`update data_sources set records_count = ${rows.length} where id = 'geo_api'`;
    await markSourceSync("geo_api", { ok: true });
    await sql`update data_sources set records_count = ${rows.length} where id = 'geo_api'`;
    return rows.length;
  } catch (e) {
    await markSourceSync("geo_api", { ok: false, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

export interface CommuneRow {
  code: string;
  name: string;
  dep_code: string;
  postal_codes: string[];
  population: number | null;
  lon: number | null;
  lat: number | null;
}

export async function searchCommunes(q: string, limit = 10): Promise<CommuneRow[]> {
  const term = q.trim();
  if (!term) return [];
  if (/^\d{5}$/.test(term)) {
    return sql<CommuneRow[]>`
      select code, name, dep_code, postal_codes, population, st_x(centroid) lon, st_y(centroid) lat from communes
       where code = ${term} or ${term} = any(postal_codes) order by population desc nulls last limit ${limit}`;
  }
  // Tirets et apostrophes neutralisés : « prades le lez » trouve « Prades-le-Lez »
  const t = term.replace(/[-'’]/g, " ").replace(/\bste\b/gi, "sainte").replace(/\bst\b/gi, "saint").replace(/\s+/g, " ");
  return sql<CommuneRow[]>`
    with c as (select *, regexp_replace(unaccent_name(name), '[-''’ ]+', ' ', 'g') n from communes)
    select code, name, dep_code, postal_codes, population, st_x(centroid) lon, st_y(centroid) lat from c
     where n ilike unaccent_name(${t + "%"}) or similarity(n, unaccent_name(${t})) > 0.45
     order by (n ilike unaccent_name(${t + "%"})) desc, similarity(n, unaccent_name(${t})) desc, population desc nulls last limit ${limit}`;
}

/** Communes dont le centre est dans la zone (élargie de `marginM`) : utilisées pour interroger les sources. */
export async function communesForGeometry(geojson: string, marginM = 3000): Promise<string[]> {
  const rows = await sql<{ code: string }[]>`
    select code from communes
     where st_dwithin(centroid::geography, st_setsrid(st_geomfromgeojson(${geojson}), 4326)::geography, ${marginM})
     order by population desc nulls last limit 80`;
  return rows.map((r) => r.code);
}

import postgres from "postgres";
import { env } from "@/lib/env";

/**
 * Accès PostgreSQL.
 *  - `sql`         : connexion de service (worker, ingestion des données publiques). Contourne la RLS.
 *  - `withUser()`  : transaction exécutée sous le rôle `app_user` avec `app.user_id` positionné :
 *                    toutes les requêtes utilisateur passent par là et sont soumises à la RLS.
 */
type Sql = postgres.Sql<Record<string, never>>;
export type Tx = postgres.TransactionSql<Record<string, never>>;

const globalForDb = globalThis as unknown as { __brSql?: Sql };

export const sql: Sql =
  globalForDb.__brSql ??
  postgres(env().DATABASE_URL, {
    max: Number(process.env.DB_POOL_MAX ?? 10),
    idle_timeout: 30,
    connect_timeout: 15,
    prepare: process.env.DB_PREPARE !== "false", // désactiver avec le pooler Supabase en mode transaction
    onnotice: () => {},
  });
if (process.env.NODE_ENV !== "production") globalForDb.__brSql = sql;

export async function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`select set_config('app.user_id', ${userId}, true)`;
    await tx`set local role app_user`;
    return fn(tx);
  }) as Promise<T>;
}

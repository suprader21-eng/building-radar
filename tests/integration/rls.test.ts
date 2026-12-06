/**
 * Vérifie sur une vraie base PostgreSQL que la RLS isole les données privées entre utilisateurs.
 * Prérequis : DATABASE_URL pointant sur une base migrée (npm run db:migrate).
 */
import "../../scripts/load-env";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, withUser } from "@/lib/server/db";

let a = "", b = "", oppA = "", prop = "";

beforeAll(async () => {
  const tag = Date.now();
  [{ id: a }] = await sql`insert into users (email, password_hash) values (${`rls-a-${tag}@t.local`}, 'x') returning id`;
  [{ id: b }] = await sql`insert into users (email, password_hash) values (${`rls-b-${tag}@t.local`}, 'x') returning id`;
  await sql`insert into user_settings (user_id) values (${a}), (${b})`;
  [{ id: prop }] = await sql`insert into properties (commune_code) values ('34120') returning id`;
  [{ id: oppA }] = await sql`insert into opportunities (user_id, property_id, trade_code, score, priority, category, project_type, title, confidence, analysis)
    values (${a}, ${prop}, 'electricite', 70, 'high', 'construction_neuve', 'construction', 'Test RLS', 'medium', '{}') returning id`;
  await sql`insert into crm_notes (user_id, opportunity_id, body) values (${a}, ${oppA}, 'note privée')`;
});

afterAll(async () => {
  await sql`delete from users where id in (${a}, ${b})`;
  await sql`delete from properties where id = ${prop}`;
  await sql.end();
});

describe("RLS", () => {
  it("le propriétaire voit son opportunité et ses notes", async () => {
    const r = await withUser(a, (tx) => tx`select o.id, (select count(*)::int from crm_notes) notes from opportunities o where o.id = ${oppA}`);
    expect(r).toHaveLength(1);
    expect(r[0].notes).toBe(1);
  });
  it("un autre utilisateur ne voit ni l'opportunité ni les notes", async () => {
    const r = await withUser(b, (tx) => tx`select id from opportunities where id = ${oppA}`);
    const n = await withUser(b, (tx) => tx`select count(*)::int c from crm_notes`);
    expect(r).toHaveLength(0);
    expect(n[0].c).toBe(0);
  });
  it("un autre utilisateur ne peut ni modifier ni attacher de note à l'opportunité", async () => {
    const u = await withUser(b, (tx) => tx`update opportunities set status = 'won' where id = ${oppA} returning id`);
    expect(u).toHaveLength(0);
    await expect(withUser(b, (tx) => tx`insert into crm_notes (user_id, opportunity_id, body) values (${b}, ${oppA}, 'intrus')`)).rejects.toThrow();
  });
  it("le rôle applicatif ne peut pas écrire dans les données publiques", async () => {
    await expect(withUser(a, (tx) => tx`update properties set address = 'x' where id = ${prop}`)).rejects.toThrow();
  });
  it("un utilisateur ne lit que sa propre ligne users", async () => {
    const r = await withUser(a, (tx) => tx`select id from users`);
    expect(r.map((x) => x.id)).toEqual([a]);
  });
});

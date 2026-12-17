// RLS check: memory wala PGlite, nakli auth. Chalao:
// PGLITE=<path>/@electric-sql/pglite/dist/index.js node tests/rls/habit-sync-rls.mjs reports/habit-sync.proposal.sql
import fs from "node:fs";
const { PGlite } = await import(process.env.PGLITE || "@electric-sql/pglite");
const db = new PGlite();
const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b";
await db.exec(`create role anon; create role authenticated; create schema auth;
create table auth.users(id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
insert into auth.users values ('${A}'), ('${B}');`);
await db.exec(fs.readFileSync(process.argv[2], "utf8"));
const tables = (await db.query("select tablename t, rowsecurity r from pg_tables join pg_class c on relname=tablename cross join lateral (select c.relrowsecurity r) x where schemaname='public' and tablename like 'habit\\_%'")).rows;
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("FAIL", m)); };
const as = async (role, claims, sql) => {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${JSON.stringify(claims)}', false); set role ${role};`);
  try { const r = await db.query(sql); return { rows: r.rows, n: r.affectedRows }; }
  catch (e) { return { err: e.message }; }
};
ok(tables.length === 8 && tables.every((x) => x.r), "8 tables with RLS");
for (const { t } of tables) {
  const ins = (u, k) => `insert into ${t}(user_id,key,updated_at) values ('${u}','${k}','2026-01-02')`;
  ok(!(await as("authenticated", { sub: A }, ins(A, "k1"))).err, t + " owner insert");
  ok((await as("anon", {}, `select * from ${t}`)).err, t + " anon read blocked");
  ok((await as("anon", {}, ins(A, "k2"))).err, t + " anon write blocked");
  ok((await as("authenticated", { sub: B }, `select * from ${t}`)).rows?.length === 0, t + " other user sees nothing");
  ok((await as("authenticated", { sub: B }, ins(A, "k3"))).err, t + " other user cannot insert as owner");
  ok((await as("authenticated", { sub: B }, `update ${t} set deleted=true`)).n === 0, t + " other user cannot update");
  ok((await as("authenticated", { sub: B }, `delete from ${t}`)).n === 0, t + " other user cannot delete");
  ok((await as("authenticated", { sub: A, is_anonymous: true }, `select * from ${t}`)).rows?.length === 0, t + " anonymous sign-in sees nothing");
  await as("authenticated", { sub: A }, `update ${t} set deleted=true, updated_at='2026-01-01'`);
  ok((await as("authenticated", { sub: A }, `select deleted from ${t}`)).rows[0].deleted === false, t + " stale update ignored");
}
ok((await as("authenticated", { sub: A }, "insert into habit_prefs(key,updated_at) values ('turso_token',now())")).err, "secret key rejected");
console.log(`RLS checks: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);

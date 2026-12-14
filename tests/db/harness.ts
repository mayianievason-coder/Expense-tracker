/**
 * In-process Postgres for database tests (PGlite = real Postgres compiled to
 * WebAssembly). No Docker, no cloud project, nothing to clean up.
 *
 * Supabase pieces the migrations rely on are stubbed to behave like the real
 * platform: the anon / authenticated / service_role roles, the auth schema with
 * auth.users and auth.uid(), the extensions schema, and Supabase's default
 * grants on the public schema.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const SUPABASE_STUBS = /* sql */ `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema extensions;
create extension pgcrypto schema extensions;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  raw_user_meta_data jsonb not null default '{}'
);
-- Same contract as Supabase: the user id comes from the request's JWT claims.
-- (Supabase's definition tolerates the empty string left behind after a
-- transaction-local setting is reset.)
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;

grant usage on schema public, auth, extensions to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on all functions in schema extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

const MIGRATIONS_DIR = path.join(process.cwd(), "supabase", "migrations");

export async function createTestDb(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUBS);
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    try {
      await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
    } catch (e) {
      throw new Error(`Migration ${file} failed: ${(e as Error).message}`);
    }
  }
  return db;
}

/** Create an auth user (as the platform would); the profile is made by trigger. */
export async function createUser(db: PGlite, name: string): Promise<string> {
  const email = `${name.toLowerCase().replace(/\W+/g, ".")}@test.local`;
  const res = await db.query<{ id: string }>(
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id",
    [email, JSON.stringify({ name })],
  );
  return res.rows[0].id;
}

type Who = { role: "anon" } | { role: "authenticated"; userId: string } | { role: "service_role" };

/**
 * Run `fn` inside a transaction as a given caller, exactly as PostgREST would:
 * SET LOCAL ROLE plus request.jwt.claims. Committed unless `fn` throws.
 */
export async function as<T>(db: PGlite, who: Who, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const claims = who.role === "authenticated" ? { sub: who.userId, role: "authenticated" } : { role: who.role };
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    await tx.exec(`set local role ${who.role}`);
    return fn(tx);
  });
}

export const user = (userId: string): Who => ({ role: "authenticated", userId });
export const anon: Who = { role: "anon" };
export const service: Who = { role: "service_role" };

/** Expect a promise to reject with a message matching `pattern`. */
export async function rejects(p: Promise<unknown>, pattern: RegExp): Promise<string> {
  try {
    await p;
  } catch (e) {
    const msg = (e as Error).message;
    if (!pattern.test(msg)) throw new Error(`Rejected with "${msg}", expected ${pattern}`);
    return msg;
  }
  throw new Error(`Expected rejection matching ${pattern}, but it succeeded`);
}

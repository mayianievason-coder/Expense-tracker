/**
 * The TypeScript permission table (used to show/hide UI) must agree with what
 * Postgres actually allows. For every role × permission, try the real
 * operation in the database and compare with `can()`.
 */
import { beforeAll, describe, expect, test } from "vitest";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { as, createTestDb, createUser, user } from "./harness";
import { PERMISSIONS, can, type Permission } from "@/lib/workspace";
import type { Role } from "@/lib/constants";

const ROLES: Role[] = ["owner", "admin", "approver", "member", "viewer"];
let db: PGlite;
let ws: string;
const ids = {} as Record<Role | "other", string>;
let othersExpense: string;
let bill: string;

beforeAll(async () => {
  db = await createTestDb();
  for (const r of [...ROLES, "other"] as const) ids[r] = await createUser(db, `matrix-${r}`);
  ws = (await as(db, user(ids.owner), (tx) =>
    tx.query<{ id: string }>("select create_workspace('Matrix', 'business', 'KES') as id"),
  )).rows[0].id;
  for (const r of ROLES.filter((r) => r !== "owner")) {
    await db.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)", [ws, ids[r], r]);
  }
  await db.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')", [ws, ids.other]);
  othersExpense = (await as(db, user(ids.other), (tx) =>
    tx.query<{ id: string }>(
      "insert into expenses (workspace_id, amount_minor, currency, occurred_on, payee, method) values ($1, 100, 'KES', '2026-12-01', 'x', 'Cash') returning id",
      [ws],
    ),
  )).rows[0].id;
  bill = (await as(db, user(ids.owner), (tx) =>
    tx.query<{ id: string }>(
      "insert into bills (workspace_id, name, amount_minor, next_due_on, recurrence) values ($1, 'Rent', 100, '2027-01-01', 'monthly') returning id",
      [ws],
    ),
  )).rows[0].id;
});

/** Each probe performs the operation and returns true if the database allowed it (then rolls back). */
const PROBES: Record<Permission, (tx: Transaction, role: Role) => Promise<boolean>> = {
  "expense:create": async (tx) =>
    (await tx.query("insert into expenses (workspace_id, amount_minor, currency, occurred_on, payee, method) values ($1, 1, 'KES', '2026-12-01', 'p', 'Cash') returning 1", [ws])).rows.length === 1,
  "expense:edit-any": async (tx) =>
    (await tx.query<{ ok: boolean }>("select update_expense($1, 999, 'KES', 1, null, '2026-12-01', 'x', 'Cash', null, '{}', 'probe') as ok", [othersExpense])).rows[0].ok,
  "bill:pay": async (tx) =>
    (await tx.query("select pay_bill($1, 100, '2027-01-01', 'Cash', null)", [bill])).rows.length === 1,
  "bill:manage": async (tx) =>
    (await tx.query("insert into bills (workspace_id, name, amount_minor, next_due_on, recurrence) values ($1, 'B', 1, '2027-01-01', 'once') returning 1", [ws])).rows.length === 1,
  "method:manage": async (tx) =>
    (await tx.query("insert into payment_methods (workspace_id, name) values ($1, 'Probe till') returning 1", [ws])).rows.length === 1,
  "category:manage": async (tx) =>
    (await tx.query("insert into categories (workspace_id, name, color) values ($1, 'C', '#2a78d6') returning 1", [ws])).rows.length === 1,
  "member:invite": async (tx) =>
    (await tx.query("insert into invites (workspace_id, role) values ($1, 'member') returning 1", [ws])).rows.length === 1,
  "member:invite-admin": async (tx) =>
    (await tx.query("insert into invites (workspace_id, role) values ($1, 'admin') returning 1", [ws])).rows.length === 1,
  "member:manage": async (tx) =>
    (await tx.query("update memberships set role = 'viewer' where workspace_id = $1 and user_id = $2 returning 1", [ws, ids.other])).rows.length === 1,
  "workspace:settings": async (tx) =>
    (await tx.query("update workspaces set name = 'Renamed' where id = $1 returning 1", [ws])).rows.length === 1,
};

class Rollback extends Error {}

async function dbAllows(role: Role, permission: Permission): Promise<boolean> {
  let allowed = false;
  try {
    await as(db, user(ids[role]), async (tx) => {
      try {
        allowed = await PROBES[permission](tx, role);
      } catch {
        allowed = false;
      }
      throw new Rollback(); // never keep probe side effects
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return allowed;
}

const ALL_PERMISSIONS = [...new Set(Object.values(PERMISSIONS).flat())] as Permission[];

describe("permission matrix: TypeScript ⇔ Postgres", () => {
  test("every permission has a database probe", () => {
    expect(Object.keys(PROBES).sort()).toEqual([...ALL_PERMISSIONS].sort());
  });

  for (const role of ROLES) {
    for (const permission of Object.keys(PROBES) as Permission[]) {
      test(`${role} · ${permission}`, async () => {
        expect(await dbAllows(role, permission)).toBe(can(role, permission));
      });
    }
  }
});

/**
 * Milestone 1 gate: for every table × role × operation, what Row Level
 * Security allows must match this spec. The spec is the single readable
 * statement of "who can do what"; the probes try the real operation.
 *
 * "Allowed" means the statement succeeded AND touched at least one row
 * (RLS silently filters UPDATE/DELETE/SELECT rather than erroring).
 */
import { beforeAll, describe, expect, test } from "vitest";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { as, createTestDb, createUser, user } from "./harness";

const ROLES = ["owner", "admin", "approver", "member", "viewer", "outsider"] as const;
type R = (typeof ROLES)[number];
type Op = "select" | "insert" | "update" | "delete";

const MEMBERS: R[] = ["owner", "admin", "approver", "member", "viewer"];
const none: R[] = [];

/** Who may do what. Anything not listed is denied. */
const SPEC: Record<string, Record<Op, R[]>> = {
  workspaces:       { select: MEMBERS, insert: none, update: ["owner"], delete: none },
  memberships:      { select: MEMBERS, insert: none, update: ["owner"], delete: ["owner"] },
  invites:          { select: ["owner", "admin"], insert: ["owner", "admin"], update: ["owner", "admin"], delete: none },
  categories:       { select: MEMBERS, insert: ["owner", "admin"], update: ["owner", "admin"], delete: none },
  bills:            { select: MEMBERS, insert: ["owner", "admin"], update: ["owner", "admin"], delete: none },
  expenses:         { select: MEMBERS, insert: ["owner", "admin", "member"], update: ["owner", "admin"], delete: none },
  expense_versions: { select: MEMBERS, insert: none, update: none, delete: none },
  audit_log:        { select: MEMBERS, insert: none, update: none, delete: none },
  // Notifications and profiles are personal: each probe targets the caller's own row
  // (notifications) or another member's row (profiles).
  notifications:    { select: MEMBERS, insert: none, update: MEMBERS, delete: none },
  profiles:         { select: MEMBERS, insert: none, update: none, delete: none },
  payment_methods:  { select: MEMBERS, insert: ["owner", "admin"], update: ["owner", "admin"], delete: none },
  // Saved filters are personal: each probe targets the caller's own filter.
  saved_filters:    { select: MEMBERS, insert: MEMBERS, update: none, delete: MEMBERS },
};

let db: PGlite;
const ids = {} as Record<R | "target", string>;
const f = {} as {
  ws: string; category: string; bill: string; expense: string; invite: string; versionId: string; auditSeq: number;
  method: string;
};

beforeAll(async () => {
  db = await createTestDb();
  for (const r of [...ROLES, "target"] as const) ids[r] = await createUser(db, `tm-${r}`);
  f.ws = (await as(db, user(ids.owner), (tx) =>
    tx.query<{ id: string }>("select create_workspace('Matrix', 'organization', 'KES', 'Africa/Nairobi', 7) as id"),
  )).rows[0].id;
  for (const r of ["admin", "approver", "member", "viewer"] as const) {
    await db.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)", [f.ws, ids[r], r]);
  }
  // "target" is the member whose rows other people try to change.
  await db.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')", [f.ws, ids.target]);
  f.category = (await db.query<{ id: string }>("select id from categories where workspace_id = $1 limit 1", [f.ws])).rows[0].id;
  f.bill = (await as(db, user(ids.owner), (tx) =>
    tx.query<{ id: string }>("insert into bills (workspace_id, name, amount_minor, next_due_on, recurrence) values ($1, 'Rent', 100, '2027-01-01', 'monthly') returning id", [f.ws]),
  )).rows[0].id;
  f.expense = (await as(db, user(ids.target), (tx) =>
    tx.query<{ id: string }>("insert into expenses (workspace_id, amount_minor, currency, occurred_on, payee, method) values ($1, 100, 'KES', '2026-12-01', 'x', 'Cash') returning id", [f.ws]),
  )).rows[0].id;
  f.invite = (await as(db, user(ids.owner), (tx) =>
    tx.query<{ code: string }>("insert into invites (workspace_id, role) values ($1, 'member') returning code", [f.ws]),
  )).rows[0].code;
  f.versionId = (await db.query<{ id: string }>("select id from expense_versions where expense_id = $1", [f.expense])).rows[0].id;
  f.auditSeq = (await db.query<{ seq: number }>("select seq from audit_log where workspace_id = $1 limit 1", [f.ws])).rows[0].seq;
  f.method = (await as(db, user(ids.owner), (tx) =>
    tx.query<{ id: string }>("insert into payment_methods (workspace_id, name) values ($1, 'M-Pesa Till') returning id", [f.ws]),
  )).rows[0].id;
  // Everyone (outsider included) gets a saved filter of their own in this workspace.
  for (const r of ROLES) {
    await db.query("insert into saved_filters (workspace_id, user_id, name, query) values ($1, $2, 'Mine', 'q=x')", [f.ws, ids[r]]);
  }
  for (const r of ROLES) {
    await db.query(
      "insert into notifications (user_id, workspace_id, kind, title, body) values ($1, $2, 'test', 'T', 'B')",
      [ids[r], f.ws],
    );
  }
});

/** SQL for each table/op; `me` is the caller's id. Returns rows touched. */
function probe(table: string, op: Op, me: string): [string, unknown[]] {
  const ws = f.ws;
  const q: Record<string, Record<Op, [string, unknown[]]>> = {
    workspaces: {
      select: ["select 1 from workspaces where id = $1", [ws]],
      insert: ["insert into workspaces (name, type, created_by) values ('New one', 'family', $1) returning 1", [me]],
      update: ["update workspaces set name = 'Renamed' where id = $1 returning 1", [ws]],
      delete: ["delete from workspaces where id = $1 returning 1", [ws]],
    },
    memberships: {
      select: ["select 1 from memberships where workspace_id = $1", [ws]],
      insert: ["insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner') returning 1", [ws, me]],
      update: ["update memberships set role = 'viewer' where workspace_id = $1 and user_id = $2 returning 1", [ws, ids.target]],
      delete: ["delete from memberships where workspace_id = $1 and user_id = $2 returning 1", [ws, ids.target]],
    },
    invites: {
      select: ["select 1 from invites where code = $1", [f.invite]],
      insert: ["insert into invites (workspace_id, role) values ($1, 'viewer') returning 1", [ws]],
      update: ["update invites set revoked_at = now() where code = $1 returning 1", [f.invite]],
      delete: ["delete from invites where code = $1 returning 1", [f.invite]],
    },
    categories: {
      select: ["select 1 from categories where id = $1", [f.category]],
      insert: ["insert into categories (workspace_id, name, color) values ($1, 'New', '#2a78d6') returning 1", [ws]],
      update: ["update categories set name = 'Renamed' where id = $1 returning 1", [f.category]],
      delete: ["delete from categories where id = $1 returning 1", [f.category]],
    },
    bills: {
      select: ["select 1 from bills where id = $1", [f.bill]],
      insert: ["insert into bills (workspace_id, name, amount_minor, next_due_on, recurrence) values ($1, 'B', 1, '2027-01-01', 'once') returning 1", [ws]],
      update: ["update bills set name = 'Renamed' where id = $1 returning 1", [f.bill]],
      delete: ["delete from bills where id = $1 returning 1", [f.bill]],
    },
    expenses: {
      select: ["select 1 from expenses where id = $1", [f.expense]],
      insert: ["insert into expenses (workspace_id, amount_minor, currency, occurred_on, payee, method) values ($1, 1, 'KES', '2026-12-01', 'p', 'Cash') returning 1", [ws]],
      update: ["update expenses set payee = 'Changed' where id = $1 returning 1", [f.expense]], // someone else's expense
      delete: ["delete from expenses where id = $1 returning 1", [f.expense]],
    },
    expense_versions: {
      select: ["select 1 from expense_versions where id = $1", [f.versionId]],
      insert: ["insert into expense_versions (expense_id, version, amount_minor, currency, occurred_on, payee, method, status, change_type) values ($1, 99, 1, 'KES', '2026-12-01', 'p', 'Cash', 'active', 'edited') returning 1", [f.expense]],
      update: ["update expense_versions set payee = 'x' where id = $1 returning 1", [f.versionId]],
      delete: ["delete from expense_versions where id = $1 returning 1", [f.versionId]],
    },
    audit_log: {
      select: ["select 1 from audit_log where seq = $1", [f.auditSeq]],
      insert: ["insert into audit_log (workspace_id, entity_type, action) values ($1, 'x', 'x') returning 1", [ws]],
      update: ["update audit_log set action = 'x' where seq = $1 returning 1", [f.auditSeq]],
      delete: ["delete from audit_log where seq = $1 returning 1", [f.auditSeq]],
    },
    notifications: {
      select: ["select 1 from notifications where user_id = $1", [me]],
      insert: ["insert into notifications (user_id, workspace_id, kind, title, body) values ($1, $2, 'x', 'x', 'x') returning 1", [me, ws]],
      update: ["update notifications set read_at = now() where user_id = $1 returning 1", [me]],
      delete: ["delete from notifications where user_id = $1 returning 1", [me]],
    },
    payment_methods: {
      select: ["select 1 from payment_methods where id = $1", [f.method]],
      insert: ["insert into payment_methods (workspace_id, name) values ($1, 'Equity card 42') returning 1", [ws]],
      update: ["update payment_methods set archived = true where id = $1 returning 1", [f.method]],
      delete: ["delete from payment_methods where id = $1 returning 1", [f.method]],
    },
    saved_filters: {
      select: ["select 1 from saved_filters where user_id = $1", [me]],
      insert: ["insert into saved_filters (workspace_id, name, query) values ($1, 'New', 'q=y') returning 1", [ws]],
      update: ["update saved_filters set name = 'Renamed' where user_id = $1 returning 1", [me]],
      delete: ["delete from saved_filters where user_id = $1 returning 1", [me]],
    },
    profiles: {
      select: ["select 1 from profiles where id = $1", [ids.target]],
      insert: ["insert into profiles (id, name, email) values (gen_random_uuid(), 'x', 'x') returning 1", []],
      update: ["update profiles set name = 'Hijacked' where id = $1 returning 1", [ids.target]],
      delete: ["delete from profiles where id = $1 returning 1", [ids.target]],
    },
  };
  return q[table][op];
}

class Rollback extends Error {}

async function allowed(role: R, table: string, op: Op): Promise<boolean> {
  let ok = false;
  try {
    await as(db, user(ids[role]), async (tx: Transaction) => {
      const [sql, params] = probe(table, op, ids[role]);
      try {
        ok = (await tx.query(sql, params)).rows.length > 0;
      } catch {
        ok = false;
      }
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return ok;
}

describe("table × role × operation matrix", () => {
  for (const table of Object.keys(SPEC)) {
    for (const op of ["select", "insert", "update", "delete"] as const) {
      test(`${table}.${op}`, async () => {
        const actual: R[] = [];
        for (const role of ROLES) if (await allowed(role, table, op)) actual.push(role);
        expect(actual).toEqual(SPEC[table][op]);
      });
    }
  }
});

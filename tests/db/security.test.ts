/**
 * Database-level guarantees: row level security, roles, permanence and the
 * audit trail. These run against the real migrations in an in-process Postgres.
 */
import { beforeAll, describe, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { anon, as, createTestDb, createUser, rejects, service, user } from "./harness";

const PUBLIC_TABLES = [
  "profiles", "workspaces", "memberships", "invites", "categories",
  "bills", "expenses", "expense_versions", "audit_log", "notifications", "payment_methods", "saved_filters",
];

let db: PGlite;
const u: Record<"owner" | "admin" | "approver" | "member" | "viewer" | "outsider", string> = {} as never;
let ws: string;

async function insertExpense(userId: string, payee = "Shop", amount = 1000) {
  return as(db, user(userId), async (tx) => {
    const r = await tx.query<{ id: string }>(
      `insert into expenses (workspace_id, amount_minor, currency, occurred_on, payee, method)
       values ($1, $2, 'KES', '2026-12-01', $3, 'Cash') returning id`,
      [ws, amount, payee],
    );
    return r.rows[0].id;
  });
}

beforeAll(async () => {
  db = await createTestDb();
  for (const k of Object.keys({ owner: 1, admin: 1, approver: 1, member: 1, viewer: 1, outsider: 1 }) as (keyof typeof u)[]) {
    u[k] = await createUser(db, k);
  }
  ws = await as(db, user(u.owner), async (tx) => {
    const r = await tx.query<{ id: string }>("select create_workspace('Test Household', 'family', 'KES') as id");
    return r.rows[0].id;
  });
  // Add the other roles directly (invites are tested separately).
  for (const role of ["admin", "approver", "member", "viewer"] as const) {
    await db.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)", [ws, u[role], role]);
  }
});

describe("row level security", () => {
  test("is enabled on every public table", async () => {
    const r = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'`,
    );
    const off = r.rows.filter((t) => !t.relrowsecurity).map((t) => t.relname);
    expect(off).toEqual([]);
    expect(r.rows.map((t) => t.relname).sort()).toEqual([...PUBLIC_TABLES].sort());
  });

  test.each(PUBLIC_TABLES)("anonymous callers cannot read %s", async (table) => {
    await rejects(as(db, anon, (tx) => tx.query(`select * from ${table}`)), /permission denied/);
  });

  test("anonymous callers cannot call RPC functions", async () => {
    await rejects(
      as(db, anon, (tx) => tx.query("select create_workspace('x y', 'family', 'KES')")),
      /permission denied/,
    );
  });

  test("an outsider sees nothing of another workspace", async () => {
    await insertExpense(u.owner, "Visible to members only");
    const counts = await as(db, user(u.outsider), async (tx) => {
      const out: Record<string, number> = {};
      for (const t of ["workspaces", "memberships", "categories", "bills", "expenses", "expense_versions", "audit_log"]) {
        out[t] = (await tx.query(`select 1 from ${t}`)).rows.length;
      }
      out.totals = Number((await tx.query<{ total: string }>("select total from expense_totals($1)", [ws])).rows[0].total);
      return out;
    });
    expect(counts).toEqual({
      workspaces: 0, memberships: 0, categories: 0, bills: 0, expenses: 0, expense_versions: 0, audit_log: 0, totals: 0,
    });
  });

  test("members can see each other's profiles, outsiders cannot", async () => {
    const asViewer = await as(db, user(u.viewer), (tx) => tx.query("select id from profiles"));
    expect(asViewer.rows.length).toBe(5);
    const asOutsider = await as(db, user(u.outsider), (tx) => tx.query("select id from profiles"));
    expect(asOutsider.rows.length).toBe(1); // only themselves
  });
});

describe("workspace creation", () => {
  test("creates the owner membership and default categories", async () => {
    const r = await as(db, user(u.owner), (tx) =>
      tx.query<{ n: number }>("select count(*)::int as n from categories where workspace_id = $1", [ws]),
    );
    expect(r.rows[0].n).toBe(8);
  });

  test("workspaces cannot be inserted directly (only through create_workspace)", async () => {
    await rejects(
      as(db, user(u.owner), (tx) =>
        tx.query("insert into workspaces (name, type, created_by) values ('Sneaky', 'family', $1)", [u.owner]),
      ),
      /row-level security/,
    );
  });
});

describe("roles", () => {
  test.each([
    ["owner", true], ["admin", true], ["member", true], ["approver", false], ["viewer", false],
  ] as const)("%s may record an expense: %s", async (role, allowed) => {
    const p = insertExpense(u[role], `by ${role}`);
    if (allowed) await expect(p).resolves.toBeTypeOf("string");
    else await rejects(p, /row-level security/);
  });

  test("an expense cannot be recorded on someone else's behalf", async () => {
    // The caller's id always wins over a spoofed created_by.
    const r = await as(db, user(u.member), (tx) =>
      tx.query<{ created_by: string; updated_by: string }>(
        `insert into expenses (workspace_id, amount_minor, currency, occurred_on, payee, method, created_by, updated_by)
         values ($1, 100, 'KES', '2026-12-01', 'x', 'Cash', $2, $2) returning created_by, updated_by`,
        [ws, u.owner],
      ),
    );
    expect(r.rows[0]).toEqual({ created_by: u.member, updated_by: u.member });
  });

  test("members edit only their own expenses; admins edit any", async () => {
    const ownersExpense = await insertExpense(u.owner, "Owner's");
    const edit = (who: string) =>
      as(db, user(who), (tx) =>
        tx.query<{ ok: boolean }>(
          "select update_expense($1, 2000, 'KES', 1, null, '2026-12-01', 'Owner''s', 'Cash', null, '{}', 'Fix amount') as ok",
          [ownersExpense],
        ),
      );
    await rejects(edit(u.member), /only change expenses you recorded/);
    await rejects(edit(u.viewer), /only change expenses you recorded/);
    expect((await edit(u.admin)).rows[0].ok).toBe(true);
  });

  test.each(["member", "approver", "viewer"] as const)("%s cannot create categories", async (role) => {
    await rejects(
      as(db, user(u[role]), (tx) =>
        tx.query("insert into categories (workspace_id, name, color) values ($1, 'X', '#2a78d6')", [ws]),
      ),
      /row-level security/,
    );
  });

  test("only owners change roles", async () => {
    const change = (who: string) =>
      as(db, user(who), (tx) =>
        tx.query("update memberships set role = 'admin' where workspace_id = $1 and user_id = $2 returning 1", [ws, u.viewer]),
      );
    expect((await change(u.admin)).rows.length).toBe(0); // silently filtered by RLS
    expect((await change(u.owner)).rows.length).toBe(1);
    await db.query("update memberships set role = 'viewer' where workspace_id = $1 and user_id = $2", [ws, u.viewer]);
  });

  test("the last owner cannot be demoted or removed", async () => {
    await rejects(
      as(db, user(u.owner), (tx) =>
        tx.query("update memberships set role = 'admin' where workspace_id = $1 and user_id = $2", [ws, u.owner]),
      ),
      /at least one owner/,
    );
    await rejects(
      as(db, user(u.owner), (tx) =>
        tx.query("delete from memberships where workspace_id = $1 and user_id = $2", [ws, u.owner]),
      ),
      /at least one owner/,
    );
  });
});

describe("permanent history", () => {
  test("editing writes a version with the reason; a no-op edit writes nothing", async () => {
    const id = await insertExpense(u.member, "Naivas", 125050);
    const edit = (amount: number) =>
      as(db, user(u.member), (tx) =>
        tx.query<{ ok: boolean }>(
          "select update_expense($1, $2, 'KES', 1, null, '2026-12-01', 'Naivas', 'Cash', null, '{}', 'Receipt says 1,300') as ok",
          [id, amount],
        ),
      );
    expect((await edit(130000)).rows[0].ok).toBe(true);
    expect((await edit(130000)).rows[0].ok).toBe(false);
    const versions = await as(db, user(u.viewer), (tx) =>
      tx.query<{ version: number; amount_minor: string; change_type: string; change_note: string | null }>(
        "select version, amount_minor, change_type, change_note from expense_versions where expense_id = $1 order by version",
        [id],
      ),
    );
    expect(versions.rows.map((v) => [v.version, Number(v.amount_minor), v.change_type, v.change_note])).toEqual([
      [1, 125050, "created", null],
      [2, 130000, "edited", "Receipt says 1,300"],
    ]);
  });

  test("an edit needs a reason", async () => {
    const id = await insertExpense(u.member);
    await rejects(
      as(db, user(u.member), (tx) =>
        tx.query("select update_expense($1, 5, 'KES', 1, null, '2026-12-01', 'Shop', 'Cash', null, '{}', '')", [id]),
      ),
      /reason is required/,
    );
  });

  test("void and restore are versioned", async () => {
    const id = await insertExpense(u.member);
    const setStatus = (s: string) =>
      as(db, user(u.member), (tx) => tx.query("select set_expense_status($1, $2, 'Duplicate entry')", [id, s]));
    await setStatus("voided");
    await setStatus("active");
    const r = await db.query<{ change_type: string }>(
      "select change_type from expense_versions where expense_id = $1 order by version",
      [id],
    );
    expect(r.rows.map((x) => x.change_type)).toEqual(["created", "voided", "restored"]);
  });

  test("direct UPDATE still versions (no code path skips history)", async () => {
    const id = await insertExpense(u.admin);
    await as(db, user(u.admin), (tx) => tx.query("update expenses set payee = 'Renamed' where id = $1", [id]));
    const r = await db.query<{ n: number }>("select count(*)::int as n from expense_versions where expense_id = $1", [id]);
    expect(r.rows[0].n).toBe(2);
  });

  test("expense identity cannot be changed", async () => {
    const id = await insertExpense(u.admin);
    await rejects(
      as(db, user(u.admin), (tx) => tx.query("update expenses set created_by = $2 where id = $1", [id, u.member])),
      /identity is immutable/,
    );
  });

  test.each([
    ["authenticated owner", () => user(u.owner), /permission denied/],
    ["service role", () => service, /permanent/],
  ] as const)("%s cannot delete expenses", async (_label, who, pattern) => {
    await insertExpense(u.owner);
    await rejects(as(db, who(), (tx) => tx.query("delete from expenses")), pattern);
  });

  test("even the database superuser cannot delete or rewrite history", async () => {
    // Make sure every protected table has rows, so row triggers actually fire.
    await insertExpense(u.owner);
    await as(db, user(u.admin), (tx) =>
      tx.query("insert into bills (workspace_id, name, amount_minor, next_due_on, recurrence) values ($1, 'Water', 100, '2027-01-01', 'monthly')", [ws]),
    );
    await rejects(db.query("delete from expenses"), /permanent/);
    await rejects(db.query("update expense_versions set amount_minor = 1"), /immutable/);
    await rejects(db.query("delete from expense_versions"), /immutable/);
    await rejects(db.query("update audit_log set action = 'x'"), /append-only/);
    await rejects(db.query("delete from audit_log"), /append-only/);
    await rejects(db.query("delete from categories"), /archive them/);
    await rejects(db.query("delete from bills"), /stop them/);
  });

  test.each(["expenses", "expense_versions", "audit_log", "categories", "bills", "workspaces"])(
    "TRUNCATE %s is blocked",
    async (table) => {
      await rejects(db.query(`truncate ${table} cascade`), /permanent/);
    },
  );

  test("the audit log records who did what", async () => {
    const id = await insertExpense(u.member, "Audited");
    const r = await as(db, user(u.viewer), (tx) =>
      tx.query<{ actor_id: string; action: string }>(
        "select actor_id, action from audit_log where entity_type = 'expenses' and entity_id = $1",
        [id],
      ),
    );
    expect(r.rows).toEqual([{ actor_id: u.member, action: "insert" }]);
  });
});

describe("invites", () => {
  test("admins cannot invite admins; owners can", async () => {
    const invite = (who: string, role: string) =>
      as(db, user(who), (tx) => tx.query("insert into invites (workspace_id, role) values ($1, $2) returning code", [ws, role]));
    await rejects(invite(u.admin, "admin"), /row-level security/);
    await expect(invite(u.admin, "member")).resolves.toBeTruthy();
    await expect(invite(u.owner, "admin")).resolves.toBeTruthy();
    await rejects(invite(u.member, "viewer"), /row-level security/);
  });

  test("an outsider can preview and accept a valid invite, once", async () => {
    const code = (await as(db, user(u.owner), (tx) =>
      tx.query<{ code: string }>("insert into invites (workspace_id, role) values ($1, 'viewer') returning code", [ws]),
    )).rows[0].code;
    expect(code).toMatch(/^[0-9a-f]{24}$/);

    const newcomer = await createUser(db, "Newcomer");
    const preview = await as(db, user(newcomer), (tx) =>
      tx.query<{ workspace_name: string; role: string; valid: boolean; already_member: boolean }>(
        "select * from get_invite($1)", [code],
      ),
    );
    expect(preview.rows[0]).toMatchObject({ workspace_name: "Test Household", role: "viewer", valid: true, already_member: false });

    await as(db, user(newcomer), (tx) => tx.query("select accept_invite($1)", [code]));
    await as(db, user(newcomer), (tx) => tx.query("select accept_invite($1)", [code])); // idempotent
    const r = await db.query<{ role: string; uses: number }>(
      "select m.role, i.uses from memberships m, invites i where m.workspace_id = $1 and m.user_id = $2 and i.code = $3",
      [ws, newcomer, code],
    );
    expect(r.rows[0]).toEqual({ role: "viewer", uses: 1 });
  });

  test("revoked invites cannot be accepted", async () => {
    const code = (await as(db, user(u.owner), (tx) =>
      tx.query<{ code: string }>("insert into invites (workspace_id, role) values ($1, 'member') returning code", [ws]),
    )).rows[0].code;
    await as(db, user(u.owner), (tx) => tx.query("update invites set revoked_at = now() where code = $1", [code]));
    const late = await createUser(db, "Late");
    await rejects(as(db, user(late), (tx) => tx.query("select accept_invite($1)", [code])), /not valid/);
  });
});

describe("bills", () => {
  async function createBill(due: string, recurrence = "monthly") {
    return as(db, user(u.admin), async (tx) => {
      const r = await tx.query<{ id: string }>(
        `insert into bills (workspace_id, name, amount_minor, next_due_on, recurrence)
         values ($1, 'Rent', 2500000, $2, $3) returning id`,
        [ws, due, recurrence],
      );
      return r.rows[0].id;
    });
  }

  test("members can pay; viewers cannot", async () => {
    const bill = await createBill("2027-01-31");
    await rejects(
      as(db, user(u.viewer), (tx) => tx.query("select pay_bill($1, 2500000, '2027-01-30', 'Bank transfer', null)", [bill])),
      /permission/,
    );
    const r = await as(db, user(u.member), (tx) =>
      tx.query<{ id: string }>("select pay_bill($1, 2500000, '2027-01-30', 'Bank transfer', null) as id", [bill]),
    );
    const expense = await db.query<{ created_by: string; bill_id: string; payee: string }>(
      "select created_by, bill_id, payee from expenses where id = $1", [r.rows[0].id],
    );
    expect(expense.rows[0]).toEqual({ created_by: u.member, bill_id: bill, payee: "Rent" });
    // Jan 31 + 1 month clamps to the end of February.
    const due = await db.query<{ d: string }>("select next_due_on::text as d from bills where id = $1", [bill]);
    expect(due.rows[0].d).toBe("2027-02-28");
  });

  test("a one-time bill is closed after payment", async () => {
    const bill = await createBill("2027-03-10", "once");
    await as(db, user(u.member), (tx) => tx.query("select pay_bill($1, 100, '2027-03-10', 'Cash', null)", [bill]));
    const r = await db.query<{ active: boolean }>("select active from bills where id = $1", [bill]);
    expect(r.rows[0].active).toBe(false);
  });

  test("removing a member unassigns their bills", async () => {
    const temp = await createUser(db, "Temp");
    await db.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')", [ws, temp]);
    const bill = await createBill("2027-05-01");
    await db.query("update bills set assignee_id = $1 where id = $2", [temp, bill]);
    await as(db, user(u.owner), (tx) => tx.query("delete from memberships where workspace_id = $1 and user_id = $2", [ws, temp]));
    const r = await db.query<{ assignee_id: string | null }>("select assignee_id from bills where id = $1", [bill]);
    expect(r.rows[0].assignee_id).toBeNull();
  });
});

describe("notifications", () => {
  test("users may mark their own notifications read, and change nothing else", async () => {
    const r = await db.query<{ id: string }>(
      "insert into notifications (user_id, workspace_id, kind, title, body) values ($1, $2, 'test', 'T', 'B') returning id",
      [u.member, ws],
    );
    const id = r.rows[0].id;
    await as(db, user(u.member), (tx) => tx.query("update notifications set read_at = now() where id = $1", [id]));
    await rejects(
      as(db, user(u.member), (tx) => tx.query("update notifications set title = 'hacked' where id = $1", [id])),
      /permission denied/,
    );
    const others = await as(db, user(u.viewer), (tx) => tx.query("select 1 from notifications where id = $1", [id]));
    expect(others.rows.length).toBe(0);
  });
});

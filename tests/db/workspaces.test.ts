/** Milestone 1: workspace settings, archive, ownership transfer, former members. */
import { beforeAll, describe, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createTestDb, createUser, rejects, user } from "./harness";

let db: PGlite;
let owner: string, admin: string, member: string, viewer: string;

async function newWorkspace(by: string, name = "WS", tz = "Africa/Nairobi", fy = 1) {
  return (await as(db, user(by), (tx) =>
    tx.query<{ id: string }>("select create_workspace($1, 'family', 'KES', $2, $3) as id", [name, tz, fy]),
  )).rows[0].id;
}
const addMember = (ws: string, id: string, role: string) =>
  db.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)", [ws, id, role]);
const recordExpense = (ws: string, by: string, payee = "Shop") =>
  as(db, user(by), (tx) =>
    tx.query<{ id: string }>(
      "insert into expenses (workspace_id, amount_minor, currency, occurred_on, payee, method) values ($1, 100, 'KES', '2026-12-01', $2, 'Cash') returning id",
      [ws, payee],
    ),
  ).then((r) => r.rows[0].id);

beforeAll(async () => {
  db = await createTestDb();
  owner = await createUser(db, "Owner");
  admin = await createUser(db, "Admin");
  member = await createUser(db, "Brian");
  viewer = await createUser(db, "Viewer");
});

describe("workspace settings", () => {
  test("stores timezone and fiscal-year start", async () => {
    const ws = await newWorkspace(owner, "Settings", "Africa/Nairobi", 7);
    const r = await db.query<{ timezone: string; fiscal_year_start: number }>(
      "select timezone, fiscal_year_start from workspaces where id = $1", [ws],
    );
    expect(r.rows[0]).toEqual({ timezone: "Africa/Nairobi", fiscal_year_start: 7 });
  });

  test("rejects an unknown timezone", async () => {
    await rejects(newWorkspace(owner, "Bad TZ", "Mars/Olympus_Mons"), /Unknown timezone/);
    const ws = await newWorkspace(owner, "Fix TZ");
    await rejects(
      as(db, user(owner), (tx) => tx.query("update workspaces set timezone = 'Nowhere/City' where id = $1", [ws])),
      /Unknown timezone/,
    );
  });

  test("rejects a fiscal-year start outside 1–12", async () => {
    await rejects(newWorkspace(owner, "Bad FY", "UTC", 13), /check constraint/);
  });
});

describe("transfer ownership", () => {
  test("the new owner becomes owner and the old owner becomes admin", async () => {
    const ws = await newWorkspace(owner, "Transfer");
    await addMember(ws, member, "member");
    await as(db, user(owner), (tx) => tx.query("select transfer_ownership($1, $2)", [ws, member]));
    const roles = await db.query<{ user_id: string; role: string }>(
      "select user_id, role from memberships where workspace_id = $1 order by role", [ws],
    );
    expect(Object.fromEntries(roles.rows.map((r) => [r.user_id, r.role]))).toEqual({ [owner]: "admin", [member]: "owner" });
  });

  test("only an owner can transfer, and only to a member", async () => {
    const ws = await newWorkspace(owner, "Transfer 2");
    await addMember(ws, admin, "admin");
    await rejects(as(db, user(admin), (tx) => tx.query("select transfer_ownership($1, $2)", [ws, admin])), /Only an owner/);
    await rejects(as(db, user(owner), (tx) => tx.query("select transfer_ownership($1, $2)", [ws, viewer])), /not a member/);
    await rejects(as(db, user(owner), (tx) => tx.query("select transfer_ownership($1, $2)", [ws, owner])), /another member/);
  });
});

describe("archive instead of delete", () => {
  test("an archived workspace is read-only for everyone, and the owner can restore it", async () => {
    const ws = await newWorkspace(owner, "Archive me");
    await addMember(ws, member, "member");
    const before = await recordExpense(ws, member);

    await rejects(as(db, user(member), (tx) => tx.query("select set_workspace_archived($1, true)", [ws])), /Only owners/);
    await as(db, user(owner), (tx) => tx.query("select set_workspace_archived($1, true)", [ws]));

    // Reads still work…
    const seen = await as(db, user(member), (tx) => tx.query("select 1 from expenses where id = $1", [before]));
    expect(seen.rows.length).toBe(1);
    // …but nothing can be written, not even by the owner.
    await rejects(recordExpense(ws, member), /row-level security/);
    await rejects(recordExpense(ws, owner), /row-level security/);
    const renamed = await as(db, user(owner), (tx) => tx.query("update workspaces set name = 'x' where id = $1 returning 1", [ws]));
    expect(renamed.rows.length).toBe(0);

    await as(db, user(owner), (tx) => tx.query("select set_workspace_archived($1, false)", [ws]));
    await expect(recordExpense(ws, member)).resolves.toBeTypeOf("string");
  });
});

describe("former members", () => {
  test("their name stays visible on the history they left behind", async () => {
    const ws = await newWorkspace(owner, "Leavers");
    await addMember(ws, member, "member");
    await addMember(ws, viewer, "viewer");
    const expense = await recordExpense(ws, member, "Naivas");
    await as(db, user(owner), (tx) => tx.query("delete from memberships where workspace_id = $1 and user_id = $2", [ws, member]));

    const r = await as(db, user(viewer), (tx) =>
      tx.query<{ name: string }>(
        "select p.name from expenses e join profiles p on p.id = e.created_by where e.id = $1", [expense],
      ),
    );
    expect(r.rows).toEqual([{ name: "Brian" }]);
  });

  test("someone removed before doing anything is still named in the activity log", async () => {
    const silent = await createUser(db, "Silent Sam");
    const ws = await newWorkspace(owner, "Quiet");
    await addMember(ws, silent, "viewer");
    await as(db, user(owner), (tx) => tx.query("delete from memberships where workspace_id = $1 and user_id = $2", [ws, silent]));
    const r = await as(db, user(owner), (tx) => tx.query<{ name: string }>("select name from profiles where id = $1", [silent]));
    expect(r.rows).toEqual([{ name: "Silent Sam" }]);
  });

  test("strangers still can't see each other", async () => {
    const stranger = await createUser(db, "Stranger");
    await newWorkspace(stranger, "Elsewhere");
    const r = await as(db, user(stranger), (tx) => tx.query("select 1 from profiles where id = $1", [member]));
    expect(r.rows.length).toBe(0);
  });
});

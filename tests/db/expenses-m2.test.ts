/** Milestone 2: multi-currency, tags, currency lock, duplicates, totals. */
import { beforeAll, describe, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createTestDb, createUser, rejects, user } from "./harness";
import { convertMinor, currencyExponent, CURRENCIES } from "@/lib/money";

let db: PGlite;
let owner: string, member: string;
let ws: string;

type ExpenseIn = { amount: number; currency?: string; rate?: number; payee?: string; date?: string; tags?: string[] };

async function insert(by: string, e: ExpenseIn, workspace = ws) {
  const r = await as(db, user(by), (tx) =>
    tx.query<{ id: string; base_amount_minor: string; fx_rate: string }>(
      `insert into expenses (workspace_id, amount_minor, currency, fx_rate, occurred_on, payee, method, tags)
       values ($1, $2, $3, $4, $5, $6, 'Cash', $7) returning id, base_amount_minor, fx_rate`,
      [workspace, e.amount, e.currency ?? "KES", e.rate ?? 1, e.date ?? "2026-12-10", e.payee ?? "Shop", e.tags ?? []],
    ),
  );
  return { id: r.rows[0].id, base: Number(r.rows[0].base_amount_minor), rate: Number(r.rows[0].fx_rate) };
}

beforeAll(async () => {
  db = await createTestDb();
  owner = await createUser(db, "Owner");
  member = await createUser(db, "Member");
  ws = (await as(db, user(owner), (tx) =>
    tx.query<{ id: string }>("select create_workspace('M2', 'family', 'KES', 'Africa/Nairobi', 1) as id"),
  )).rows[0].id;
  await db.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')", [ws, member]);
});

describe("SQL and TypeScript agree", () => {
  test("currency precision for every offered currency and every special case", async () => {
    const codes = [...new Set([...CURRENCIES, "BIF", "CLP", "ISK", "KRW", "VND", "XPF", "IQD", "JOD", "LYD", "TND"])];
    const r = await db.query<{ code: string; e: number }>(
      "select code, currency_exponent(code) as e from unnest($1::text[]) code", [codes],
    );
    for (const row of r.rows) expect([row.code, row.e]).toEqual([row.code, currencyExponent(row.code)]);
  });

  test.each([
    [2000, "USD", "KES", 129.45],
    [1999, "USD", "KES", 129.45],
    [1500, "JPY", "KES", 0.8634],
    [1000, "BHD", "KES", 343.2],
    [100, "KES", "JPY", 1.158],
    [123457, "EUR", "KES", 140.123456],
    [5, "USD", "KES", 0.5],
  ])("convert %i %s → %s at %f", async (minor, from, to, rate) => {
    const r = await db.query<{ v: string }>("select convert_minor($1, $2, $3, $4) as v", [minor, from, to, rate]);
    expect(Number(r.rows[0].v)).toBe(convertMinor(minor, from, to, rate));
  });
});

describe("multi-currency expenses", () => {
  test("a USD expense in a KES workspace stores its rate and KES value", async () => {
    const e = await insert(member, { amount: 2000, currency: "USD", rate: 129.45 });
    expect(e).toMatchObject({ base: 258900, rate: 129.45 });
  });

  test("a same-currency expense always has rate 1, whatever was sent", async () => {
    const e = await insert(member, { amount: 5000, currency: "KES", rate: 7 });
    expect(e).toMatchObject({ base: 5000, rate: 1 });
  });

  test("editing currency, rate and tags writes a full version and recomputes the value", async () => {
    const e = await insert(member, { amount: 1000, currency: "USD", rate: 130 });
    const edit = (rate: number, tags: string[]) =>
      as(db, user(member), (tx) =>
        tx.query<{ ok: boolean }>(
          "select update_expense($1, 1000, 'USD', $2, null, '2026-12-10', 'Shop', 'Cash', null, $3, 'Bank rate was different') as ok",
          [e.id, rate, tags],
        ),
      ).then((r) => r.rows[0].ok);
    expect(await edit(128.5, ["trip"])).toBe(true);
    expect(await edit(128.5, ["trip"])).toBe(false); // nothing changed
    const v = await db.query<{ version: number; fx_rate: string; base_amount_minor: string; tags: string[]; change_note: string | null }>(
      "select version, fx_rate, base_amount_minor, tags, change_note from expense_versions where expense_id = $1 order by version",
      [e.id],
    );
    expect(v.rows.map((x) => [x.version, Number(x.fx_rate), Number(x.base_amount_minor), x.tags, x.change_note])).toEqual([
      [1, 130, 130000, [], null],
      [2, 128.5, 128500, ["trip"], "Bank rate was different"],
    ]);
  });

  test("totals add up the workspace-currency values", async () => {
    const other = (await as(db, user(owner), (tx) =>
      tx.query<{ id: string }>("select create_workspace('Totals', 'family', 'KES') as id"),
    )).rows[0].id;
    await insert(owner, { amount: 100000, currency: "KES" }, other); // KES 1,000
    await insert(owner, { amount: 1000, currency: "USD", rate: 130 }, other); // $10 → KES 1,300
    const r = await as(db, user(owner), (tx) =>
      tx.query<{ total: string; count: string }>("select * from expense_totals($1)", [other]),
    );
    expect([Number(r.rows[0].total), Number(r.rows[0].count)]).toEqual([230000, 2]);
  });
});

describe("tags", () => {
  test("are filterable", async () => {
    const other = (await as(db, user(owner), (tx) =>
      tx.query<{ id: string }>("select create_workspace('Tags', 'family', 'KES') as id"),
    )).rows[0].id;
    await insert(owner, { amount: 100, tags: ["trip-mombasa"] }, other);
    await insert(owner, { amount: 200, tags: ["trip-mombasa", "family"] }, other);
    await insert(owner, { amount: 400 }, other);
    const r = await as(db, user(owner), (tx) =>
      tx.query<{ total: string }>("select total from expense_totals($1, p_tag => 'trip-mombasa')", [other]),
    );
    expect(Number(r.rows[0].total)).toBe(300);
  });

  test.each([
    [["Trip"], "uppercase"],
    [["two words"], "spaces"],
    [["-leading"], "leading hyphen"],
    [Array.from({ length: 11 }, (_, i) => `t${i}`), "more than 10"],
  ])("reject %j (%s)", async (tags) => {
    await rejects(insert(member, { amount: 100, tags }), /check constraint|valid_tags/);
  });
});

describe("workspace currency lock", () => {
  test("currency can change until the first expense, then not", async () => {
    const w = (await as(db, user(owner), (tx) =>
      tx.query<{ id: string }>("select create_workspace('Lock', 'family', 'USD') as id"),
    )).rows[0].id;
    await as(db, user(owner), (tx) => tx.query("update workspaces set currency = 'KES' where id = $1", [w]));
    await insert(owner, { amount: 100 }, w);
    await rejects(
      as(db, user(owner), (tx) => tx.query("update workspaces set currency = 'USD' where id = $1", [w])),
      /currency can't change/,
    );
  });
});

describe("duplicate detection", () => {
  test("finds the same amount and payee within 2 days, ignoring case, spacing and archived ones", async () => {
    const w = (await as(db, user(owner), (tx) =>
      tx.query<{ id: string }>("select create_workspace('Dupes', 'family', 'KES') as id"),
    )).rows[0].id;
    const a = await insert(owner, { amount: 125050, payee: "Naivas  Supermarket", date: "2026-12-10" }, w);
    await insert(owner, { amount: 125050, payee: "Naivas Supermarket", date: "2026-12-20" }, w); // too far
    await insert(owner, { amount: 999, payee: "Naivas Supermarket", date: "2026-12-10" }, w); // other amount
    const archived = await insert(owner, { amount: 125050, payee: "naivas supermarket", date: "2026-12-11" }, w);
    await as(db, user(owner), (tx) => tx.query("select set_expense_status($1, 'voided', 'Duplicate')", [archived.id]));

    const find = (date: string) =>
      as(db, user(owner), (tx) =>
        tx.query<{ id: string }>(
          "select id from find_duplicate_expenses($1, 125050, 'KES', ' NAIVAS supermarket ', $2)", [w, date],
        ),
      ).then((r) => r.rows.map((x) => x.id));
    expect(await find("2026-12-12")).toEqual([a.id]);
    expect(await find("2026-12-13")).toEqual([]);
  });
});

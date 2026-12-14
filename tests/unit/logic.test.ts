import { describe, expect, test } from "vitest";
import { formatMoney, parseAmountToCents, parseTimestamp } from "@/lib/format";
import { addMonths, isValidISODate, isValidTimeZone, nextOccurrence, todayIn } from "@/lib/dates";
import { reminderFor } from "@/lib/reminder-text";
import { describeAudit } from "@/lib/audit";

describe("parseAmountToCents", () => {
  test.each([
    ["1250.50", 125050],
    ["1,250.50", 125050],
    [" 99 ", 9900],
    ["0.01", 1],
    ["1000000", 100000000],
  ])("%s → %i", (input, expected) => expect(parseAmountToCents(input)).toBe(expected));

  test.each(["", "0", "-5", "abc", "1.234", "1e5", "12..3"])("rejects %j", (input) => {
    expect(parseAmountToCents(input)).toBeNull();
  });
});

describe("parseTimestamp", () => {
  test("Postgres timestamptz keeps its offset", () => {
    expect(parseTimestamp("2026-12-01T10:00:00+03:00").toISOString()).toBe("2026-12-01T07:00:00.000Z");
    expect(parseTimestamp("2026-12-01T10:00:00.123456+00:00").toISOString()).toBe("2026-12-01T10:00:00.123Z");
  });
  test("zone-less timestamps are treated as UTC", () => {
    expect(parseTimestamp("2026-12-01 10:00:00").toISOString()).toBe("2026-12-01T10:00:00.000Z");
  });
});

describe("dates", () => {
  test("month math clamps to the end of the month", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29"); // leap year
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
  });
  test("next occurrence", () => {
    expect(nextOccurrence("2026-12-01", "weekly")).toBe("2026-12-08");
    expect(nextOccurrence("2026-11-30", "quarterly")).toBe("2027-02-28");
    expect(nextOccurrence("2028-02-29", "yearly")).toBe("2029-02-28");
    expect(nextOccurrence("2026-12-01", "once")).toBeNull();
  });
  test("today depends on the workspace timezone", () => {
    // 22:30 UTC on 31 Dec is already New Year's Day in Nairobi (UTC+3).
    const now = new Date("2026-12-31T22:30:00Z");
    expect(todayIn("UTC", now)).toBe("2026-12-31");
    expect(todayIn("Africa/Nairobi", now)).toBe("2027-01-01");
    expect(todayIn("America/New_York", now)).toBe("2026-12-31");
  });
  test("timezone validation", () => {
    expect(isValidTimeZone("Africa/Nairobi")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus_Mons")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
  test("date validation", () => {
    expect(isValidISODate("2026-02-29")).toBe(false);
    expect(isValidISODate("2028-02-29")).toBe(true);
    expect(isValidISODate("2026-13-01")).toBe(false);
  });
});

describe("reminderFor", () => {
  const bill = { name: "Rent", amount_minor: 2500000, next_due_on: "2026-12-10", remind_days_before: 3 };
  test.each([
    ["2026-12-06", null],
    ["2026-12-07", "upcoming"],
    ["2026-12-09", "upcoming"],
    ["2026-12-10", "due-today"],
    ["2026-12-11", "overdue-0"],
    ["2026-12-13", "overdue-1"], // re-nudged 3 days later
    ["2026-12-16", "overdue-2"],
  ])("on %s → %s", (onDate, stage) => {
    expect(reminderFor(bill, "KES", onDate)?.stage ?? null).toBe(stage);
  });
  test("wording is specific", () => {
    expect(reminderFor(bill, "KES", "2026-12-09")?.title).toMatch(/^Rent \(KES\s?25,000\.00\) is due in 1 day$/);
  });
});

describe("describeAudit", () => {
  const names = new Map([["u1", "Grace"], ["u2", "Brian"]]);
  const expense = { id: "e1", payee: "Naivas", amount_minor: 125050, status: "active", occurred_on: "2026-12-01", method: "Cash" };

  test("expense recorded, edited, voided", () => {
    expect(describeAudit({ entity_type: "expenses", entity_id: "e1", action: "insert", old_data: null, new_data: expense }, "KES", names))
      .toEqual({ summary: `recorded ${formatMoney(125050, "KES")} to Naivas`, href: "/transactions/e1" });
    const edited = describeAudit(
      { entity_type: "expenses", entity_id: "e1", action: "update", old_data: expense, new_data: { ...expense, amount_minor: 130000 } },
      "KES", names,
    );
    expect(edited.summary).toContain(`amount ${formatMoney(125050, "KES")} → ${formatMoney(130000, "KES")}`);
    const voided = describeAudit(
      { entity_type: "expenses", entity_id: "e1", action: "update", old_data: expense, new_data: { ...expense, status: "voided" } },
      "KES", names,
    );
    expect(voided.summary).toBe(`voided ${formatMoney(125050, "KES")} to Naivas`);
  });

  test("membership changes name the right person", () => {
    const m = { workspace_id: "w", user_id: "u2", role: "member" };
    expect(describeAudit({ entity_type: "memberships", entity_id: "u2", action: "insert", old_data: null, new_data: m, actor_id: "u2" }, "KES", names).summary)
      .toBe("joined as member");
    expect(describeAudit({ entity_type: "memberships", entity_id: "u2", action: "update", old_data: m, new_data: { ...m, role: "viewer" }, actor_id: "u1" }, "KES", names).summary)
      .toBe("changed Brian's role from member to viewer");
    expect(describeAudit({ entity_type: "memberships", entity_id: "u2", action: "delete", old_data: m, new_data: null, actor_id: "u1" }, "KES", names).summary)
      .toBe("removed Brian from the workspace");
    expect(describeAudit({ entity_type: "memberships", entity_id: "u9", action: "delete", old_data: { ...m, user_id: "u9" }, new_data: null, actor_id: "u1" }, "KES", names).summary)
      .toBe("removed a former member from the workspace");
  });

  test("bill roll-forward after payment", () => {
    const b = { id: "b1", name: "Rent", amount_minor: 1, recurrence: "monthly", next_due_on: "2026-12-10", active: true };
    expect(describeAudit({ entity_type: "bills", entity_id: "b1", action: "update", old_data: b, new_data: { ...b, next_due_on: "2027-01-10" } }, "KES", names).summary)
      .toMatch(/^Rent \(due .+\) — next due .+$/);
  });
});

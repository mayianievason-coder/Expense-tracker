import { describe, expect, test } from "vitest";
import { amountToInput, convertMinor, currencyExponent, formatMoney, parseAmount, parseRate } from "@/lib/money";
import { parseQuickAdd, type QuickAddResult } from "@/lib/quick-add";

describe("currency precision", () => {
  test.each([
    ["KES", 2], ["USD", 2], ["JPY", 0], ["UGX", 0], ["RWF", 0], ["BHD", 3], ["KWD", 3],
  ])("%s has %i decimals", (code, e) => expect(currencyExponent(code)).toBe(e));
});

describe("parseAmount", () => {
  test.each([
    ["1,250.50", "KES", 125050],
    ["1250.5", "USD", 125050],
    ["0.01", "USD", 1],
    ["1500", "JPY", 1500],
    ["12.345", "BHD", 12345],
    ["12.3", "BHD", 12300],
    ["2,000", "UGX", 2000],
  ])("%s %s → %i minor units", (input, ccy, expected) => expect(parseAmount(input, ccy)).toBe(expected));

  test.each([
    ["1.5", "JPY"], // yen has no decimals
    ["1.2345", "BHD"], // fils go to 3 places
    ["1.234", "KES"],
    ["0", "KES"], ["-5", "KES"], ["abc", "KES"], ["", "KES"], ["1e5", "KES"],
  ])("rejects %j in %s", (input, ccy) => expect(parseAmount(input, ccy)).toBeNull());

  test("no floating-point drift on awkward values", () => {
    expect(parseAmount("0.29", "USD")).toBe(29); // 0.29 * 100 = 28.999… in floating point
    expect(parseAmount("1.15", "KES")).toBe(115);
  });
});

describe("formatting and round-trips", () => {
  test("uses each currency's precision", () => {
    expect(formatMoney(1500, "JPY")).toMatch(/1,500(?!\.)/);
    expect(formatMoney(12345, "BHD")).toMatch(/12\.345/);
    expect(formatMoney(125050, "KES")).toMatch(/1,250\.50/);
  });
  test.each([[125050, "KES", "1250.50"], [1500, "JPY", "1500"], [12345, "BHD", "12.345"]])(
    "%i %s → input %s",
    (minor, ccy, text) => {
      expect(amountToInput(minor, ccy)).toBe(text);
      expect(parseAmount(text, ccy)).toBe(minor);
    },
  );
});

describe("convertMinor (FX)", () => {
  test.each([
    // [minor, from, to, rate, expected]
    [2000, "USD", "KES", 129.45, 258900], // $20.00 at 129.45 = KES 2,589.00
    [1999, "USD", "KES", 129.45, 258771], // 19.99 × 129.45 = 2587.7055 → 2587.71
    [1500, "JPY", "KES", 0.8634, 129510], // ¥1,500 → KES 1,295.10
    [1000, "BHD", "KES", 343.2, 34320], // BHD 1.000 → KES 343.20
    [100, "KES", "JPY", 1.158, 1], // KES 1.00 → ¥1.158 → ¥1
    [125, "KES", "USD", 0.01, 1], // KES 1.25 → $0.0125 → $0.01
    [250, "USD", "KES", 1, 250],
  ])("%i %s → %s at %f = %i", (minor, from, to, rate, expected) => {
    expect(convertMinor(minor, from, to, rate)).toBe(expected);
  });
  test("parseRate", () => {
    expect(parseRate("129.45")).toBe(129.45);
    expect(parseRate("1,000.5")).toBe(1000.5);
    expect(parseRate("0")).toBeNull();
    expect(parseRate("-1")).toBeNull();
    expect(parseRate("abc")).toBeNull();
  });
});

describe("quick add", () => {
  const today = "2026-12-16"; // a Wednesday
  const ctx = {
    today,
    categories: [
      { id: "groc", name: "Groceries" }, { id: "dine", name: "Dining out" }, { id: "trans", name: "Transport" },
      { id: "util", name: "Utilities" }, { id: "house", name: "Housing" }, { id: "school", name: "School fees" },
    ],
    customMethods: ["Equity card 42", "M-Pesa Till"],
  };
  const P = (text: string) => parseQuickAdd(text, ctx);
  const has = (r: QuickAddResult, expected: Partial<QuickAddResult>) => expect(r).toMatchObject(expected);

  test.each<[string, Partial<QuickAddResult>]>([
    ["1200 lunch mpesa", { amount: "1200", payee: "Lunch", method: "Mobile money", categoryId: "dine" }],
    ["lunch 1,200 cash", { amount: "1200", payee: "Lunch", method: "Cash" }],
    ["KES 500 matatu", { amount: "500", currency: "KES", payee: "Matatu", categoryId: "trans" }],
    ["500 ksh naivas", { amount: "500", currency: "KES", payee: "Naivas", categoryId: "groc" }],
    ["ksh500 airtime", { amount: "500", currency: "KES", payee: "Airtime", categoryId: "util" }],
    ["$20 netflix card", { amount: "20", currency: "USD", payee: "Netflix", method: "Card" }],
    ["20 usd spotify", { amount: "20", currency: "USD", payee: "Spotify" }],
    ["1.5k groceries carrefour", { amount: "1500", payee: "Groceries carrefour", categoryId: "groc" }],
    ["uber 450 yesterday", { amount: "450", payee: "Uber", date: "2026-12-15", categoryId: "trans" }],
    ["kplc tokens 2000 m-pesa", { amount: "2000", payee: "Kplc tokens", method: "Mobile money", categoryId: "util" }],
    ["paid rent 45,000 bank transfer", { amount: "45000", payee: "Rent", method: "Bank transfer", categoryId: "house" }],
    ["school fees 68000 via rtgs #term1", { amount: "68000", payee: "School fees", method: "Bank transfer", categoryId: "school", tags: ["term1"] }],
    ["coffee 350 on friday", { amount: "350", payee: "Coffee", date: "2026-12-11", categoryId: "dine" }],
    ["fuel 3000 last monday", { amount: "3000", payee: "Fuel", date: "2026-12-14" }],
    ["fuel 3000 wednesday", { amount: "3000", date: "2026-12-16" }], // today is Wednesday
    ["pharmacy 800 3 dec", { amount: "800", payee: "Pharmacy", date: "2026-12-03" }],
    ["dec 20 gift 1000", { amount: "1000", payee: "Gift", date: "2025-12-20" }], // future date → last year
    ["water bill 650 5/12", { amount: "650", payee: "Water bill", date: "2026-12-05", categoryId: "util" }],
    ["supplies 1200 2 days ago", { amount: "1200", payee: "Supplies", date: "2026-12-14" }],
    ["printer ink 2,450.50 equity card 42", { amount: "2450.5", payee: "Printer ink", method: "Equity card 42" }],
    ["snacks 200 m-pesa till", { amount: "200", payee: "Snacks", method: "M-Pesa Till" }],
    ["500/= boda boda", { amount: "500", payee: "Boda boda", categoryId: "trans" }],
    ["#trip-mombasa sgr ticket 1500 #family", { amount: "1500", payee: "Sgr ticket", tags: ["trip-mombasa", "family"] }],
    ["at java house 900 for breakfast", { amount: "900", payee: "Java house 900 for breakfast".replace(" 900", "") }],
    ["groceries", { payee: "Groceries", categoryId: "groc" }],
  ])("%j", (text, expected) => has(P(text), expected));

  test("an amount-less line still fills the payee and nothing else", () => {
    const r = P("lunch with team");
    expect(r.amount).toBeUndefined();
    expect(r.payee).toBe("Lunch with team");
  });

  test("a currency word not next to the amount is left in the payee", () => {
    const r = P("try 300 new place"); // "TRY" is the Turkish lira code
    expect(r.currency).toBeUndefined();
    expect(r.payee).toBe("Try new place");
  });
});

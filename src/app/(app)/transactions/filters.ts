import type { ExpenseFilters } from "@/lib/queries";
import { isValidISODate } from "@/lib/dates";

type SP = Record<string, string | string[] | undefined>;

/** URL → filters. The URL says "archived"; the database stores "voided". */
export function parseExpenseFilters(sp: SP): ExpenseFilters {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  const status = s("status");
  const tag = s("tag").replace(/^#/, "").toLowerCase();
  return {
    from: isValidISODate(s("from")) ? s("from") : undefined,
    to: isValidISODate(s("to")) ? s("to") : undefined,
    category: s("category") || undefined,
    member: s("member") || undefined,
    q: s("q").slice(0, 100) || undefined,
    tag: /^[a-z0-9][a-z0-9-]{0,29}$/.test(tag) ? tag : undefined,
    status: status === "archived" ? "voided" : status === "all" ? "all" : "active",
  };
}

/** Filters → URL query (without the page cursor). */
export function filtersToQuery(f: ExpenseFilters): string {
  const p = new URLSearchParams();
  for (const k of ["q", "from", "to", "category", "member", "tag"] as const) if (f[k]) p.set(k, f[k]!);
  if (f.status === "voided") p.set("status", "archived");
  else if (f.status === "all") p.set("status", "all");
  return p.toString();
}

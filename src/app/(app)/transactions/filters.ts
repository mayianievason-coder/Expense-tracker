import type { TxFilters } from "@/lib/queries";
import { isValidISODate } from "@/lib/dates";

export function parseTxFilters(sp: Record<string, string | string[] | undefined>): TxFilters {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  const status = s("status");
  return {
    from: isValidISODate(s("from")) ? s("from") : undefined,
    to: isValidISODate(s("to")) ? s("to") : undefined,
    category: s("category") || undefined,
    member: s("member") || undefined,
    q: s("q").slice(0, 100) || undefined,
    status: status === "voided" || status === "all" ? status : "active",
  };
}

export function filtersToQuery(f: TxFilters): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v && !(k === "status" && v === "active")) p.set(k, v);
  return p.toString();
}

// Calendar-date helpers. Dates are stored as local "YYYY-MM-DD" strings.

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Today in the current runtime's timezone. Use in the browser (form defaults). */
export function today(): string {
  return toISODate(new Date());
}

/**
 * Today's date in an IANA timezone, e.g. "Africa/Nairobi". Use on the server:
 * Vercel runs in UTC, so a Nairobi workspace's "today" starts 3 hours earlier.
 */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function isValidISODate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return toISODate(parseISODate(s)) === s;
}

export function addDays(iso: string, days: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

/** Add months, clamping to the end of the month (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const target = new Date(y, m - 1 + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d, lastDay));
  return toISODate(target);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((parseISODate(toIso).getTime() - parseISODate(fromIso).getTime()) / 86_400_000);
}

export function monthStart(iso: string): string {
  return iso.slice(0, 7) + "-01";
}

export function monthEnd(iso: string): string {
  return addDays(addMonths(monthStart(iso), 1), -1);
}

export function monthLabel(iso: string, short = false): string {
  return parseISODate(monthStart(iso)).toLocaleDateString(undefined, {
    month: short ? "short" : "long",
    year: short ? undefined : "numeric",
  });
}

export type Recurrence = "once" | "weekly" | "monthly" | "quarterly" | "yearly";

export const RECURRENCE_LABELS: Record<Recurrence, string> = {
  once: "One-time",
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
};

export function nextOccurrence(iso: string, recurrence: Recurrence): string | null {
  switch (recurrence) {
    case "once":
      return null;
    case "weekly":
      return addDays(iso, 7);
    case "monthly":
      return addMonths(iso, 1);
    case "quarterly":
      return addMonths(iso, 3);
    case "yearly":
      return addMonths(iso, 12);
  }
}

/** True for IANA timezone names the runtime knows, e.g. "Africa/Nairobi". */
export function isValidTimeZone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** IANA timezones for pickers, UTC first. Built on the server so the list is stable. */
export function listTimeZones(): string[] {
  return ["UTC", ...Intl.supportedValuesOf("timeZone").filter((tz) => tz !== "UTC")];
}

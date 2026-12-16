// Quick add: turn one line like "1200 lunch mpesa yesterday #team" into
// expense fields. It only pre-fills the form; a person always reviews and saves.

import { addDays, parseISODate, toISODate } from "./dates";
import { CURRENCIES } from "./money";

export type QuickAddContext = {
  today: string;
  categories: { id: string; name: string }[];
  /** Custom payment methods of the workspace (the built-in ones are always known). */
  customMethods: string[];
};

export type QuickAddResult = {
  amount?: string;
  currency?: string;
  payee?: string;
  method?: string;
  categoryId?: string;
  date?: string;
  tags: string[];
};

const CURRENCY_ALIASES: Record<string, string> = {
  ksh: "KES", kshs: "KES", sh: "KES", shs: "KES", bob: "KES",
  "$": "USD", "€": "EUR", "£": "GBP", ush: "UGX", tsh: "TZS",
};

/** Currency codes that are also everyday English words: only count them in CAPITALS. */
const WORDLIKE_CODES = new Set(["TRY", "ALL", "CUP", "MOP", "TOP"]);

function currencyOf(token: string): string | undefined {
  const t = token.toLowerCase();
  if (CURRENCY_ALIASES[t]) return CURRENCY_ALIASES[t];
  const upper = token.toUpperCase();
  if (WORDLIKE_CODES.has(upper) && token !== upper) return undefined;
  return (CURRENCIES as readonly string[]).includes(upper) ? upper : undefined;
}

/** Built-in methods, longest phrases first so "mobile money" wins over "money". */
const METHOD_PHRASES: [string, string][] = [
  ["mobile money", "Mobile money"], ["airtel money", "Mobile money"], ["m-pesa", "Mobile money"],
  ["mpesa", "Mobile money"], ["till", "Mobile money"], ["paybill", "Mobile money"],
  ["bank transfer", "Bank transfer"], ["transfer", "Bank transfer"], ["eft", "Bank transfer"],
  ["rtgs", "Bank transfer"], ["bank", "Bank transfer"],
  ["debit card", "Card"], ["credit card", "Card"], ["visa", "Card"], ["mastercard", "Card"], ["card", "Card"],
  ["cheque", "Cheque"], ["check", "Cheque"], ["cash", "Cash"],
];

/** Everyday words that point at a category (used only if that category exists). */
const CATEGORY_HINTS: Record<string, string[]> = {
  "Dining out": ["lunch", "dinner", "breakfast", "restaurant", "cafe", "coffee", "java", "kfc", "pizza"],
  Groceries: ["groceries", "supermarket", "naivas", "carrefour", "quickmart", "chandarana", "market", "food"],
  Transport: ["matatu", "uber", "bolt", "taxi", "fare", "bus", "fuel", "petrol", "diesel", "parking", "boda"],
  Utilities: ["electricity", "kplc", "tokens", "water", "internet", "wifi", "airtime", "data"],
  Housing: ["rent", "landlord"],
  Rent: ["rent", "landlord"],
  Health: ["pharmacy", "chemist", "hospital", "clinic", "doctor", "medicine"],
  "School fees": ["school", "fees", "tuition"],
  Entertainment: ["movie", "cinema", "netflix", "showmax", "concert"],
  Travel: ["flight", "hotel", "airbnb", "sgr"],
  Software: ["subscription", "saas", "github", "google", "microsoft"],
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const FILLER = new Set(["paid", "pay", "spent", "bought", "for", "at", "to", "on", "via", "with", "using", "by", "from", "in"]);

const AMOUNT = /^([$€£])?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(k)?(?:\/=|\/-)?$/i;
const GLUED = /^([a-z]{2,4})((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(k)?$|^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(k)?([a-z]{2,4})$/i;

function normalizeAmount(digits: string, k: string | undefined): string {
  const value = Number(digits.replace(/,/g, "")) * (k ? 1000 : 1);
  // Up to 2 decimals as typed; the form validates against the currency.
  return String(Math.round(value * 100) / 100);
}

function mostRecentWeekday(today: string, weekday: number, strictlyBefore: boolean): string {
  const d = parseISODate(today);
  let diff = (d.getDay() - weekday + 7) % 7;
  if (diff === 0 && strictlyBefore) diff = 7;
  return addDays(today, -diff);
}

/** "3 dec" / "dec 3" → the most recent such date on or before today. */
function dayMonth(today: string, day: number, month: number): string | undefined {
  if (day < 1 || day > 31) return undefined;
  const year = Number(today.slice(0, 4));
  for (const y of [year, year - 1]) {
    const d = new Date(y, month, day);
    if (d.getMonth() !== month) return undefined; // e.g. 31 Feb
    const iso = toISODate(d);
    if (iso <= today) return iso;
  }
  return undefined;
}

export function parseQuickAdd(text: string, ctx: QuickAddContext): QuickAddResult {
  const result: QuickAddResult = { tags: [] };

  // Tags first, so "#q3-event" isn't mistaken for anything else.
  let rest = text.replace(/#([a-z0-9][a-z0-9-]{0,29})/gi, (_, tag: string) => {
    const t = tag.toLowerCase();
    if (!result.tags.includes(t)) result.tags.push(t);
    return " ";
  });

  // Payment method: custom names first (they're more specific), then built-ins.
  const lower = () => ` ${rest.toLowerCase()} `;
  const phrases: [string, string][] = [
    ...ctx.customMethods.map((m) => [m.toLowerCase(), m] as [string, string]).sort((a, b) => b[0].length - a[0].length),
    ...METHOD_PHRASES,
  ];
  for (const [phrase, method] of phrases) {
    const at = lower().indexOf(` ${phrase} `);
    if (at >= 0) {
      result.method = method;
      rest = (rest.slice(0, at) + " " + rest.slice(at + phrase.length)).trim();
      break;
    }
  }

  let tokens = rest.split(/\s+/).filter(Boolean);
  const used = new Set<number>();

  // Dates.
  for (let i = 0; i < tokens.length && result.date === undefined; i++) {
    if (used.has(i)) continue;
    const t = tokens[i].toLowerCase().replace(/[.,]$/, "");
    const next = tokens[i + 1]?.toLowerCase().replace(/[.,]$/, "");
    if (t === "today") { result.date = ctx.today; used.add(i); }
    else if (t === "yesterday") { result.date = addDays(ctx.today, -1); used.add(i); }
    else if (/^\d{4}-\d{2}-\d{2}$/.test(t)) { result.date = t; used.add(i); }
    else if (/^\d{1,2}\/\d{1,2}$/.test(t)) {
      // Day/month, as written in Kenya and most of the world.
      const [d, m] = t.split("/").map(Number);
      const iso = m >= 1 && m <= 12 ? dayMonth(ctx.today, d, m - 1) : undefined;
      if (iso) { result.date = iso; used.add(i); }
    } else if (/^\d+$/.test(t) && (next === "days" || next === "day") && tokens[i + 2]?.toLowerCase() === "ago") {
      result.date = addDays(ctx.today, -Number(t)); used.add(i); used.add(i + 1); used.add(i + 2);
    } else if (t === "last" && next && WEEKDAYS.includes(next.slice(0, 3))) {
      result.date = mostRecentWeekday(ctx.today, WEEKDAYS.indexOf(next.slice(0, 3)), true); used.add(i); used.add(i + 1);
    } else if (WEEKDAYS.includes(t.slice(0, 3)) && /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/.test(t) && t.length >= 3 && isWeekdayWord(t)) {
      result.date = mostRecentWeekday(ctx.today, WEEKDAYS.indexOf(t.slice(0, 3)), false); used.add(i);
    } else {
      const dm = t.match(/^(\d{1,2})(?:st|nd|rd|th)?$/);
      if (dm && next && MONTHS.includes(next.slice(0, 3)) && isMonthWord(next)) {
        const iso = dayMonth(ctx.today, Number(dm[1]), MONTHS.indexOf(next.slice(0, 3)));
        if (iso) { result.date = iso; used.add(i); used.add(i + 1); }
      } else if (MONTHS.includes(t.slice(0, 3)) && isMonthWord(t) && next && /^\d{1,2}(?:st|nd|rd|th)?$/.test(next)) {
        const iso = dayMonth(ctx.today, parseInt(next, 10), MONTHS.indexOf(t.slice(0, 3)));
        if (iso) { result.date = iso; used.add(i); used.add(i + 1); }
      }
    }
  }

  // Amount (and a currency written before, after, or glued to it).
  for (let i = 0; i < tokens.length && result.amount === undefined; i++) {
    if (used.has(i)) continue; // already part of a date
    const tok = tokens[i];
    const m = tok.match(AMOUNT);
    if (m) {
      result.amount = normalizeAmount(m[2], m[3]);
      used.add(i);
      if (m[1]) result.currency = CURRENCY_ALIASES[m[1]];
      for (const j of [i - 1, i + 1]) {
        const c = j >= 0 && j < tokens.length && !used.has(j) ? currencyOf(tokens[j]) : undefined;
        if (c && !result.currency) {
          result.currency = c;
          used.add(j);
        }
      }
      continue;
    }
    const g = tok.match(GLUED);
    if (g) {
      const code = currencyOf(g[1] ?? g[6]);
      if (code) {
        result.amount = normalizeAmount(g[2] ?? g[4], g[3] ?? g[5]);
        result.currency = code;
        used.add(i);
      }
    }
  }

  tokens = tokens.filter((_, i) => !used.has(i));
  while (tokens.length && FILLER.has(tokens[0].toLowerCase())) tokens.shift();
  while (tokens.length && FILLER.has(tokens[tokens.length - 1].toLowerCase())) tokens.pop();

  const payee = tokens.join(" ").trim();
  if (payee) result.payee = payee[0].toUpperCase() + payee.slice(1);

  // Category: an exact category name in the text, else an everyday hint word.
  const words = ` ${payee.toLowerCase()} `;
  const byName = [...ctx.categories].sort((a, b) => b.name.length - a.name.length)
    .find((c) => words.includes(` ${c.name.toLowerCase()} `));
  if (byName) result.categoryId = byName.id;
  else {
    for (const c of ctx.categories) {
      const hints = CATEGORY_HINTS[c.name];
      if (hints?.some((h) => words.includes(` ${h} `))) {
        result.categoryId = c.id;
        break;
      }
    }
  }
  return result;
}

const WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
function isWeekdayWord(t: string): boolean {
  return WEEKDAY_NAMES.some((w) => w === t || w.slice(0, 3) === t || (t.length >= 3 && w.startsWith(t)));
}

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
function isMonthWord(t: string): boolean {
  return MONTH_NAMES.some((m) => m === t || (t.length >= 3 && m.startsWith(t)));
}

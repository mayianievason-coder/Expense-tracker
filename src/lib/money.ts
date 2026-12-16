// Money helpers (server + client). Amounts are integers in a currency's minor
// unit: cents for KES/USD, whole yen for JPY, fils (1/1000) for BHD.
// The precision table mirrors public.currency_exponent() in SQL; a database
// test checks they agree.

const ZERO_DECIMALS = new Set([
  "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF",
]);
const THREE_DECIMALS = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);

/** Number of decimal places in a currency's minor unit (ISO 4217). */
export function currencyExponent(code: string): number {
  if (ZERO_DECIMALS.has(code)) return 0;
  if (THREE_DECIMALS.has(code)) return 3;
  return 2;
}

/** Currencies offered in pickers: common ones first, East and Southern Africa well covered. */
export const CURRENCIES = [
  "KES", "USD", "EUR", "GBP", "UGX", "TZS", "RWF", "ETB", "NGN", "GHS", "ZAR", "ZMW", "MWK", "BWP", "EGP", "MAD",
  "XAF", "XOF", "AED", "SAR", "BHD", "KWD", "OMR", "QAR", "INR", "PKR", "CNY", "JPY", "KRW", "SGD", "MYR", "IDR",
  "PHP", "THB", "AUD", "NZD", "CAD", "CHF", "SEK", "NOK", "DKK", "BRL", "MXN", "TRY",
] as const;

export function formatMoney(minor: number, currency: string): string {
  const e = currencyExponent(currency);
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    minimumFractionDigits: e,
    maximumFractionDigits: e,
  }).format(minor / 10 ** e);
}

/** Compact form for chart labels, e.g. "KES 1.2K". */
export function formatMoneyCompact(minor: number, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(minor / 10 ** currencyExponent(currency));
}

/**
 * Parse a typed amount ("1,250.50") into minor units for `currency`.
 * Allows at most the currency's decimal places. Returns null if invalid or ≤ 0.
 * Works on the digits as text, so there is no floating-point rounding.
 */
export function parseAmount(input: unknown, currency: string): number | null {
  if (typeof input !== "string") return null;
  const cleaned = input.replace(/[,\s]/g, "");
  const e = currencyExponent(currency);
  const pattern = e === 0 ? /^(\d+)$/ : new RegExp(`^(\\d+)(?:\\.(\\d{1,${e}}))?$`);
  const m = cleaned.match(pattern);
  if (!m) return null;
  const minor = Number(m[1] + (m[2] ?? "").padEnd(e, "0"));
  return minor > 0 && minor < 1e15 ? minor : null;
}

/** Minor units back to the plain text an input field shows, e.g. 125050 → "1250.50". */
export function amountToInput(minor: number, currency: string): string {
  const e = currencyExponent(currency);
  return (minor / 10 ** e).toFixed(e);
}

/** A positive exchange rate as typed ("129.45"), up to 10 decimal places. */
export function parseRate(input: unknown): number | null {
  if (typeof input !== "string") return null;
  const cleaned = input.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,10})?$/.test(cleaned)) return null;
  const rate = Number(cleaned);
  return rate > 0 && rate < 1e9 ? rate : null;
}

/**
 * Convert minor units between currencies at `rate` (units of `to` per 1 unit
 * of `from`), rounding half away from zero. Same formula as public.convert_minor().
 * Used to preview the converted amount; the database computes the stored value.
 */
export function convertMinor(minor: number, from: string, to: string, rate: number): number {
  const value = minor * rate * 10 ** (currencyExponent(to) - currencyExponent(from));
  // Guard against binary noise such as 1234.4999999 before rounding.
  const cleaned = Number(value.toPrecision(15));
  return Math.sign(cleaned) * Math.round(Math.abs(cleaned));
}

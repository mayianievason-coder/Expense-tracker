import "server-only";
import { PermissionError } from "./workspace";

export type DuplicateMatch = {
  id: string;
  payee: string;
  occurred_on: string;
  amount_minor: number;
  currency: string;
  created_by_name: string;
};

export type ActionState =
  | {
      error?: string;
      success?: string;
      fieldErrors?: Record<string, string>;
      /** Possible duplicates found; the form asks before saving anyway. */
      duplicates?: DuplicateMatch[];
    }
  | undefined;

export function str(formData: FormData, key: string, max = 500): string {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export function optStr(formData: FormData, key: string, max = 500): string | null {
  return str(formData, key, max) || null;
}

/** Postgres error codes our SQL functions raise on purpose, with user-safe messages. */
const EXPECTED_SQLSTATES = new Set([
  "42501", // insufficient_privilege (also RLS violations)
  "22023", // invalid_parameter_value
  "P0002", // no_data_found
  "23514", // check_violation (e.g. last owner)
  "23001", // restrict_violation (permanent records)
]);

/** Turn expected errors into a user-facing message; log and hide anything else. */
export function toActionError(e: unknown): ActionState {
  if (e instanceof PermissionError) return { error: e.message };
  const pg = e as { code?: string; message?: string };
  if (pg?.code && EXPECTED_SQLSTATES.has(pg.code)) {
    if (pg.message?.includes("row-level security")) return { error: "You don't have permission to do that in this workspace." };
    return { error: pg.message };
  }
  console.error(e);
  return { error: "Something went wrong. Please try again." };
}

/** Throw Supabase errors so they reach toActionError. */
export function check<T>(res: { data: T; error: unknown }): NonNullable<T> {
  if (res.error) throw res.error;
  return res.data as NonNullable<T>;
}

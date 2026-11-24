import "server-only";
import { PermissionError } from "./workspace";

export type ActionState =
  | { error?: string; success?: string; fieldErrors?: Record<string, string> }
  | undefined;

export function str(formData: FormData, key: string, max = 500): string {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export function optStr(formData: FormData, key: string, max = 500): string | null {
  return str(formData, key, max) || null;
}

/** Turn expected errors into a user-facing message; rethrow anything else. */
export function toActionError(e: unknown): ActionState {
  if (e instanceof PermissionError) return { error: e.message };
  if (e instanceof Error && /permanent|immutable|append-only|not found|Restore this/i.test(e.message)) {
    return { error: e.message };
  }
  console.error(e);
  return { error: "Something went wrong. Please try again." };
}

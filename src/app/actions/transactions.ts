"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isValidISODate } from "@/lib/dates";
import { CURRENCIES, parseAmount, parseRate } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/constants";
import { findDuplicates, getPaymentMethods } from "@/lib/queries";
import { parseTags } from "@/lib/tags";
import { requireContext, requirePermission, type Workspace } from "@/lib/workspace";
import { check, optStr, str, toActionError, type ActionState } from "@/lib/actions";

type Fields = {
  amount_minor: number;
  currency: string;
  fx_rate: number;
  category_id: string | null;
  occurred_on: string;
  payee: string;
  method: string;
  notes: string | null;
  tags: string[];
};

async function parseFields(workspace: Workspace, formData: FormData): Promise<{ fields?: Fields; fieldErrors?: Record<string, string> }> {
  const fieldErrors: Record<string, string> = {};

  const currency = str(formData, "currency") || workspace.currency;
  if (!(CURRENCIES as readonly string[]).includes(currency)) fieldErrors.currency = "Choose a currency.";
  const amount = parseAmount(str(formData, "amount"), currency);
  if (amount === null) {
    fieldErrors.amount = currency === "JPY" || currency === "UGX"
      ? `Enter a whole amount greater than zero (${currency} has no decimals).`
      : "Enter an amount greater than zero, e.g. 1250.50";
  }

  // The person entering a foreign-currency expense types the rate (no external service).
  let fx_rate = 1;
  if (currency !== workspace.currency) {
    const rate = parseRate(str(formData, "fx_rate"));
    if (rate === null) fieldErrors.fx_rate = `Enter how many ${workspace.currency} one ${currency} was worth, e.g. 129.45`;
    else fx_rate = rate;
  }

  const occurred_on = str(formData, "occurred_on");
  if (!isValidISODate(occurred_on)) fieldErrors.occurred_on = "Pick a valid date.";
  const payee = str(formData, "payee", 120);
  if (!payee) fieldErrors.payee = "Who was paid?";

  const method = str(formData, "method", 40);
  const custom = (await getPaymentMethods(workspace.id)).map((m) => m.name);
  if (!(PAYMENT_METHODS as readonly string[]).includes(method) && !custom.includes(method)) {
    fieldErrors.method = "Choose a payment method.";
  }

  const { tags, error: tagError } = parseTags(str(formData, "tags", 400));
  if (tagError) fieldErrors.tags = tagError;

  if (Object.keys(fieldErrors).length) return { fieldErrors };
  // category_id is checked by the database (foreign key + RLS on categories).
  return {
    fields: {
      amount_minor: amount!, currency, fx_rate, occurred_on, payee, method, tags,
      category_id: optStr(formData, "category_id"),
      notes: optStr(formData, "notes", 1000),
    },
  };
}

export async function createTransactionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  let id: string;
  try {
    const { workspace } = await requirePermission("expense:create");
    const { fields, fieldErrors } = await parseFields(workspace, formData);
    if (!fields) return { fieldErrors };

    // Likely double entry? Ask first; the person can still save.
    if (str(formData, "confirm_duplicate") !== "1") {
      const duplicates = await findDuplicates(workspace.id, fields);
      if (duplicates.length) return { duplicates };
    }

    const supabase = await createClient();
    const row = check(
      await supabase.from("expenses").insert({ ...fields, workspace_id: workspace.id }).select("id").single(),
    );
    id = row.id;
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath("/", "layout");
  if (str(formData, "intent") === "another") redirect("/transactions/new?saved=1");
  redirect(`/transactions/${id}`);
}

export async function editTransactionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { workspace } = await requireContext();
    const { fields, fieldErrors } = await parseFields(workspace, formData);
    if (!fields) return { fieldErrors };
    const reason = str(formData, "reason", 300);
    if (reason.length < 3) return { fieldErrors: { reason: "Explain why you're changing this record — it's kept in the history." } };
    const supabase = await createClient();
    // Permission, versioning, conversion and the audit entry are all enforced in Postgres.
    const changed = check(
      await supabase.rpc("update_expense", {
        p_id: str(formData, "id"),
        p_amount_minor: fields.amount_minor,
        p_currency: fields.currency,
        p_fx_rate: fields.fx_rate,
        p_category_id: fields.category_id,
        p_occurred_on: fields.occurred_on,
        p_payee: fields.payee,
        p_method: fields.method,
        p_notes: fields.notes,
        p_tags: fields.tags,
        p_reason: reason,
      }),
    );
    if (!changed) return { error: "Nothing changed." };
    revalidatePath("/", "layout");
    return { success: "Saved. The previous version is kept in the history below." };
  } catch (e) {
    return toActionError(e);
  }
}

/** Archive (stored as status "voided") or restore, with a required reason. */
export async function setStatusAction(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireContext();
    const status = str(formData, "status") === "active" ? "active" : "voided";
    const reason = str(formData, "reason", 300);
    if (reason.length < 3) return { fieldErrors: { reason: "A reason is required and is kept in the history." } };
    const supabase = await createClient();
    check(await supabase.rpc("set_expense_status", { p_id: str(formData, "id"), p_status: status, p_reason: reason }));
    revalidatePath("/", "layout");
    return {
      success: status === "voided"
        ? "Archived. It no longer counts toward totals, and stays in the history. Find it under “Show archived”."
        : "Restored. It counts toward totals again.",
    };
  } catch (e) {
    return toActionError(e);
  }
}

// ---------- saved filters ----------

export async function saveFilter(formData: FormData) {
  const { workspace } = await requireContext();
  const name = str(formData, "name", 40);
  const query = str(formData, "query", 1000);
  if (!name) return;
  const supabase = await createClient();
  check(await supabase.from("saved_filters").insert({ workspace_id: workspace.id, name, query }));
  revalidatePath("/transactions");
}

export async function deleteFilter(formData: FormData) {
  await requireContext();
  const supabase = await createClient();
  // RLS limits this to the caller's own filters.
  check(await supabase.from("saved_filters").delete().eq("id", str(formData, "id")));
  revalidatePath("/transactions");
}

"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isValidISODate } from "@/lib/dates";
import { parseAmountToCents } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/constants";
import { requireContext, requirePermission } from "@/lib/workspace";
import { check, optStr, str, toActionError, type ActionState } from "@/lib/actions";

type Fields = {
  amount_minor: number;
  category_id: string | null;
  occurred_on: string;
  payee: string;
  method: string;
  notes: string | null;
};

function parseFields(formData: FormData): { fields?: Fields; fieldErrors?: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  const amount = parseAmountToCents(str(formData, "amount"));
  if (amount === null) fieldErrors.amount = "Enter an amount greater than zero, e.g. 1250.50";
  const occurred_on = str(formData, "occurred_on");
  if (!isValidISODate(occurred_on)) fieldErrors.occurred_on = "Pick a valid date.";
  const payee = str(formData, "payee", 120);
  if (!payee) fieldErrors.payee = "Who was paid?";
  const method = str(formData, "method");
  if (!(PAYMENT_METHODS as readonly string[]).includes(method)) fieldErrors.method = "Choose a payment method.";
  if (Object.keys(fieldErrors).length) return { fieldErrors };
  // category_id is checked by the database (foreign key + RLS on categories).
  return {
    fields: { amount_minor: amount!, occurred_on, payee, method, category_id: optStr(formData, "category_id"), notes: optStr(formData, "notes", 1000) },
  };
}

export async function createTransactionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  let id: string;
  try {
    const { workspace } = await requirePermission("expense:create");
    const { fields, fieldErrors } = parseFields(formData);
    if (!fields) return { fieldErrors };
    const supabase = await createClient();
    const row = check(
      await supabase
        .from("expenses")
        .insert({ ...fields, workspace_id: workspace.id, currency: workspace.currency })
        .select("id")
        .single(),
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
    await requireContext();
    const { fields, fieldErrors } = parseFields(formData);
    if (!fields) return { fieldErrors };
    const reason = str(formData, "reason", 300);
    if (reason.length < 3) return { fieldErrors: { reason: "Explain why you're changing this record — it's kept in the history." } };
    const supabase = await createClient();
    // Permission, versioning and the audit entry are all enforced in Postgres.
    const changed = check(
      await supabase.rpc("update_expense", {
        p_id: str(formData, "id"),
        p_amount_minor: fields.amount_minor,
        p_category_id: fields.category_id,
        p_occurred_on: fields.occurred_on,
        p_payee: fields.payee,
        p_method: fields.method,
        p_notes: fields.notes,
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
        ? "Expense voided. It no longer counts toward totals but stays in the history."
        : "Expense restored.",
    };
  } catch (e) {
    return toActionError(e);
  }
}

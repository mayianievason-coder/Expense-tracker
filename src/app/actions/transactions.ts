"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { get } from "@/lib/db";
import { isValidISODate } from "@/lib/dates";
import { parseAmountToCents } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/constants";
import { createTransaction, editTransaction, getTransaction, setTransactionStatus, type TxFields } from "@/lib/ledger";
import { canEditTransaction, requireContext, requirePermission, PermissionError } from "@/lib/workspace";
import { optStr, str, toActionError, type ActionState } from "@/lib/actions";

function parseFields(workspaceId: string, formData: FormData): { fields?: TxFields; fieldErrors?: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  const amount = parseAmountToCents(str(formData, "amount"));
  if (amount === null) fieldErrors.amount = "Enter an amount greater than zero, e.g. 1250.50";
  const occurred_on = str(formData, "occurred_on");
  if (!isValidISODate(occurred_on)) fieldErrors.occurred_on = "Pick a valid date.";
  const payee = str(formData, "payee", 120);
  if (!payee) fieldErrors.payee = "Who was paid?";
  const method = str(formData, "method");
  if (!(PAYMENT_METHODS as readonly string[]).includes(method)) fieldErrors.method = "Choose a payment method.";
  const category_id = optStr(formData, "category_id");
  if (category_id && !get("SELECT 1 FROM categories WHERE id = ? AND workspace_id = ?", category_id, workspaceId)) {
    fieldErrors.category_id = "Choose a category.";
  }
  if (Object.keys(fieldErrors).length) return { fieldErrors };
  return {
    fields: { amount_cents: amount!, occurred_on, payee, method, category_id, notes: optStr(formData, "notes", 1000) },
  };
}

export async function createTransactionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  let id: string;
  try {
    const { user, workspace } = await requirePermission("transaction:create");
    const { fields, fieldErrors } = parseFields(workspace.id, formData);
    if (!fields) return { fieldErrors };
    id = createTransaction(workspace.id, workspace.currency, user.id, fields);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath("/", "layout");
  if (str(formData, "intent") === "another") redirect("/transactions/new?saved=1");
  redirect(`/transactions/${id}`);
}

async function loadEditable(id: string) {
  const ctx = await requireContext();
  const tx = getTransaction(ctx.workspace.id, id);
  if (!tx) throw new Error("Transaction not found");
  if (!canEditTransaction(ctx.workspace, ctx.user.id, tx.created_by)) {
    throw new PermissionError("You can only change transactions you recorded. Ask an admin for help.");
  }
  return { ...ctx, tx };
}

export async function editTransactionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const id = str(formData, "id");
    const { user, workspace } = await loadEditable(id);
    const { fields, fieldErrors } = parseFields(workspace.id, formData);
    if (!fields) return { fieldErrors };
    const reason = str(formData, "reason", 300);
    if (reason.length < 3) return { fieldErrors: { reason: "Explain why you're changing this record — it's kept in the history." } };
    const { changed } = editTransaction(workspace.id, workspace.currency, user.id, id, fields, reason);
    if (!changed) return { error: "Nothing changed." };
    revalidatePath("/", "layout");
    return { success: "Saved. The previous version is kept in the history below." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function setStatusAction(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const id = str(formData, "id");
    const status = str(formData, "status") === "active" ? "active" : "voided";
    const { user, workspace } = await loadEditable(id);
    const reason = str(formData, "reason", 300);
    if (reason.length < 3) return { fieldErrors: { reason: "A reason is required and is kept in the history." } };
    setTransactionStatus(workspace.id, workspace.currency, user.id, id, status, reason);
    revalidatePath("/", "layout");
    return { success: status === "voided" ? "Transaction voided. It no longer counts toward totals but stays in the history." : "Transaction restored." };
  } catch (e) {
    return toActionError(e);
  }
}

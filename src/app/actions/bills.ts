"use server";

import { revalidatePath } from "next/cache";
import { get, newId, run, transaction } from "@/lib/db";
import { isValidISODate, nextOccurrence, today, RECURRENCE_LABELS, type Recurrence } from "@/lib/dates";
import { formatDate, formatMoney, parseAmountToCents } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/constants";
import { logActivity } from "@/lib/activity";
import { createTransaction } from "@/lib/ledger";
import { generateReminders } from "@/lib/reminders";
import { requirePermission } from "@/lib/workspace";
import { optStr, str, toActionError, type ActionState } from "@/lib/actions";

type BillRow = {
  id: string;
  name: string;
  amount_cents: number;
  category_id: string | null;
  payee: string | null;
  next_due_on: string;
  recurrence: Recurrence;
  active: number;
};

export async function saveBill(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { user, workspace } = await requirePermission("bill:manage");
    const id = optStr(formData, "id");
    const fieldErrors: Record<string, string> = {};
    const name = str(formData, "name", 100);
    if (!name) fieldErrors.name = "Name the payment, e.g. Rent or Electricity.";
    const amount = parseAmountToCents(str(formData, "amount"));
    if (amount === null) fieldErrors.amount = "Enter an amount greater than zero.";
    const due = str(formData, "next_due_on");
    if (!isValidISODate(due)) fieldErrors.next_due_on = "Pick the next due date.";
    const recurrence = str(formData, "recurrence") as Recurrence;
    if (!(recurrence in RECURRENCE_LABELS)) fieldErrors.recurrence = "Choose how often it repeats.";
    const remind = Number(str(formData, "remind_days_before"));
    if (!Number.isInteger(remind) || remind < 0 || remind > 60) fieldErrors.remind_days_before = "Between 0 and 60 days.";
    const category_id = optStr(formData, "category_id");
    if (category_id && !get("SELECT 1 FROM categories WHERE id = ? AND workspace_id = ?", category_id, workspace.id))
      fieldErrors.category_id = "Choose a category.";
    const assignee_id = optStr(formData, "assignee_id");
    if (assignee_id && !get("SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ?", workspace.id, assignee_id))
      fieldErrors.assignee_id = "Choose a member.";
    if (Object.keys(fieldErrors).length) return { fieldErrors };

    const payee = optStr(formData, "payee", 120);
    const notes = optStr(formData, "notes", 1000);
    const summary = `${name} — ${formatMoney(amount!, workspace.currency)}, ${RECURRENCE_LABELS[recurrence].toLowerCase()}, next due ${formatDate(due)}`;

    if (id) {
      const existing = get("SELECT 1 FROM bills WHERE id = ? AND workspace_id = ?", id, workspace.id);
      if (!existing) return { error: "Bill not found." };
      run(
        `UPDATE bills SET name = ?, amount_cents = ?, category_id = ?, payee = ?, next_due_on = ?, recurrence = ?,
                remind_days_before = ?, assignee_id = ?, notes = ? WHERE id = ?`,
        name, amount!, category_id, payee, due, recurrence, remind, assignee_id, notes, id,
      );
      logActivity({ workspaceId: workspace.id, actorId: user.id, action: "bill.updated", entityType: "bill", entityId: id, summary: `updated the scheduled payment ${summary}` });
    } else {
      const newBillId = newId();
      run(
        `INSERT INTO bills (id, workspace_id, name, amount_cents, category_id, payee, next_due_on, recurrence,
                            remind_days_before, assignee_id, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newBillId, workspace.id, name, amount!, category_id, payee, due, recurrence, remind, assignee_id, notes, user.id,
      );
      logActivity({ workspaceId: workspace.id, actorId: user.id, action: "bill.created", entityType: "bill", entityId: newBillId, summary: `scheduled a payment: ${summary}` });
    }
    generateReminders();
    revalidatePath("/", "layout");
    return { success: id ? "Payment updated." : "Payment scheduled. Everyone in the workspace will be reminded before it's due." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function payBill(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { user, workspace } = await requirePermission("bill:pay");
    const id = str(formData, "id");
    const bill = get<BillRow>("SELECT * FROM bills WHERE id = ? AND workspace_id = ? AND active = 1", id, workspace.id);
    if (!bill) return { error: "This payment is no longer active." };
    const amount = parseAmountToCents(str(formData, "amount"));
    if (amount === null) return { fieldErrors: { amount: "Enter the amount actually paid." } };
    const paidOn = str(formData, "paid_on") || today();
    if (!isValidISODate(paidOn)) return { fieldErrors: { paid_on: "Pick a valid date." } };
    const method = str(formData, "method");
    if (!(PAYMENT_METHODS as readonly string[]).includes(method)) return { fieldErrors: { method: "Choose a payment method." } };

    transaction(() => {
      createTransaction(
        workspace.id, workspace.currency, user.id,
        {
          amount_cents: amount, category_id: bill.category_id, occurred_on: paidOn, payee: bill.payee || bill.name,
          method, notes: optStr(formData, "notes", 1000) ?? `Payment for ${bill.name} due ${formatDate(bill.next_due_on)}`,
        },
        { billId: bill.id, note: `Paid scheduled bill "${bill.name}"` },
      );
      const next = nextOccurrence(bill.next_due_on, bill.recurrence);
      if (next) run("UPDATE bills SET next_due_on = ? WHERE id = ?", next, bill.id);
      else run("UPDATE bills SET active = 0 WHERE id = ?", bill.id);
      // Reminders for the paid occurrence are no longer relevant.
      run("UPDATE notifications SET read_at = datetime('now') WHERE read_at IS NULL AND dedupe_key LIKE ?", `bill:${bill.id}:${bill.next_due_on}:%`);
      logActivity({
        workspaceId: workspace.id, actorId: user.id, action: "bill.paid", entityType: "bill", entityId: bill.id,
        summary: `marked ${bill.name} (due ${formatDate(bill.next_due_on)}) as paid${next ? ` — next due ${formatDate(next)}` : ""}`,
      });
    });
    revalidatePath("/", "layout");
    return { success: `${bill.name} marked as paid and recorded as a transaction.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function setBillActive(formData: FormData) {
  const { user, workspace } = await requirePermission("bill:manage");
  const id = str(formData, "id");
  const active = str(formData, "active") === "1" ? 1 : 0;
  const bill = get<BillRow>("SELECT * FROM bills WHERE id = ? AND workspace_id = ?", id, workspace.id);
  if (!bill) return;
  run("UPDATE bills SET active = ? WHERE id = ?", active, id);
  logActivity({ workspaceId: workspace.id, actorId: user.id, action: active ? "bill.reactivated" : "bill.stopped", entityType: "bill", entityId: id, summary: `${active ? "resumed" : "stopped"} the scheduled payment ${bill.name}` });
  revalidatePath("/", "layout");
}

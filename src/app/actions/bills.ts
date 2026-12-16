"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isValidISODate, RECURRENCE_LABELS, type Recurrence } from "@/lib/dates";
import { parseAmount } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/constants";
import { generateReminders } from "@/lib/reminders";
import { requirePermission } from "@/lib/workspace";
import { check, optStr, str, toActionError, type ActionState } from "@/lib/actions";

export async function saveBill(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { workspace } = await requirePermission("bill:manage");
    const id = optStr(formData, "id");
    const fieldErrors: Record<string, string> = {};
    const name = str(formData, "name", 100);
    if (!name) fieldErrors.name = "Name the payment, e.g. Rent or Electricity.";
    const amount = parseAmount(str(formData, "amount"), workspace.currency);
    if (amount === null) fieldErrors.amount = "Enter an amount greater than zero.";
    const due = str(formData, "next_due_on");
    if (!isValidISODate(due)) fieldErrors.next_due_on = "Pick the next due date.";
    const recurrence = str(formData, "recurrence") as Recurrence;
    if (!(recurrence in RECURRENCE_LABELS)) fieldErrors.recurrence = "Choose how often it repeats.";
    const remind = Number(str(formData, "remind_days_before"));
    if (!Number.isInteger(remind) || remind < 0 || remind > 60) fieldErrors.remind_days_before = "Between 0 and 60 days.";
    if (Object.keys(fieldErrors).length) return { fieldErrors };

    const values = {
      name,
      amount_minor: amount!,
      next_due_on: due,
      recurrence,
      remind_days_before: remind,
      category_id: optStr(formData, "category_id"),
      assignee_id: optStr(formData, "assignee_id"),
      payee: optStr(formData, "payee", 120),
      notes: optStr(formData, "notes", 1000),
    };
    const supabase = await createClient();
    if (id) {
      const rows = check(await supabase.from("bills").update(values).eq("id", id).eq("workspace_id", workspace.id).select("id"));
      if (rows.length === 0) return { error: "Payment not found." };
    } else {
      check(await supabase.from("bills").insert({ ...values, workspace_id: workspace.id }));
    }
    await generateReminders();
    revalidatePath("/", "layout");
    return { success: id ? "Payment updated." : "Payment scheduled. Everyone in the workspace will be reminded before it's due." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function payBill(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { today, workspace } = await requirePermission("bill:pay");
    const amount = parseAmount(str(formData, "amount"), workspace.currency);
    if (amount === null) return { fieldErrors: { amount: "Enter the amount actually paid." } };
    const paidOn = str(formData, "paid_on") || today;
    if (!isValidISODate(paidOn)) return { fieldErrors: { paid_on: "Pick a valid date." } };
    const method = str(formData, "method");
    if (!(PAYMENT_METHODS as readonly string[]).includes(method)) return { fieldErrors: { method: "Choose a payment method." } };

    const supabase = await createClient();
    // One database transaction: records the expense, rolls the bill forward, clears reminders.
    check(
      await supabase.rpc("pay_bill", {
        p_bill_id: str(formData, "id"),
        p_amount_minor: amount,
        p_paid_on: paidOn,
        p_method: method,
        p_notes: optStr(formData, "notes", 1000),
      }),
    );
    revalidatePath("/", "layout");
    return { success: "Marked as paid and recorded as an expense." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function setBillActive(formData: FormData) {
  const { workspace } = await requirePermission("bill:manage");
  const supabase = await createClient();
  check(
    await supabase
      .from("bills")
      .update({ active: str(formData, "active") === "1" })
      .eq("id", str(formData, "id"))
      .eq("workspace_id", workspace.id),
  );
  revalidatePath("/", "layout");
}

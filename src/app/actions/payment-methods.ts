"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { PAYMENT_METHODS } from "@/lib/constants";
import { requirePermission } from "@/lib/workspace";
import { check, str, toActionError, type ActionState } from "@/lib/actions";

export async function addPaymentMethod(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { workspace } = await requirePermission("method:manage");
    const name = str(formData, "name", 40);
    if (!name) return { fieldErrors: { name: "Name it, e.g. “M-Pesa Till 123456” or “Equity card ••42”." } };
    if ((PAYMENT_METHODS as readonly string[]).some((m) => m.toLowerCase() === name.toLowerCase())) {
      return { fieldErrors: { name: `“${name}” is already a built-in method.` } };
    }
    const supabase = await createClient();
    const { error } = await supabase.from("payment_methods").insert({ workspace_id: workspace.id, name });
    if (error?.code === "23505") return { fieldErrors: { name: `“${name}” already exists. Restore it from the archived list if you hid it.` } };
    if (error) throw error;
    revalidatePath("/settings");
    return { success: `Added “${name}”. It's now offered when recording expenses.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function setPaymentMethodArchived(formData: FormData) {
  const { workspace } = await requirePermission("method:manage");
  const supabase = await createClient();
  check(
    await supabase
      .from("payment_methods")
      .update({ archived: str(formData, "archived") === "1" })
      .eq("id", str(formData, "id"))
      .eq("workspace_id", workspace.id),
  );
  revalidatePath("/settings");
}

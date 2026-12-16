"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { CATEGORY_COLORS } from "@/lib/constants";
import { parseAmount } from "@/lib/money";
import { requirePermission } from "@/lib/workspace";
import { check, optStr, str, toActionError, type ActionState } from "@/lib/actions";

export async function saveCategory(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { workspace } = await requirePermission("category:manage");
    const id = optStr(formData, "id");
    const name = str(formData, "name", 60);
    if (!name) return { fieldErrors: { name: "Name the category." } };
    const color = str(formData, "color");
    if (!CATEGORY_COLORS.includes(color)) return { fieldErrors: { color: "Choose a color." } };
    const budgetInput = str(formData, "budget");
    const budget = budgetInput ? parseAmount(budgetInput, workspace.currency) : null;
    if (budgetInput && budget === null) return { fieldErrors: { budget: "Enter a monthly amount, or leave blank." } };

    const supabase = await createClient();
    const values = { name, color, monthly_budget_minor: budget };
    if (id) {
      const rows = check(await supabase.from("categories").update(values).eq("id", id).eq("workspace_id", workspace.id).select("id"));
      if (rows.length === 0) return { error: "Category not found." };
    } else {
      check(await supabase.from("categories").insert({ ...values, workspace_id: workspace.id }));
    }
    revalidatePath("/", "layout");
    return { success: "Category saved." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function setCategoryArchived(formData: FormData) {
  const { workspace } = await requirePermission("category:manage");
  const supabase = await createClient();
  check(
    await supabase
      .from("categories")
      .update({ archived: str(formData, "archived") === "1" })
      .eq("id", str(formData, "id"))
      .eq("workspace_id", workspace.id),
  );
  revalidatePath("/", "layout");
}

"use server";

import { revalidatePath } from "next/cache";
import { get, newId, run } from "@/lib/db";
import { CATEGORY_COLORS } from "@/lib/constants";
import { formatMoney, parseAmountToCents } from "@/lib/format";
import { logActivity } from "@/lib/activity";
import { requirePermission } from "@/lib/workspace";
import { optStr, str, toActionError, type ActionState } from "@/lib/actions";

export async function saveCategory(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { user, workspace } = await requirePermission("category:manage");
    const id = optStr(formData, "id");
    const name = str(formData, "name", 60);
    if (!name) return { fieldErrors: { name: "Name the category." } };
    const color = str(formData, "color");
    if (!CATEGORY_COLORS.includes(color)) return { fieldErrors: { color: "Choose a color." } };
    const budgetInput = str(formData, "budget");
    const budget = budgetInput ? parseAmountToCents(budgetInput) : null;
    if (budgetInput && budget === null) return { fieldErrors: { budget: "Enter a monthly amount, or leave blank." } };
    const budgetText = budget ? `, monthly budget ${formatMoney(budget, workspace.currency)}` : ", no budget";

    if (id) {
      const before = get<{ name: string }>("SELECT name FROM categories WHERE id = ? AND workspace_id = ?", id, workspace.id);
      if (!before) return { error: "Category not found." };
      run("UPDATE categories SET name = ?, color = ?, monthly_budget_cents = ? WHERE id = ?", name, color, budget, id);
      logActivity({ workspaceId: workspace.id, actorId: user.id, action: "category.updated", entityType: "category", entityId: id, summary: `updated category ${before.name === name ? name : `${before.name} → ${name}`}${budgetText}` });
    } else {
      const newCatId = newId();
      run("INSERT INTO categories (id, workspace_id, name, color, monthly_budget_cents) VALUES (?, ?, ?, ?, ?)", newCatId, workspace.id, name, color, budget);
      logActivity({ workspaceId: workspace.id, actorId: user.id, action: "category.created", entityType: "category", entityId: newCatId, summary: `added category ${name}${budgetText}` });
    }
    revalidatePath("/", "layout");
    return { success: "Category saved." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function setCategoryArchived(formData: FormData) {
  const { user, workspace } = await requirePermission("category:manage");
  const id = str(formData, "id");
  const archived = str(formData, "archived") === "1" ? 1 : 0;
  const cat = get<{ name: string }>("SELECT name FROM categories WHERE id = ? AND workspace_id = ?", id, workspace.id);
  if (!cat) return;
  run("UPDATE categories SET archived = ? WHERE id = ?", archived, id);
  logActivity({ workspaceId: workspace.id, actorId: user.id, action: archived ? "category.archived" : "category.restored", entityType: "category", entityId: id, summary: `${archived ? "archived" : "restored"} category ${cat.name}` });
  revalidatePath("/", "layout");
}

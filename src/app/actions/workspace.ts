"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { ROLE_LABELS, WORKSPACE_TYPES, type Role, type WorkspaceType } from "@/lib/constants";
import { CURRENCIES } from "@/lib/format";
import { isValidTimeZone } from "@/lib/dates";
import { listWorkspaces, requireContext, requirePermission, WORKSPACE_COOKIE } from "@/lib/workspace";
import { check, str, toActionError, type ActionState } from "@/lib/actions";

async function setActiveWorkspace(id: string) {
  (await cookies()).set(WORKSPACE_COOKIE, id, { path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 365 });
}

/** Shared validation for the workspace settings fields. */
function parseSettings(formData: FormData) {
  const fieldErrors: Record<string, string> = {};
  const name = str(formData, "name", 80);
  const currency = str(formData, "currency");
  const timezone = str(formData, "timezone", 64);
  const fiscalYearStart = Number(str(formData, "fiscal_year_start"));
  if (name.length < 2) fieldErrors.name = "Give the workspace a name.";
  if (!(CURRENCIES as readonly string[]).includes(currency)) fieldErrors.currency = "Choose a currency.";
  if (!isValidTimeZone(timezone)) fieldErrors.timezone = "Choose a timezone.";
  if (!Number.isInteger(fiscalYearStart) || fiscalYearStart < 1 || fiscalYearStart > 12) {
    fieldErrors.fiscal_year_start = "Choose the month your financial year starts.";
  }
  return { name, currency, timezone, fiscalYearStart, fieldErrors };
}

export async function createWorkspaceAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const type = str(formData, "type") as WorkspaceType;
  const { name, currency, timezone, fiscalYearStart, fieldErrors } = parseSettings(formData);
  if (!WORKSPACE_TYPES.some((t) => t.value === type)) fieldErrors.type = "Choose a type.";
  if (Object.keys(fieldErrors).length) return { fieldErrors };
  let id: string;
  try {
    const supabase = await createClient();
    id = check(
      await supabase.rpc("create_workspace", {
        p_name: name, p_type: type, p_currency: currency, p_timezone: timezone, p_fiscal_year_start: fiscalYearStart,
      }),
    ) as string;
  } catch (e) {
    return toActionError(e);
  }
  await setActiveWorkspace(id);
  redirect("/dashboard");
}

export async function switchWorkspace(formData: FormData) {
  const user = await requireUser();
  const id = str(formData, "workspaceId");
  if ((await listWorkspaces(user.id)).some((w) => w.id === id && !w.archived_at)) await setActiveWorkspace(id);
  redirect("/dashboard");
}

export async function updateWorkspace(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { workspace } = await requirePermission("workspace:settings");
    const { name, currency, timezone, fiscalYearStart, fieldErrors } = parseSettings(formData);
    if (Object.keys(fieldErrors).length) return { fieldErrors };
    const supabase = await createClient();
    check(
      await supabase
        .from("workspaces")
        .update({ name, currency, timezone, fiscal_year_start: fiscalYearStart })
        .eq("id", workspace.id),
    );
    revalidatePath("/", "layout");
    return { success: "Settings saved." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function transferOwnership(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { workspace } = await requirePermission("workspace:settings");
    const newOwner = str(formData, "userId");
    if (!newOwner) return { fieldErrors: { userId: "Choose who should own this workspace." } };
    const supabase = await createClient();
    check(await supabase.rpc("transfer_ownership", { p_ws: workspace.id, p_new_owner: newOwner }));
  } catch (e) {
    return toActionError(e);
  }
  // You're an admin now; the settings page is owner-only, so go to Members.
  revalidatePath("/", "layout");
  redirect("/members");
}

export async function archiveWorkspace() {
  const { workspace } = await requirePermission("workspace:settings");
  const supabase = await createClient();
  check(await supabase.rpc("set_workspace_archived", { p_ws: workspace.id, p_archived: true }));
  (await cookies()).delete(WORKSPACE_COOKIE);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

export async function restoreWorkspace(formData: FormData) {
  await requireUser();
  const id = str(formData, "workspaceId");
  const supabase = await createClient();
  // The database checks that the caller owns it.
  check(await supabase.rpc("set_workspace_archived", { p_ws: id, p_archived: false }));
  await setActiveWorkspace(id);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

export async function createInvite(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { workspace } = await requirePermission("member:invite");
    const role = str(formData, "role") as Role;
    if (!["admin", "approver", "member", "viewer"].includes(role)) return { error: "Choose a role." };
    const supabase = await createClient();
    check(await supabase.from("invites").insert({ workspace_id: workspace.id, role }));
    revalidatePath("/members");
    return { success: `Invite link for a new ${ROLE_LABELS[role].toLowerCase()} created. Share it with the person you want to add.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function revokeInvite(formData: FormData) {
  const { workspace } = await requirePermission("member:invite");
  const supabase = await createClient();
  check(
    await supabase
      .from("invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("code", str(formData, "code"))
      .eq("workspace_id", workspace.id)
      .is("revoked_at", null),
  );
  revalidatePath("/members");
}

export async function acceptInvite(formData: FormData) {
  await requireUser();
  const code = str(formData, "code");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_invite", { p_code: code });
  if (error) redirect(`/invite/${code}`);
  await setActiveWorkspace(data as string);
  redirect("/dashboard");
}

export async function changeRole(formData: FormData) {
  const { workspace } = await requirePermission("member:manage");
  const role = str(formData, "role") as Role;
  if (!(role in ROLE_LABELS)) return;
  const supabase = await createClient();
  // The database refuses to demote the last owner.
  await supabase.from("memberships").update({ role }).eq("workspace_id", workspace.id).eq("user_id", str(formData, "userId"));
  revalidatePath("/members");
}

export async function removeMember(formData: FormData) {
  const { user, workspace } = await requirePermission("member:manage");
  const userId = str(formData, "userId");
  if (userId === user.id) return;
  const supabase = await createClient();
  // Membership ends; everything they recorded stays in the permanent history.
  await supabase.from("memberships").delete().eq("workspace_id", workspace.id).eq("user_id", userId);
  revalidatePath("/members");
}

export async function leaveWorkspace() {
  const { user, workspace } = await requireContext();
  const supabase = await createClient();
  const { error } = await supabase.from("memberships").delete().eq("workspace_id", workspace.id).eq("user_id", user.id);
  if (error) redirect("/settings?error=last-owner");
  (await cookies()).delete(WORKSPACE_COOKIE);
  redirect("/dashboard");
}

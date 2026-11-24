"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { randomBytes } from "node:crypto";
import { get, run, transaction } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { createWorkspace } from "@/lib/ledger";
import { logActivity } from "@/lib/activity";
import { ROLE_LABELS, WORKSPACE_TYPES, type Role, type WorkspaceType } from "@/lib/constants";
import { CURRENCIES } from "@/lib/format";
import { listWorkspaces, requireContext, requirePermission, WORKSPACE_COOKIE } from "@/lib/workspace";
import { str, toActionError, type ActionState } from "@/lib/actions";

async function setActiveWorkspace(id: string) {
  (await cookies()).set(WORKSPACE_COOKIE, id, { path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 365 });
}

export async function createWorkspaceAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const name = str(formData, "name", 80);
  const type = str(formData, "type") as WorkspaceType;
  const currency = str(formData, "currency");
  if (name.length < 2) return { fieldErrors: { name: "Give the workspace a name." } };
  if (!WORKSPACE_TYPES.some((t) => t.value === type)) return { fieldErrors: { type: "Choose a type." } };
  if (!(CURRENCIES as readonly string[]).includes(currency)) return { fieldErrors: { currency: "Choose a currency." } };
  const id = createWorkspace(user.id, name, type, currency);
  await setActiveWorkspace(id);
  redirect("/dashboard");
}

export async function switchWorkspace(formData: FormData) {
  const user = await requireUser();
  const id = str(formData, "workspaceId");
  if (listWorkspaces(user.id).some((w) => w.id === id)) await setActiveWorkspace(id);
  redirect("/dashboard");
}

export async function updateWorkspace(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { user, workspace } = await requirePermission("workspace:settings");
    const name = str(formData, "name", 80);
    const currency = str(formData, "currency");
    if (name.length < 2) return { fieldErrors: { name: "Give the workspace a name." } };
    if (!(CURRENCIES as readonly string[]).includes(currency)) return { fieldErrors: { currency: "Choose a currency." } };
    run("UPDATE workspaces SET name = ?, currency = ? WHERE id = ?", name, currency, workspace.id);
    logActivity({
      workspaceId: workspace.id, actorId: user.id, action: "workspace.updated", entityType: "workspace", entityId: workspace.id,
      summary: `updated workspace settings (name "${name}", currency ${currency})`,
    });
    revalidatePath("/", "layout");
    return { success: "Settings saved." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function createInvite(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { user, workspace } = await requirePermission("member:invite");
    const role = str(formData, "role") as Role;
    if (!["admin", "member", "viewer"].includes(role)) return { error: "Choose a role." };
    if (role === "admin" && workspace.role !== "owner") return { error: "Only owners can invite admins." };
    const code = randomBytes(9).toString("base64url");
    const expires = new Date(Date.now() + 7 * 86_400_000).toISOString();
    run("INSERT INTO invites (code, workspace_id, role, created_by, expires_at) VALUES (?, ?, ?, ?, ?)", code, workspace.id, role, user.id, expires);
    logActivity({ workspaceId: workspace.id, actorId: user.id, action: "invite.created", entityType: "invite", entityId: code, summary: `created an invite link for a new ${ROLE_LABELS[role].toLowerCase()}` });
    revalidatePath("/members");
    return { success: "Invite link created. Share it with the person you want to add." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function revokeInvite(formData: FormData) {
  const { user, workspace } = await requirePermission("member:invite");
  const code = str(formData, "code");
  run("UPDATE invites SET revoked_at = datetime('now') WHERE code = ? AND workspace_id = ? AND revoked_at IS NULL", code, workspace.id);
  logActivity({ workspaceId: workspace.id, actorId: user.id, action: "invite.revoked", entityType: "invite", entityId: code, summary: "revoked an invite link" });
  revalidatePath("/members");
}

export async function acceptInvite(formData: FormData) {
  const user = await requireUser();
  const code = str(formData, "code");
  const invite = get<{ workspace_id: string; role: Role; expires_at: string; revoked_at: string | null }>(
    "SELECT workspace_id, role, expires_at, revoked_at FROM invites WHERE code = ?",
    code,
  );
  if (!invite || invite.revoked_at || new Date(invite.expires_at) < new Date()) redirect(`/invite/${code}`);
  transaction(() => {
    const existing = get("SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ?", invite.workspace_id, user.id);
    if (existing) return;
    run("INSERT INTO memberships (workspace_id, user_id, role) VALUES (?, ?, ?)", invite.workspace_id, user.id, invite.role);
    run("UPDATE invites SET uses = uses + 1 WHERE code = ?", code);
    logActivity({ workspaceId: invite.workspace_id, actorId: user.id, action: "member.joined", entityType: "member", entityId: user.id, summary: `joined as ${ROLE_LABELS[invite.role].toLowerCase()} via invite link` });
  });
  await setActiveWorkspace(invite.workspace_id);
  redirect("/dashboard");
}

function ownerCount(workspaceId: string) {
  return get<{ n: number }>("SELECT COUNT(*) AS n FROM memberships WHERE workspace_id = ? AND role = 'owner'", workspaceId)!.n;
}

export async function changeRole(formData: FormData) {
  const { user, workspace } = await requirePermission("member:manage");
  const userId = str(formData, "userId");
  const role = str(formData, "role") as Role;
  if (!(role in ROLE_LABELS)) return;
  const target = get<{ role: Role; name: string }>(
    "SELECT m.role, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.user_id = ?",
    workspace.id, userId,
  );
  if (!target || target.role === role) return;
  if (target.role === "owner" && ownerCount(workspace.id) <= 1) return; // keep at least one owner
  run("UPDATE memberships SET role = ? WHERE workspace_id = ? AND user_id = ?", role, workspace.id, userId);
  logActivity({ workspaceId: workspace.id, actorId: user.id, action: "member.role_changed", entityType: "member", entityId: userId, summary: `changed ${target.name}'s role from ${ROLE_LABELS[target.role]} to ${ROLE_LABELS[role]}` });
  revalidatePath("/members");
}

export async function removeMember(formData: FormData) {
  const { user, workspace } = await requirePermission("member:manage");
  const userId = str(formData, "userId");
  const target = get<{ role: Role; name: string }>(
    "SELECT m.role, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.user_id = ?",
    workspace.id, userId,
  );
  if (!target) return;
  if (target.role === "owner" && ownerCount(workspace.id) <= 1) return;
  // Membership ends, but everything they recorded stays in the permanent history.
  run("DELETE FROM memberships WHERE workspace_id = ? AND user_id = ?", workspace.id, userId);
  run("UPDATE bills SET assignee_id = NULL WHERE workspace_id = ? AND assignee_id = ?", workspace.id, userId);
  logActivity({ workspaceId: workspace.id, actorId: user.id, action: "member.removed", entityType: "member", entityId: userId, summary: `removed ${target.name} from the workspace` });
  revalidatePath("/members");
}

export async function leaveWorkspace() {
  const { user, workspace } = await requireContext();
  if (workspace.role === "owner" && ownerCount(workspace.id) <= 1) {
    redirect("/settings?error=last-owner");
  }
  run("DELETE FROM memberships WHERE workspace_id = ? AND user_id = ?", workspace.id, user.id);
  run("UPDATE bills SET assignee_id = NULL WHERE workspace_id = ? AND assignee_id = ?", workspace.id, user.id);
  logActivity({ workspaceId: workspace.id, actorId: user.id, action: "member.left", entityType: "member", entityId: user.id, summary: "left the workspace" });
  (await cookies()).delete(WORKSPACE_COOKIE);
  redirect("/dashboard");
}

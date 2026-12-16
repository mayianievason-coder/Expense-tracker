import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import { requireUser, type User } from "./auth";
import type { Role, WorkspaceType } from "./constants";
import { todayIn } from "./dates";

export const WORKSPACE_COOKIE = "et_workspace";

export type Workspace = {
  id: string;
  name: string;
  type: WorkspaceType;
  currency: string;
  timezone: string;
  fiscal_year_start: number;
  archived_at: string | null;
  role: Role;
};

export type Context = {
  user: User;
  /** The active workspace. */
  workspace: Workspace;
  /** Workspaces shown in the switcher (not archived). */
  workspaces: Workspace[];
  /** Archived workspaces the user belongs to (read-only; owners can restore). */
  archived: Workspace[];
  /** Today's date in the active workspace's timezone. */
  today: string;
};

/** Every workspace the user belongs to, archived ones included. */
export async function listWorkspaces(userId: string): Promise<Workspace[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .select("role, joined_at, workspace:workspaces!inner(id, name, type, currency, timezone, fiscal_year_start, archived_at)")
    .eq("user_id", userId)
    .order("joined_at");
  if (error) throw error;
  type Row = { role: Role; workspace: Omit<Workspace, "role"> };
  return (data as unknown as Row[]).map((m) => ({ ...m.workspace, role: m.role }));
}

/**
 * The signed-in user plus their active workspace (from a cookie, falling back
 * to their first workspace). Redirects to sign-in / onboarding when needed.
 */
export const requireContext = cache(async (): Promise<Context> => {
  const user = await requireUser();
  const all = await listWorkspaces(user.id);
  const workspaces = all.filter((w) => !w.archived_at);
  const archived = all.filter((w) => w.archived_at);
  if (workspaces.length === 0) redirect("/onboarding");
  const wanted = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];
  return { user, workspace, workspaces, archived, today: todayIn(workspace.timezone) };
});

// ---------- permissions (UI hints; Postgres RLS is the real enforcement) ----------

export type Permission =
  | "expense:create"
  | "expense:edit-any"
  | "bill:pay"
  | "bill:manage"
  | "category:manage"
  | "method:manage"
  | "member:invite"
  | "member:invite-admin"
  | "member:manage"
  | "workspace:settings";

export const PERMISSIONS: Record<Role, Permission[]> = {
  owner: [
    "expense:create", "expense:edit-any", "bill:pay", "bill:manage", "category:manage", "method:manage",
    "member:invite", "member:invite-admin", "member:manage", "workspace:settings",
  ],
  admin: ["expense:create", "expense:edit-any", "bill:pay", "bill:manage", "category:manage", "method:manage", "member:invite"],
  approver: [], // reviews expenses; approval actions arrive in Milestone 5
  member: ["expense:create", "bill:pay"],
  viewer: [],
};

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role].includes(permission);
}

/** Members may edit/void expenses they recorded; admins and owners may edit any. */
export function canEditExpense(ws: Workspace, userId: string, createdBy: string): boolean {
  return can(ws.role, "expense:edit-any") || (ws.role === "member" && createdBy === userId);
}

export class PermissionError extends Error {}

export async function requirePermission(permission: Permission): Promise<Context> {
  const ctx = await requireContext();
  if (!can(ctx.workspace.role, permission)) {
    throw new PermissionError("You don't have permission to do that in this workspace.");
  }
  return ctx;
}

import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { all } from "./db";
import { requireUser, type User } from "./auth";
import type { Role, WorkspaceType } from "./constants";

export const WORKSPACE_COOKIE = "et_workspace";

export type Workspace = {
  id: string;
  name: string;
  type: WorkspaceType;
  currency: string;
  role: Role;
};

export type Context = { user: User; workspace: Workspace; workspaces: Workspace[] };

export function listWorkspaces(userId: string): Workspace[] {
  return all<Workspace>(
    `SELECT w.id, w.name, w.type, w.currency, m.role
       FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
      WHERE m.user_id = ?
      ORDER BY w.created_at`,
    userId,
  );
}

/**
 * The signed-in user plus their active workspace (from a cookie, falling back
 * to their first workspace). Redirects to login / onboarding when needed.
 */
export const requireContext = cache(async (): Promise<Context> => {
  const user = await requireUser();
  const workspaces = listWorkspaces(user.id);
  if (workspaces.length === 0) redirect("/onboarding");
  const wanted = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];
  return { user, workspace, workspaces };
});

// ---------- permissions ----------

export type Permission =
  | "transaction:create"
  | "transaction:edit-any"
  | "bill:pay"
  | "bill:manage"
  | "category:manage"
  | "member:invite"
  | "member:manage"
  | "workspace:settings";

const MATRIX: Record<Role, Permission[]> = {
  owner: [
    "transaction:create", "transaction:edit-any", "bill:pay", "bill:manage",
    "category:manage", "member:invite", "member:manage", "workspace:settings",
  ],
  admin: ["transaction:create", "transaction:edit-any", "bill:pay", "bill:manage", "category:manage", "member:invite"],
  member: ["transaction:create", "bill:pay"],
  viewer: [],
};

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role].includes(permission);
}

/** Members may edit/void transactions they recorded; admins and owners may edit any. */
export function canEditTransaction(ws: Workspace, userId: string, createdBy: string): boolean {
  return can(ws.role, "transaction:edit-any") || (ws.role === "member" && createdBy === userId);
}

export class PermissionError extends Error {}

export async function requirePermission(permission: Permission): Promise<Context> {
  const ctx = await requireContext();
  if (!can(ctx.workspace.role, permission)) {
    throw new PermissionError("You don't have permission to do that in this workspace.");
  }
  return ctx;
}

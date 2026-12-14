export type WorkspaceType = "personal" | "family" | "business" | "organization";
export type Role = "owner" | "admin" | "approver" | "member" | "viewer";

export const WORKSPACE_TYPES: { value: WorkspaceType; label: string; hint: string }[] = [
  { value: "personal", label: "Personal", hint: "Just you" },
  { value: "family", label: "Family / household", hint: "Share with people you live with" },
  { value: "business", label: "Business", hint: "Company spending across a team" },
  { value: "organization", label: "Organization", hint: "Clubs, NGOs, churches, committees" },
];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  approver: "Approver",
  member: "Member",
  viewer: "Viewer",
};

export const ROLE_HINTS: Record<Role, string> = {
  owner: "Full control, including members and settings",
  admin: "Manage bills, categories and invites; edit any expense",
  approver: "Reviews and approves expenses (approvals arrive in a later release); read-only until then",
  member: "Record expenses, edit their own, mark bills paid",
  viewer: "Read-only access to everything, e.g. auditors or board members",
};

export const PAYMENT_METHODS = ["Cash", "Card", "Bank transfer", "Mobile money", "Cheque", "Other"] as const;

/** Category identity colors — validated categorical palette, fixed order. Mirrors create_workspace() in SQL. */
export const CATEGORY_COLORS = [
  "#2a78d6", // blue
  "#eb6834", // orange
  "#1baf7a", // aqua
  "#eda100", // yellow
  "#e87ba4", // magenta
  "#008300", // green
  "#6250d6", // violet
  "#e34948", // red
];

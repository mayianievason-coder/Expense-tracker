import "server-only";
import { createClient } from "./supabase/server";
import { addMonths, monthStart, type Recurrence } from "./dates";
import type { Role } from "./constants";

/*
 * Read models for pages. Every query runs as the signed-in user, so Postgres
 * Row Level Security decides what is visible; these functions only shape data.
 */

function unwrap<T>({ data, error }: { data: T | null; error: unknown }): T {
  if (error) throw error;
  return data as T;
}

export type Category = {
  id: string;
  name: string;
  color: string;
  monthly_budget_minor: number | null;
  archived: boolean;
};

export type Member = { id: string; name: string; email: string; role: Role; joined_at: string };

export type ExpenseRow = {
  id: string;
  amount_minor: number;
  currency: string;
  /** Units of the workspace currency per 1 unit of `currency` (1 when they match). */
  fx_rate: number;
  /** The amount in the workspace currency; all totals use this. */
  base_amount_minor: number;
  tags: string[];
  occurred_on: string;
  payee: string;
  method: string;
  notes: string | null;
  status: "active" | "voided";
  version: number;
  bill_id: string | null;
  created_by: string;
  created_at: string;
  category_id: string | null;
  category: { name: string; color: string } | null;
  creator: { name: string };
};

export type Bill = {
  id: string;
  name: string;
  amount_minor: number;
  category_id: string | null;
  payee: string | null;
  next_due_on: string;
  recurrence: Recurrence;
  remind_days_before: number;
  assignee_id: string | null;
  notes: string | null;
  active: boolean;
  category: { name: string; color: string } | null;
  assignee: { name: string } | null;
  creator: { name: string };
};

export async function getCategories(workspaceId: string, includeArchived = false): Promise<Category[]> {
  const supabase = await createClient();
  let q = supabase
    .from("categories")
    .select("id, name, color, monthly_budget_minor, archived")
    .eq("workspace_id", workspaceId)
    .order("archived")
    .order("name");
  if (!includeArchived) q = q.eq("archived", false);
  return unwrap(await q);
}

const ROLE_ORDER: Record<Role, number> = { owner: 0, admin: 1, approver: 2, member: 3, viewer: 4 };

export async function getMembers(workspaceId: string): Promise<Member[]> {
  const supabase = await createClient();
  type Row = { role: Role; joined_at: string; profile: { id: string; name: string; email: string } };
  const rows = unwrap(
    await supabase
      .from("memberships")
      .select("role, joined_at, profile:profiles!inner(id, name, email)")
      .eq("workspace_id", workspaceId),
  ) as unknown as Row[];
  return rows
    .map((m) => ({ ...m.profile, role: m.role, joined_at: m.joined_at }))
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name));
}

// ---------- expenses ----------

export type ExpenseFilters = {
  from?: string;
  to?: string;
  category?: string;
  member?: string;
  q?: string;
  tag?: string;
  /** "voided" is the database value for archived expenses. */
  status?: "active" | "voided" | "all";
};

const EXPENSE_SELECT =
  "id, amount_minor, currency, fx_rate, base_amount_minor, tags, occurred_on, payee, method, notes, status, version, " +
  "bill_id, created_by, created_at, category_id, " +
  "category:categories(name, color), creator:profiles!expenses_created_by_fkey(name)";

/** Characters that would break a PostgREST `or=` filter. */
const sanitizeSearch = (q: string) => q.replace(/[,()*%\\"]/g, " ").trim();

/** numeric columns may arrive as strings; normalize. */
function normalizeExpense<T extends { fx_rate: number | string; tags: string[] | null }>(e: T): T {
  return { ...e, fx_rate: Number(e.fx_rate), tags: e.tags ?? [] };
}

/** Position in the list, for keyset ("next page") pagination. */
export type ExpenseCursor = { occurred_on: string; created_at: string; id: string };

export function encodeCursor(e: ExpenseCursor): string {
  return Buffer.from(JSON.stringify([e.occurred_on, e.created_at, e.id])).toString("base64url");
}

export function decodeCursor(s: string | undefined): ExpenseCursor | null {
  if (!s) return null;
  try {
    const [occurred_on, created_at, id] = JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
    if (/^\d{4}-\d{2}-\d{2}$/.test(occurred_on) && typeof created_at === "string" && /^[0-9a-f-]{36}$/.test(id)) {
      return { occurred_on, created_at, id };
    }
  } catch {
    // A tampered or stale cursor just starts from the first page.
  }
  return null;
}

/**
 * One page of expenses, newest first. Keyset pagination: each page continues
 * strictly after `after` in (occurred_on, created_at, id) order, so pages are
 * stable even while people add expenses.
 */
export async function listExpenses(
  workspaceId: string,
  f: ExpenseFilters,
  opts: { limit?: number; after?: ExpenseCursor | null } = {},
): Promise<{ rows: ExpenseRow[]; next: string | null }> {
  const limit = opts.limit ?? 100;
  const supabase = await createClient();
  let q = supabase.from("expenses").select(EXPENSE_SELECT).eq("workspace_id", workspaceId);
  if (f.from) q = q.gte("occurred_on", f.from);
  if (f.to) q = q.lte("occurred_on", f.to);
  if (f.category === "none") q = q.is("category_id", null);
  else if (f.category) q = q.eq("category_id", f.category);
  if (f.member) q = q.eq("created_by", f.member);
  if (f.tag) q = q.contains("tags", [f.tag]);
  const search = f.q ? sanitizeSearch(f.q) : "";
  if (search) q = q.or(`payee.ilike.*${search}*,notes.ilike.*${search}*`);
  if (f.status !== "all") q = q.eq("status", f.status ?? "active");
  const a = opts.after;
  if (a) {
    const t = `"${a.created_at}"`;
    q = q.or(
      `occurred_on.lt.${a.occurred_on},` +
        `and(occurred_on.eq.${a.occurred_on},created_at.lt.${t}),` +
        `and(occurred_on.eq.${a.occurred_on},created_at.eq.${t},id.lt.${a.id})`,
    );
  }
  q = q
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1); // one extra row tells us whether there is a next page
  const all = (unwrap(await q) as unknown as ExpenseRow[]).map(normalizeExpense);
  const rows = all.slice(0, limit);
  const next = all.length > limit ? encodeCursor(rows[rows.length - 1]) : null;
  return { rows, next };
}

export async function sumExpenses(workspaceId: string, f: ExpenseFilters): Promise<{ total: number; count: number }> {
  const supabase = await createClient();
  const rows = unwrap(
    await supabase.rpc("expense_totals", {
      p_ws: workspaceId,
      p_from: f.from ?? null,
      p_to: f.to ?? null,
      p_category: f.category ?? null,
      p_member: f.member ?? null,
      p_q: f.q ? sanitizeSearch(f.q) || null : null,
      p_tag: f.tag ?? null,
    }),
  ) as { total: number; count: number }[];
  return { total: Number(rows[0]?.total ?? 0), count: Number(rows[0]?.count ?? 0) };
}

export async function getExpense(workspaceId: string, id: string): Promise<ExpenseRow | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("expenses").select(EXPENSE_SELECT).eq("workspace_id", workspaceId).eq("id", id).maybeSingle();
  return data ? normalizeExpense(data as unknown as ExpenseRow) : null;
}

export type Version = {
  id: string;
  version: number;
  amount_minor: number;
  currency: string;
  /** null on versions written before multi-currency existed */
  fx_rate: number | null;
  base_amount_minor: number | null;
  tags: string[] | null;
  category_id: string | null;
  occurred_on: string;
  payee: string;
  method: string;
  notes: string | null;
  status: string;
  change_type: "created" | "edited" | "voided" | "restored";
  change_note: string | null;
  changed_at: string;
  changer: { name: string } | null;
};

export async function getVersions(expenseId: string): Promise<Version[]> {
  const supabase = await createClient();
  const rows = unwrap(
    await supabase
      .from("expense_versions")
      .select(
        "id, version, amount_minor, currency, fx_rate, base_amount_minor, tags, category_id, occurred_on, payee, method, " +
          "notes, status, change_type, change_note, changed_at, changer:profiles(name)",
      )
      .eq("expense_id", expenseId)
      .order("version", { ascending: false }),
  ) as unknown as Version[];
  return rows.map((v) => ({ ...v, fx_rate: v.fx_rate == null ? null : Number(v.fx_rate) }));
}

export type Duplicate = { id: string; payee: string; occurred_on: string; amount_minor: number; currency: string; created_by_name: string };

/** Active expenses that look like this one (same amount & currency, same payee, ±2 days). */
export async function findDuplicates(
  workspaceId: string,
  e: { amount_minor: number; currency: string; payee: string; occurred_on: string },
  excludeId?: string,
): Promise<Duplicate[]> {
  const supabase = await createClient();
  return unwrap(
    await supabase.rpc("find_duplicate_expenses", {
      p_ws: workspaceId,
      p_amount_minor: e.amount_minor,
      p_currency: e.currency,
      p_payee: e.payee,
      p_occurred_on: e.occurred_on,
      p_exclude: excludeId ?? null,
    }),
  ) as Duplicate[];
}

// ---------- payment methods & saved filters ----------

export type PaymentMethod = { id: string; name: string; archived: boolean };

export async function getPaymentMethods(workspaceId: string, includeArchived = false): Promise<PaymentMethod[]> {
  const supabase = await createClient();
  let q = supabase.from("payment_methods").select("id, name, archived").eq("workspace_id", workspaceId).order("name");
  if (!includeArchived) q = q.eq("archived", false);
  return unwrap(await q);
}

export type SavedFilter = { id: string; name: string; query: string };

export async function getSavedFilters(workspaceId: string, userId: string): Promise<SavedFilter[]> {
  const supabase = await createClient();
  return unwrap(
    await supabase
      .from("saved_filters")
      .select("id, name, query")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .order("created_at"),
  );
}

/** Whether a workspace has recorded any expense (its currency is then fixed). */
export async function hasExpenses(workspaceId: string): Promise<boolean> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("expenses")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId);
  if (error) throw error;
  return (count ?? 0) > 0;
}

// ---------- dashboard ----------

export async function spendByCategory(workspaceId: string, from: string, to: string) {
  const supabase = await createClient();
  return unwrap(await supabase.rpc("spend_by_category", { p_ws: workspaceId, p_from: from, p_to: to })) as {
    id: string | null; name: string | null; color: string | null; budget: number | null; total: number;
  }[];
}

export async function spendByMember(workspaceId: string, from: string, to: string) {
  const supabase = await createClient();
  return unwrap(await supabase.rpc("spend_by_member", { p_ws: workspaceId, p_from: from, p_to: to })) as {
    id: string; name: string; total: number; count: number;
  }[];
}

/** Totals for the last `n` months ending with the month containing `anchor` (oldest first). */
export async function monthlyTotals(workspaceId: string, anchor: string, n = 6) {
  const supabase = await createClient();
  const rows = unwrap(
    await supabase.rpc("monthly_totals", { p_ws: workspaceId, p_anchor: anchor, p_months: n }),
  ) as { month: string; total: number }[];
  const byMonth = new Map(rows.map((r) => [r.month.slice(0, 7), Number(r.total)]));
  return Array.from({ length: n }, (_, i) => monthStart(addMonths(monthStart(anchor), i - (n - 1)))).map((m) => ({
    month: m,
    total: byMonth.get(m.slice(0, 7)) ?? 0,
  }));
}

// ---------- bills ----------

const BILL_SELECT =
  "id, name, amount_minor, category_id, payee, next_due_on, recurrence, remind_days_before, assignee_id, notes, active, " +
  "category:categories(name, color), assignee:profiles!bills_assignee_id_fkey(name), creator:profiles!bills_created_by_fkey(name)";

export async function listBills(workspaceId: string, active: boolean): Promise<Bill[]> {
  const supabase = await createClient();
  return unwrap(
    await supabase.from("bills").select(BILL_SELECT).eq("workspace_id", workspaceId).eq("active", active).order("next_due_on"),
  ) as unknown as Bill[];
}

export async function getBill(workspaceId: string, id: string): Promise<Bill | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("bills").select(BILL_SELECT).eq("workspace_id", workspaceId).eq("id", id).maybeSingle();
  return (data as unknown as Bill) ?? null;
}

export async function upcomingBills(workspaceId: string, until: string): Promise<Bill[]> {
  const supabase = await createClient();
  return unwrap(
    await supabase
      .from("bills")
      .select(BILL_SELECT)
      .eq("workspace_id", workspaceId)
      .eq("active", true)
      .lte("next_due_on", until)
      .order("next_due_on"),
  ) as unknown as Bill[];
}

export async function billPayments(workspaceId: string, billId: string) {
  const supabase = await createClient();
  return unwrap(
    await supabase
      .from("expenses")
      .select("id, amount_minor, occurred_on, status, creator:profiles!expenses_created_by_fkey(name)")
      .eq("workspace_id", workspaceId)
      .eq("bill_id", billId)
      .order("occurred_on", { ascending: false })
      .limit(12),
  ) as unknown as { id: string; amount_minor: number; occurred_on: string; status: string; creator: { name: string } }[];
}

// ---------- invites ----------

export async function listOpenInvites(workspaceId: string) {
  const supabase = await createClient();
  return unwrap(
    await supabase
      .from("invites")
      .select("code, role, expires_at, uses, creator:profiles(name)")
      .eq("workspace_id", workspaceId)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }),
  ) as unknown as { code: string; role: Role; expires_at: string; uses: number; creator: { name: string } }[];
}

// ---------- audit log & notifications ----------

export type AuditRow = {
  seq: number;
  entity_type: string;
  entity_id: string | null;
  action: "insert" | "update" | "delete";
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
  actor_id: string | null;
  actor: { name: string } | null;
};

/** Newest first. Paginate with `before` = the last row's `seq`. */
export async function listAudit(
  workspaceId: string,
  opts: { limit?: number; before?: number; type?: string } = {},
): Promise<AuditRow[]> {
  const supabase = await createClient();
  let q = supabase
    .from("audit_log")
    .select("seq, entity_type, entity_id, action, old_data, new_data, created_at, actor_id, actor:profiles(name)")
    .eq("workspace_id", workspaceId);
  if (opts.before) q = q.lt("seq", opts.before);
  if (opts.type) q = q.eq("entity_type", opts.type);
  return unwrap(await q.order("seq", { ascending: false }).limit(opts.limit ?? 50)) as unknown as AuditRow[];
}

/**
 * Display names for everyone referenced by these audit rows: current members
 * plus former ones (RLS lets members see people who acted in, or were
 * members of, their workspace).
 */
export async function namesForAudit(workspaceId: string, rows: AuditRow[]): Promise<Map<string, string>> {
  const members = await getMembers(workspaceId);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const referenced = new Set<string>();
  for (const r of rows) {
    if (r.actor_id) referenced.add(r.actor_id);
    if (r.entity_type === "memberships" && r.entity_id) referenced.add(r.entity_id);
  }
  const missing = [...referenced].filter((id) => !names.has(id));
  if (missing.length) {
    const supabase = await createClient();
    const { data } = await supabase.from("profiles").select("id, name").in("id", missing);
    for (const p of data ?? []) names.set(p.id, p.name);
  }
  return names;
}

export type Notification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  created_at: string;
  read_at: string | null;
};

export async function listNotifications(userId: string, limit = 100): Promise<Notification[]> {
  const supabase = await createClient();
  return unwrap(
    await supabase
      .from("notifications")
      .select("id, kind, title, body, link, created_at, read_at")
      .eq("user_id", userId)
      .order("read_at", { ascending: false, nullsFirst: true })
      .order("created_at", { ascending: false })
      .limit(limit),
  );
}

export async function unreadCount(userId: string): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("read_at", null);
  if (error) throw error;
  return count ?? 0;
}

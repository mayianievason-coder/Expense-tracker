import "server-only";
import type { SQLInputValue } from "node:sqlite";
import { all, get } from "./db";
import { addMonths, monthEnd, monthStart, type Recurrence } from "./dates";
import type { Role } from "./constants";

export type Category = {
  id: string;
  name: string;
  color: string;
  monthly_budget_cents: number | null;
  archived: number;
};

export type Member = { id: string; name: string; email: string; role: Role; joined_at: string };

export type TxListRow = {
  id: string;
  amount_cents: number;
  occurred_on: string;
  payee: string;
  method: string;
  notes: string | null;
  status: "active" | "voided";
  revision: number;
  bill_id: string | null;
  created_by: string;
  created_at: string;
  category_id: string | null;
  category_name: string | null;
  category_color: string | null;
  created_by_name: string;
};

export type Bill = {
  id: string;
  name: string;
  amount_cents: number;
  category_id: string | null;
  category_name: string | null;
  category_color: string | null;
  payee: string | null;
  next_due_on: string;
  recurrence: Recurrence;
  remind_days_before: number;
  assignee_id: string | null;
  assignee_name: string | null;
  notes: string | null;
  active: number;
  created_by_name: string;
};

export function getCategories(workspaceId: string, includeArchived = false): Category[] {
  return all<Category>(
    `SELECT id, name, color, monthly_budget_cents, archived FROM categories
      WHERE workspace_id = ? ${includeArchived ? "" : "AND archived = 0"} ORDER BY archived, name`,
    workspaceId,
  );
}

export function getMembers(workspaceId: string): Member[] {
  return all<Member>(
    `SELECT u.id, u.name, u.email, m.role, m.joined_at FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.workspace_id = ?
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, u.name`,
    workspaceId,
  );
}

// ---------- transactions ----------

export type TxFilters = {
  from?: string;
  to?: string;
  category?: string;
  member?: string;
  q?: string;
  status?: "active" | "voided" | "all";
};

const TX_SELECT = `
  SELECT t.id, t.amount_cents, t.occurred_on, t.payee, t.method, t.notes, t.status, t.revision, t.bill_id,
         t.created_by, t.created_at, t.category_id, c.name AS category_name, c.color AS category_color,
         u.name AS created_by_name
    FROM transactions t
    LEFT JOIN categories c ON c.id = t.category_id
    JOIN users u ON u.id = t.created_by`;

function txWhere(workspaceId: string, f: TxFilters): { where: string; params: SQLInputValue[] } {
  const clauses = ["t.workspace_id = ?"];
  const params: SQLInputValue[] = [workspaceId];
  if (f.from) { clauses.push("t.occurred_on >= ?"); params.push(f.from); }
  if (f.to) { clauses.push("t.occurred_on <= ?"); params.push(f.to); }
  if (f.category === "none") clauses.push("t.category_id IS NULL");
  else if (f.category) { clauses.push("t.category_id = ?"); params.push(f.category); }
  if (f.member) { clauses.push("t.created_by = ?"); params.push(f.member); }
  if (f.q) {
    clauses.push("(t.payee LIKE ? OR t.notes LIKE ?)");
    params.push(`%${f.q}%`, `%${f.q}%`);
  }
  if (f.status !== "all") { clauses.push("t.status = ?"); params.push(f.status ?? "active"); }
  return { where: clauses.join(" AND "), params };
}

export function listTransactions(workspaceId: string, f: TxFilters, limit = 500): TxListRow[] {
  const { where, params } = txWhere(workspaceId, f);
  return all<TxListRow>(`${TX_SELECT} WHERE ${where} ORDER BY t.occurred_on DESC, t.created_at DESC LIMIT ?`, ...params, limit);
}

export function sumTransactions(workspaceId: string, f: TxFilters): { total: number; count: number } {
  const { where, params } = txWhere(workspaceId, { ...f, status: "active" });
  return get<{ total: number; count: number }>(
    `SELECT COALESCE(SUM(t.amount_cents), 0) AS total, COUNT(*) AS count FROM transactions t WHERE ${where}`,
    ...params,
  )!;
}

export function getTransactionDetail(workspaceId: string, id: string): TxListRow | undefined {
  return get<TxListRow>(`${TX_SELECT} WHERE t.workspace_id = ? AND t.id = ?`, workspaceId, id);
}

export type Revision = {
  id: string;
  revision: number;
  amount_cents: number;
  category_name: string | null;
  occurred_on: string;
  payee: string;
  method: string;
  notes: string | null;
  status: string;
  change_type: "created" | "edited" | "voided" | "restored";
  change_note: string | null;
  changed_by_name: string;
  changed_at: string;
};

export function getRevisions(transactionId: string): Revision[] {
  return all<Revision>(
    `SELECT r.id, r.revision, r.amount_cents, c.name AS category_name, r.occurred_on, r.payee, r.method, r.notes,
            r.status, r.change_type, r.change_note, u.name AS changed_by_name, r.changed_at
       FROM transaction_revisions r
       LEFT JOIN categories c ON c.id = r.category_id
       JOIN users u ON u.id = r.changed_by
      WHERE r.transaction_id = ?
      ORDER BY r.revision DESC`,
    transactionId,
  );
}

// ---------- dashboard ----------

export function spendByCategory(workspaceId: string, from: string, to: string) {
  return all<{ id: string | null; name: string | null; color: string | null; budget: number | null; total: number }>(
    `SELECT c.id, c.name, c.color, c.monthly_budget_cents AS budget, SUM(t.amount_cents) AS total
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.workspace_id = ? AND t.status = 'active' AND t.occurred_on BETWEEN ? AND ?
      GROUP BY c.id ORDER BY total DESC`,
    workspaceId, from, to,
  );
}

export function spendByMember(workspaceId: string, from: string, to: string) {
  return all<{ id: string; name: string; total: number; count: number }>(
    `SELECT u.id, u.name, SUM(t.amount_cents) AS total, COUNT(*) AS count
       FROM transactions t JOIN users u ON u.id = t.created_by
      WHERE t.workspace_id = ? AND t.status = 'active' AND t.occurred_on BETWEEN ? AND ?
      GROUP BY u.id ORDER BY total DESC`,
    workspaceId, from, to,
  );
}

/** Totals for the last `n` months ending with the month containing `anchor` (oldest first). */
export function monthlyTotals(workspaceId: string, anchor: string, n = 6) {
  const months = Array.from({ length: n }, (_, i) => monthStart(addMonths(monthStart(anchor), i - (n - 1))));
  const rows = all<{ month: string; total: number }>(
    `SELECT substr(occurred_on, 1, 7) AS month, SUM(amount_cents) AS total FROM transactions
      WHERE workspace_id = ? AND status = 'active' AND occurred_on BETWEEN ? AND ?
      GROUP BY month`,
    workspaceId, months[0], monthEnd(anchor),
  );
  const byMonth = new Map(rows.map((r) => [r.month, r.total]));
  return months.map((m) => ({ month: m, total: byMonth.get(m.slice(0, 7)) ?? 0 }));
}

// ---------- bills ----------

const BILL_SELECT = `
  SELECT b.id, b.name, b.amount_cents, b.category_id, c.name AS category_name, c.color AS category_color, b.payee,
         b.next_due_on, b.recurrence, b.remind_days_before, b.assignee_id, a.name AS assignee_name, b.notes, b.active,
         u.name AS created_by_name
    FROM bills b
    LEFT JOIN categories c ON c.id = b.category_id
    LEFT JOIN users a ON a.id = b.assignee_id
    JOIN users u ON u.id = b.created_by`;

export function listBills(workspaceId: string, active: boolean): Bill[] {
  return all<Bill>(`${BILL_SELECT} WHERE b.workspace_id = ? AND b.active = ? ORDER BY b.next_due_on`, workspaceId, active ? 1 : 0);
}

export function upcomingBills(workspaceId: string, until: string): Bill[] {
  return all<Bill>(
    `${BILL_SELECT} WHERE b.workspace_id = ? AND b.active = 1 AND b.next_due_on <= ? ORDER BY b.next_due_on`,
    workspaceId, until,
  );
}

export function billPayments(workspaceId: string, billId: string) {
  return all<{ id: string; amount_cents: number; occurred_on: string; status: string; created_by_name: string }>(
    `SELECT t.id, t.amount_cents, t.occurred_on, t.status, u.name AS created_by_name
       FROM transactions t JOIN users u ON u.id = t.created_by
      WHERE t.workspace_id = ? AND t.bill_id = ? ORDER BY t.occurred_on DESC LIMIT 12`,
    workspaceId, billId,
  );
}

// ---------- activity & notifications ----------

export type ActivityRow = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  created_at: string;
  actor_name: string | null;
  seq: number;
};

/** Newest first. Paginate with `before` = the last row's `seq` (insertion order, never skips ties). */
export function listActivity(workspaceId: string, opts: { limit?: number; before?: number; type?: string } = {}): ActivityRow[] {
  const clauses = ["a.workspace_id = ?"];
  const params: SQLInputValue[] = [workspaceId];
  if (opts.before) { clauses.push("a.rowid < ?"); params.push(opts.before); }
  if (opts.type) { clauses.push("a.entity_type = ?"); params.push(opts.type); }
  return all<ActivityRow>(
    `SELECT a.rowid AS seq, a.id, a.action, a.entity_type, a.entity_id, a.summary, a.created_at, u.name AS actor_name
       FROM activity_log a LEFT JOIN users u ON u.id = a.actor_id
      WHERE ${clauses.join(" AND ")} ORDER BY a.rowid DESC LIMIT ?`,
    ...params, opts.limit ?? 50,
  );
}

export type Notification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  created_at: string;
  read_at: string | null;
  workspace_name: string;
};

export function listNotifications(userId: string, limit = 100): Notification[] {
  return all<Notification>(
    `SELECT n.id, n.kind, n.title, n.body, n.link, n.created_at, n.read_at, w.name AS workspace_name
       FROM notifications n JOIN workspaces w ON w.id = n.workspace_id
       JOIN memberships m ON m.workspace_id = n.workspace_id AND m.user_id = n.user_id
      WHERE n.user_id = ? ORDER BY n.read_at IS NOT NULL, n.created_at DESC LIMIT ?`,
    userId, limit,
  );
}

export function unreadCount(userId: string): number {
  return get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM notifications n
       JOIN memberships m ON m.workspace_id = n.workspace_id AND m.user_id = n.user_id
      WHERE n.user_id = ? AND n.read_at IS NULL`,
    userId,
  )!.n;
}

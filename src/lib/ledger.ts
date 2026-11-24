import "server-only";
import { get, newId, run, transaction } from "./db";
import { logActivity } from "./activity";
import { formatMoney } from "./format";
import { DEFAULT_CATEGORIES, CATEGORY_COLORS, type WorkspaceType } from "./constants";

export type TxFields = {
  amount_cents: number;
  category_id: string | null;
  occurred_on: string;
  payee: string;
  method: string;
  notes: string | null;
};

export type TxRow = TxFields & {
  id: string;
  workspace_id: string;
  bill_id: string | null;
  status: "active" | "voided";
  revision: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
};

type ChangeType = "created" | "edited" | "voided" | "restored";

function writeRevision(tx: TxRow, changeType: ChangeType, actorId: string, note: string | null) {
  run(
    `INSERT INTO transaction_revisions
       (id, transaction_id, revision, amount_cents, category_id, occurred_on, payee, method, notes,
        status, change_type, change_note, changed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(), tx.id, tx.revision, tx.amount_cents, tx.category_id, tx.occurred_on, tx.payee,
    tx.method, tx.notes, tx.status, changeType, note, actorId,
  );
}

export function getTransaction(workspaceId: string, id: string): TxRow | undefined {
  return get<TxRow>("SELECT * FROM transactions WHERE id = ? AND workspace_id = ?", id, workspaceId);
}

export function createTransaction(
  workspaceId: string,
  currency: string,
  actorId: string,
  fields: TxFields,
  opts: { billId?: string | null; note?: string | null } = {},
): string {
  return transaction(() => {
    const id = newId();
    run(
      `INSERT INTO transactions
         (id, workspace_id, amount_cents, category_id, occurred_on, payee, method, notes, bill_id, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, workspaceId, fields.amount_cents, fields.category_id, fields.occurred_on, fields.payee,
      fields.method, fields.notes, opts.billId ?? null, actorId, actorId,
    );
    writeRevision(getTransaction(workspaceId, id)!, "created", actorId, opts.note ?? null);
    logActivity({
      workspaceId, actorId, action: "transaction.created", entityType: "transaction", entityId: id,
      summary: `recorded ${formatMoney(fields.amount_cents, currency)} to ${fields.payee}`,
    });
    return id;
  });
}

function describeChanges(before: TxRow, after: TxFields, currency: string): string[] {
  const changes: string[] = [];
  if (before.amount_cents !== after.amount_cents)
    changes.push(`amount ${formatMoney(before.amount_cents, currency)} → ${formatMoney(after.amount_cents, currency)}`);
  if (before.payee !== after.payee) changes.push(`payee "${before.payee}" → "${after.payee}"`);
  if (before.occurred_on !== after.occurred_on) changes.push(`date ${before.occurred_on} → ${after.occurred_on}`);
  if (before.category_id !== after.category_id) changes.push("category");
  if (before.method !== after.method) changes.push(`method ${before.method} → ${after.method}`);
  if ((before.notes ?? "") !== (after.notes ?? "")) changes.push("notes");
  return changes;
}

export function editTransaction(
  workspaceId: string,
  currency: string,
  actorId: string,
  id: string,
  fields: TxFields,
  reason: string,
): { changed: boolean } {
  return transaction(() => {
    const before = getTransaction(workspaceId, id);
    if (!before) throw new Error("Transaction not found");
    if (before.status === "voided") throw new Error("Restore this transaction before editing it.");
    const changes = describeChanges(before, fields, currency);
    if (changes.length === 0) return { changed: false };
    run(
      `UPDATE transactions SET amount_cents = ?, category_id = ?, occurred_on = ?, payee = ?, method = ?,
              notes = ?, revision = revision + 1, updated_by = ?, updated_at = datetime('now')
        WHERE id = ?`,
      fields.amount_cents, fields.category_id, fields.occurred_on, fields.payee, fields.method,
      fields.notes, actorId, id,
    );
    writeRevision(getTransaction(workspaceId, id)!, "edited", actorId, reason);
    logActivity({
      workspaceId, actorId, action: "transaction.edited", entityType: "transaction", entityId: id,
      summary: `edited a transaction to ${fields.payee} (${changes.join("; ")}) — reason: ${reason}`,
    });
    return { changed: true };
  });
}

export function setTransactionStatus(
  workspaceId: string,
  currency: string,
  actorId: string,
  id: string,
  status: "active" | "voided",
  reason: string,
) {
  transaction(() => {
    const before = getTransaction(workspaceId, id);
    if (!before) throw new Error("Transaction not found");
    if (before.status === status) return;
    run(
      `UPDATE transactions SET status = ?, revision = revision + 1, updated_by = ?, updated_at = datetime('now')
        WHERE id = ?`,
      status, actorId, id,
    );
    const changeType = status === "voided" ? "voided" : "restored";
    writeRevision(getTransaction(workspaceId, id)!, changeType, actorId, reason);
    logActivity({
      workspaceId, actorId, action: `transaction.${changeType}`, entityType: "transaction", entityId: id,
      summary: `${changeType} ${formatMoney(before.amount_cents, currency)} to ${before.payee} — reason: ${reason}`,
    });
  });
}

export function createWorkspace(
  userId: string,
  name: string,
  type: WorkspaceType,
  currency: string,
): string {
  return transaction(() => {
    const id = newId();
    run("INSERT INTO workspaces (id, name, type, currency, created_by) VALUES (?, ?, ?, ?, ?)", id, name, type, currency, userId);
    run("INSERT INTO memberships (workspace_id, user_id, role) VALUES (?, ?, 'owner')", id, userId);
    DEFAULT_CATEGORIES[type].forEach((cat, i) => {
      run(
        "INSERT INTO categories (id, workspace_id, name, color) VALUES (?, ?, ?, ?)",
        newId(), id, cat, CATEGORY_COLORS[i % CATEGORY_COLORS.length],
      );
    });
    logActivity({ workspaceId: id, actorId: userId, action: "workspace.created", entityType: "workspace", entityId: id, summary: `created the workspace "${name}"` });
    return id;
  });
}

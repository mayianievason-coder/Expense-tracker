import "server-only";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

/**
 * SQLite database (Node's built-in `node:sqlite`, no native deps).
 *
 * Permanent history is enforced by the database itself, not just the app:
 *  - transactions can never be deleted (only voided)
 *  - every transaction revision is immutable
 *  - the activity log is append-only
 *  - categories can never be deleted (only archived), so old records keep their labels
 */

const SCHEMA = /* sql */ `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,          -- sha256 of the cookie token
  user_id    TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workspaces (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('personal','family','business','organization')),
  currency   TEXT NOT NULL DEFAULT 'USD',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS memberships (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  user_id      TEXT NOT NULL REFERENCES users(id),
  role         TEXT NOT NULL CHECK (role IN ('owner','admin','member','viewer')),
  joined_at    TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS invites (
  code         TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  role         TEXT NOT NULL CHECK (role IN ('admin','member','viewer')),
  created_by   TEXT NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at   TEXT NOT NULL,
  revoked_at   TEXT,
  uses         INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS categories (
  id                   TEXT PRIMARY KEY,
  workspace_id         TEXT NOT NULL REFERENCES workspaces(id),
  name                 TEXT NOT NULL,
  color                TEXT NOT NULL,
  monthly_budget_cents INTEGER,
  archived             INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bills (
  id                 TEXT PRIMARY KEY,
  workspace_id       TEXT NOT NULL REFERENCES workspaces(id),
  name               TEXT NOT NULL,
  amount_cents       INTEGER NOT NULL CHECK (amount_cents > 0),
  category_id        TEXT REFERENCES categories(id),
  payee              TEXT,
  next_due_on        TEXT NOT NULL,     -- YYYY-MM-DD
  recurrence         TEXT NOT NULL CHECK (recurrence IN ('once','weekly','monthly','quarterly','yearly')),
  remind_days_before INTEGER NOT NULL DEFAULT 3 CHECK (remind_days_before BETWEEN 0 AND 60),
  assignee_id        TEXT REFERENCES users(id),
  notes              TEXT,
  active             INTEGER NOT NULL DEFAULT 1,
  created_by         TEXT NOT NULL REFERENCES users(id),
  created_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Current state of each transaction. Content changes are only made together
-- with a new row in transaction_revisions (see lib/transactions.ts).
CREATE TABLE IF NOT EXISTS transactions (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category_id  TEXT REFERENCES categories(id),
  occurred_on  TEXT NOT NULL,           -- YYYY-MM-DD
  payee        TEXT NOT NULL,
  method       TEXT NOT NULL,
  notes        TEXT,
  bill_id      TEXT REFERENCES bills(id),
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','voided')),
  revision     INTEGER NOT NULL DEFAULT 1,
  created_by   TEXT NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by   TEXT NOT NULL REFERENCES users(id),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tx_ws_date ON transactions(workspace_id, occurred_on);

-- Full snapshot of every version of every transaction. Immutable.
CREATE TABLE IF NOT EXISTS transaction_revisions (
  id             TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions(id),
  revision       INTEGER NOT NULL,
  amount_cents   INTEGER NOT NULL,
  category_id    TEXT,
  occurred_on    TEXT NOT NULL,
  payee          TEXT NOT NULL,
  method         TEXT NOT NULL,
  notes          TEXT,
  status         TEXT NOT NULL,
  change_type    TEXT NOT NULL CHECK (change_type IN ('created','edited','voided','restored')),
  change_note    TEXT,
  changed_by     TEXT NOT NULL REFERENCES users(id),
  changed_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (transaction_id, revision)
);

-- Append-only audit trail of everything that happens in a workspace.
CREATE TABLE IF NOT EXISTS activity_log (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  actor_id     TEXT REFERENCES users(id),
  action       TEXT NOT NULL,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT,
  summary      TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_activity_ws ON activity_log(workspace_id, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  kind         TEXT NOT NULL,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  link         TEXT,
  dedupe_key   TEXT UNIQUE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  read_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read_at);

-- ---------- permanence guarantees ----------
CREATE TRIGGER IF NOT EXISTS no_delete_transactions BEFORE DELETE ON transactions
BEGIN SELECT RAISE(ABORT, 'Transactions are permanent; void them instead'); END;

CREATE TRIGGER IF NOT EXISTS no_update_tx_identity BEFORE UPDATE OF id, workspace_id, created_by, created_at ON transactions
BEGIN SELECT RAISE(ABORT, 'Transaction identity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS no_update_revisions BEFORE UPDATE ON transaction_revisions
BEGIN SELECT RAISE(ABORT, 'Transaction revisions are immutable'); END;

CREATE TRIGGER IF NOT EXISTS no_delete_revisions BEFORE DELETE ON transaction_revisions
BEGIN SELECT RAISE(ABORT, 'Transaction revisions are immutable'); END;

CREATE TRIGGER IF NOT EXISTS no_update_activity BEFORE UPDATE ON activity_log
BEGIN SELECT RAISE(ABORT, 'Activity log is append-only'); END;

CREATE TRIGGER IF NOT EXISTS no_delete_activity BEFORE DELETE ON activity_log
BEGIN SELECT RAISE(ABORT, 'Activity log is append-only'); END;

CREATE TRIGGER IF NOT EXISTS no_delete_categories BEFORE DELETE ON categories
BEGIN SELECT RAISE(ABORT, 'Categories are permanent; archive them instead'); END;

CREATE TRIGGER IF NOT EXISTS no_delete_bills BEFORE DELETE ON bills
BEGIN SELECT RAISE(ABORT, 'Bills are permanent; deactivate them instead'); END;
`;

type Row = Record<string, unknown>;

declare global {
  var __expenseDb: DatabaseSync | undefined;
}

function open(): DatabaseSync {
  const file =
    process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "expense-tracker.db");
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  return db;
}

export function db(): DatabaseSync {
  // Reuse one connection across hot reloads in development.
  globalThis.__expenseDb ??= open();
  return globalThis.__expenseDb;
}

/** Rows from node:sqlite have a null prototype; spread them into plain objects
 *  so they can be passed to Client Components. */
export function all<T>(sql: string, ...params: SQLInputValue[]): T[] {
  return db()
    .prepare(sql)
    .all(...params)
    .map((r) => ({ ...(r as Row) }) as T);
}

export function get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
  const r = db().prepare(sql).get(...params);
  return r ? ({ ...(r as Row) } as T) : undefined;
}

export function run(sql: string, ...params: SQLInputValue[]) {
  return db().prepare(sql).run(...params);
}

let depth = 0;

/** Run `fn` atomically (synchronous; node:sqlite is synchronous). Nested calls use savepoints. */
export function transaction<T>(fn: () => T): T {
  const conn = db();
  const savepoint = `sp${depth}`;
  conn.exec(depth === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${savepoint}`);
  depth++;
  try {
    const result = fn();
    depth--;
    conn.exec(depth === 0 ? "COMMIT" : `RELEASE ${savepoint}`);
    return result;
  } catch (e) {
    depth--;
    conn.exec(depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
    throw e;
  }
}

export function newId(): string {
  return crypto.randomUUID();
}

import "server-only";
import { all, newId, run } from "./db";
import { addDays, daysBetween, today } from "./dates";
import { formatDate, formatMoney } from "./format";

type DueBill = {
  id: string;
  workspace_id: string;
  workspace_name: string;
  currency: string;
  name: string;
  amount_cents: number;
  next_due_on: string;
  remind_days_before: number;
  assignee_id: string | null;
};

/**
 * Create in-app reminder notifications for every bill that is inside its
 * reminder window, due today, or overdue. Idempotent: each (bill, due date,
 * stage, user) gets at most one notification, and overdue bills are re-nudged
 * every 3 days until they are paid.
 *
 * Runs opportunistically on page loads (throttled) and from the scheduled
 * endpoint /api/cron/reminders.
 */
export function generateReminders(onDate: string = today()): number {
  const bills = all<DueBill>(
    `SELECT b.id, b.workspace_id, w.name AS workspace_name, w.currency, b.name, b.amount_cents,
            b.next_due_on, b.remind_days_before, b.assignee_id
       FROM bills b JOIN workspaces w ON w.id = b.workspace_id
      WHERE b.active = 1 AND date(b.next_due_on, '-' || b.remind_days_before || ' days') <= date(?)`,
    onDate,
  );

  let created = 0;
  for (const bill of bills) {
    const daysLeft = daysBetween(onDate, bill.next_due_on);
    const amount = formatMoney(bill.amount_cents, bill.currency);
    let stage: string;
    let title: string;
    if (daysLeft < 0) {
      stage = `overdue-${Math.floor(-daysLeft / 3)}`;
      title = `Overdue: ${bill.name} (${amount}) was due ${formatDate(bill.next_due_on)}`;
    } else if (daysLeft === 0) {
      stage = "due-today";
      title = `Due today: ${bill.name} (${amount})`;
    } else {
      stage = "upcoming";
      title = `${bill.name} (${amount}) is due in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`;
    }

    // Everyone in the workspace sees upcoming payments; the assignee is told it's theirs.
    const members = all<{ user_id: string }>("SELECT user_id FROM memberships WHERE workspace_id = ?", bill.workspace_id);
    for (const { user_id } of members) {
      const isAssignee = bill.assignee_id === user_id;
      const body = `${bill.workspace_name} · due ${formatDate(bill.next_due_on)}${
        isAssignee ? " · You're responsible for this payment" : ""
      }`;
      const result = run(
        `INSERT OR IGNORE INTO notifications (id, user_id, workspace_id, kind, title, body, link, dedupe_key)
         VALUES (?, ?, ?, 'bill-reminder', ?, ?, ?, ?)`,
        newId(), user_id, bill.workspace_id, title, body, `/switch/${bill.workspace_id}?to=/bills`,
        `bill:${bill.id}:${bill.next_due_on}:${stage}:${user_id}`,
      );
      created += Number(result.changes);
    }
  }
  return created;
}

let lastRun = 0;

/** Cheap, throttled call for request paths so reminders appear even without a scheduler. */
export function maybeGenerateReminders() {
  const now = Date.now();
  if (now - lastRun < 60_000) return;
  lastRun = now;
  try {
    generateReminders();
  } catch (e) {
    console.error("Reminder generation failed", e);
  }
}

export function dueWindowEnd(days: number) {
  return addDays(today(), days);
}

import "server-only";
import { createAdminClient } from "./supabase/admin";
import { addDays, today } from "./dates";
import { formatDate } from "./format";
import { reminderFor } from "./reminder-text";

type DueBill = {
  id: string;
  workspace_id: string;
  name: string;
  amount_minor: number;
  next_due_on: string;
  remind_days_before: number;
  assignee_id: string | null;
  workspace: { name: string; currency: string };
};

/**
 * Create in-app reminders for every bill inside its reminder window, due
 * today, or overdue. Idempotent: each (bill, due date, stage, user) gets at
 * most one notification (unique dedupe_key).
 *
 * Runs with the service role because it works across all workspaces.
 */
export async function generateReminders(onDate: string = today()): Promise<number> {
  const admin = createAdminClient();
  const { data: bills, error } = await admin
    .from("bills")
    .select("id, workspace_id, name, amount_minor, next_due_on, remind_days_before, assignee_id, workspace:workspaces!inner(name, currency)")
    .eq("active", true)
    .lte("next_due_on", addDays(onDate, 60)); // max reminder window
  if (error) throw error;

  const rows = [];
  for (const bill of bills as unknown as DueBill[]) {
    const r = reminderFor(bill, bill.workspace.currency, onDate);
    if (!r) continue;
    const { data: members, error: mErr } = await admin.from("memberships").select("user_id").eq("workspace_id", bill.workspace_id);
    if (mErr) throw mErr;
    for (const { user_id } of members) {
      rows.push({
        user_id,
        workspace_id: bill.workspace_id,
        kind: "bill-reminder",
        title: r.title,
        body: `${bill.workspace.name} · due ${formatDate(bill.next_due_on)}${
          bill.assignee_id === user_id ? " · You're responsible for this payment" : ""
        }`,
        link: `/switch/${bill.workspace_id}?to=/bills`,
        dedupe_key: `bill:${bill.id}:${bill.next_due_on}:${r.stage}:${user_id}`,
      });
    }
  }
  if (rows.length === 0) return 0;
  const { data: inserted, error: insErr } = await admin
    .from("notifications")
    .upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true })
    .select("id");
  if (insErr) throw insErr;
  return inserted?.length ?? 0;
}

let lastRun = 0;

/** Throttled call for request paths so reminders appear even without the scheduler. */
export async function maybeGenerateReminders() {
  const now = Date.now();
  if (now - lastRun < 60_000) return;
  lastRun = now;
  try {
    await generateReminders();
  } catch (e) {
    console.error("Reminder generation failed", e);
  }
}

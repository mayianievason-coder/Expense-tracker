import { daysBetween } from "./dates";
import { formatDate } from "./format";
import { formatMoney } from "./money";

export type ReminderBill = { name: string; amount_minor: number; next_due_on: string; remind_days_before: number };

/**
 * What a reminder says for a bill on a given day, or null when it isn't time
 * yet. The stage is part of the dedupe key: overdue bills get a fresh stage
 * every 3 days, so people are nudged again until it's paid.
 */
export function reminderFor(bill: ReminderBill, currency: string, onDate: string) {
  const daysLeft = daysBetween(onDate, bill.next_due_on);
  if (daysLeft > bill.remind_days_before) return null;
  const amount = formatMoney(bill.amount_minor, currency);
  if (daysLeft < 0) {
    return {
      stage: `overdue-${Math.floor(-daysLeft / 3)}`,
      title: `Overdue: ${bill.name} (${amount}) was due ${formatDate(bill.next_due_on)}`,
    };
  }
  if (daysLeft === 0) return { stage: "due-today", title: `Due today: ${bill.name} (${amount})` };
  return { stage: "upcoming", title: `${bill.name} (${amount}) is due in ${daysLeft} day${daysLeft === 1 ? "" : "s"}` };
}

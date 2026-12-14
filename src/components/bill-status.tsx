import { daysBetween } from "@/lib/dates";
import { Badge } from "./ui";

/** `today` is the workspace's current date (see todayIn). */
export function dueState(dueOn: string, today: string) {
  const days = daysBetween(today, dueOn);
  if (days < 0) return { days, tone: "bad" as const, label: `Overdue ${-days} day${days === -1 ? "" : "s"}` };
  if (days === 0) return { days, tone: "warn" as const, label: "Due today" };
  if (days === 1) return { days, tone: "warn" as const, label: "Due tomorrow" };
  if (days <= 7) return { days, tone: "warn" as const, label: `Due in ${days} days` };
  return { days, tone: "neutral" as const, label: `Due in ${days} days` };
}

export function DueBadge({ dueOn, today }: { dueOn: string; today: string }) {
  const s = dueState(dueOn, today);
  const icon = s.tone === "bad" ? "⚠ " : s.tone === "warn" ? "● " : "";
  return <Badge tone={s.tone}>{icon}{s.label}</Badge>;
}

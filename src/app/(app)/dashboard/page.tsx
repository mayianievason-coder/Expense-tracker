import Link from "next/link";
import { requireContext } from "@/lib/workspace";
import { addDays, addMonths, monthEnd, monthLabel, monthStart } from "@/lib/dates";
import { formatDate, timeAgo } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import {
  getCategories, getMembers, listAudit, monthlyTotals, namesForAudit, spendByCategory, spendByMember, sumExpenses, upcomingBills,
} from "@/lib/queries";
import { describeAudit } from "@/lib/audit";
import { Card, EmptyState, Money, PageHeader, Stat } from "@/components/ui";
import { MonthlyBars } from "@/components/charts";
import { Breakdown } from "@/components/breakdown";
import { DueBadge } from "@/components/bill-status";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const { workspace, today } = await requireContext();
  const { month } = await searchParams;
  const anchor = typeof month === "string" && /^\d{4}-\d{2}$/.test(month) ? `${month}-01` : monthStart(today);
  const from = monthStart(anchor);
  const to = monthEnd(anchor);
  const isCurrentMonth = from === monthStart(today);
  const cur = workspace.currency;

  // Independent reads run in parallel.
  const [spent, prev, categories, byCategory, members, byMember, trend, upcoming, audit] = await Promise.all([
    sumExpenses(workspace.id, { from, to }),
    sumExpenses(workspace.id, { from: addMonths(from, -1), to: monthEnd(addMonths(from, -1)) }),
    getCategories(workspace.id),
    spendByCategory(workspace.id, from, to),
    getMembers(workspace.id),
    spendByMember(workspace.id, from, to),
    monthlyTotals(workspace.id, anchor, 6),
    upcomingBills(workspace.id, addDays(today, 30)),
    listAudit(workspace.id, { limit: 8 }),
  ]);
  const totalBudget = categories.reduce((s, c) => s + (c.monthly_budget_minor ?? 0), 0);
  const budgetedSpend = byCategory.filter((c) => c.budget).reduce((s, c) => s + Number(c.total), 0);
  const overdue = upcoming.filter((b) => b.next_due_on < today);
  const dueSoon = upcoming.filter((b) => b.next_due_on >= today && b.next_due_on <= addDays(today, 14));
  const names = await namesForAudit(workspace.id, audit);
  const activity = audit.map((a) => ({ ...a, ...describeAudit(a, workspace.currency, names) }));

  const change = prev.total > 0 ? Math.round(((spent.total - prev.total) / prev.total) * 100) : null;
  const budgetPct = totalBudget > 0 ? Math.round((budgetedSpend / totalBudget) * 100) : null;

  const monthNav = (
    <div className="flex items-center gap-1">
      <Link href={`/dashboard?month=${addMonths(from, -1).slice(0, 7)}`} className="btn btn-secondary btn-sm" aria-label="Previous month">←</Link>
      <span className="min-w-36 text-center text-sm font-medium">{monthLabel(from)}</span>
      {!isCurrentMonth ? (
        <Link href={`/dashboard?month=${addMonths(from, 1).slice(0, 7)}`} className="btn btn-secondary btn-sm" aria-label="Next month">→</Link>
      ) : (
        <span className="btn btn-secondary btn-sm pointer-events-none opacity-40" aria-hidden>→</span>
      )}
    </div>
  );

  return (
    <>
      <PageHeader title={workspace.name} description="Where the money is going, at a glance." actions={monthNav} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label={isCurrentMonth ? "Spent this month" : `Spent in ${monthLabel(from, true)}`}
          value={formatMoney(spent.total, cur)}
          sub={change === null ? `${spent.count} transactions` : `${change > 0 ? "▲" : change < 0 ? "▼" : "■"} ${Math.abs(change)}% vs last month`}
          tone={change !== null && change > 10 ? "warn" : undefined}
        />
        <Stat
          label="Budget used"
          value={budgetPct === null ? "—" : `${budgetPct}%`}
          sub={totalBudget > 0 ? `${formatMoney(budgetedSpend, cur)} of ${formatMoney(totalBudget, cur)}` : <Link href="/categories" className="text-accent hover:underline">Set budgets</Link>}
          tone={budgetPct !== null && budgetPct > 100 ? "bad" : budgetPct !== null && budgetPct > 85 ? "warn" : undefined}
        />
        <Stat
          label="Due in 14 days"
          value={formatMoney(dueSoon.reduce((s, b) => s + b.amount_minor, 0), cur)}
          sub={`${dueSoon.length} payment${dueSoon.length === 1 ? "" : "s"}`}
        />
        <Stat
          label="Overdue"
          value={overdue.length}
          sub={overdue.length ? `⚠ ${formatMoney(overdue.reduce((s, b) => s + b.amount_minor, 0), cur)} unpaid` : "✓ Nothing overdue"}
          tone={overdue.length ? "bad" : "good"}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card title={`Spending by category · ${monthLabel(from, true)}`} className="lg:col-span-3"
          actions={<Link href={`/transactions?from=${from}&to=${to}`} className="text-xs text-accent hover:underline">See transactions</Link>}>
          <Breakdown
            currency={cur}
            emptyText="No spending recorded for this month yet."
            rows={byCategory.map((c) => ({ key: c.id ?? "none", label: c.name ?? "Uncategorized", color: c.color, total: Number(c.total), budget: c.budget }))}
          />
        </Card>
        <Card title="Last 6 months" className="lg:col-span-2">
          <MonthlyBars currency={cur} data={trend.map((t) => ({ label: monthLabel(t.month, true), total: t.total }))} />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Upcoming payments" actions={<Link href="/bills" className="text-xs text-accent hover:underline">All bills</Link>} padded={false}>
          {upcoming.length === 0 ? (
            <EmptyState title="No payments due in the next 30 days" action={<Link href="/bills" className="btn btn-secondary btn-sm">Schedule a payment</Link>}>
              Add recurring bills so everyone gets reminded before they&apos;re due.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {upcoming.slice(0, 6).map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{b.name}</div>
                    <div className="text-xs text-ink-3">
                      {formatDate(b.next_due_on)}{b.assignee ? ` · ${b.assignee.name}` : ""}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Money cents={b.amount_minor} currency={cur} className="text-sm font-medium" />
                    <DueBadge dueOn={b.next_due_on} today={today} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {members.length > 1 ? (
          <Card title={`Who spent what · ${monthLabel(from, true)}`}>
            <Breakdown
              currency={cur}
              emptyText="No spending recorded for this month yet."
              rows={byMember.map((m) => ({ key: m.id, label: m.name, total: Number(m.total), sub: `${m.count} expense${Number(m.count) === 1 ? "" : "s"}` }))}
            />
          </Card>
        ) : (
          <Card title="Share this workspace">
            <p className="text-sm text-ink-2">
              Invite family members, colleagues or committee members. Everyone sees the same transactions, bills and
              history — so spending stays transparent.
            </p>
            <Link href="/members" className="btn btn-secondary btn-sm mt-4">Invite people</Link>
          </Card>
        )}
      </div>

      <Card title="Recent activity" className="mt-6" padded={false} actions={<Link href="/activity" className="text-xs text-accent hover:underline">Full log</Link>}>
        <ul className="divide-y divide-line">
          {activity.map((a) => (
            <li key={a.seq} className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-sm">
              <span className="min-w-0"><span className="font-medium">{a.actor?.name ?? "System"}</span> <span className="text-ink-2">{a.summary}</span></span>
              <span className="shrink-0 text-xs text-ink-3">{timeAgo(a.created_at)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

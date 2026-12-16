import Link from "next/link";
import { can, requireContext } from "@/lib/workspace";
import { addDays, RECURRENCE_LABELS } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { amountToInput } from "@/lib/money";
import { getCategories, getMembers, listBills, type Bill } from "@/lib/queries";
import { setBillActive } from "@/app/actions/bills";
import { BillForm, Disclosure, PayBillForm } from "@/components/forms";
import { Card, CategoryDot, EmptyState, Money, PageHeader } from "@/components/ui";
import { DueBadge } from "@/components/bill-status";

export const metadata = { title: "Bills & reminders" };

export default async function BillsPage() {
  const { workspace, today } = await requireContext();
  const [active, stopped, categories, members] = await Promise.all([
    listBills(workspace.id, true),
    listBills(workspace.id, false),
    getCategories(workspace.id),
    getMembers(workspace.id),
  ]);
  const canManage = can(workspace.role, "bill:manage");
  const canPay = can(workspace.role, "bill:pay");
  const t = today;
  const groups: { title: string; bills: Bill[] }[] = [
    { title: "Overdue", bills: active.filter((b) => b.next_due_on < t) },
    { title: "Due in the next 30 days", bills: active.filter((b) => b.next_due_on >= t && b.next_due_on <= addDays(t, 30)) },
    { title: "Later", bills: active.filter((b) => b.next_due_on > addDays(t, 30)) },
  ].filter((g) => g.bills.length > 0);

  return (
    <>
      <PageHeader
        title="Bills & reminders"
        description="Scheduled and recurring payments. Every member is reminded before each due date, and again every few days if a payment is overdue."
      />

      {canManage && (
        <Disclosure
          className="mb-6 rounded-xl border border-line bg-surface"
          defaultOpen={active.length === 0}
          summary={<span className="text-accent">+ Schedule a payment</span>}
        >
          <div className="border-t border-line p-4">
            <BillForm categories={categories} members={members} currency={workspace.currency} />
          </div>
        </Disclosure>
      )}

      {active.length === 0 ? (
        <Card><EmptyState title="No scheduled payments">{canManage ? "Add rent, utilities, school fees, loan repayments or subscriptions above." : "Admins and owners can schedule payments."}</EmptyState></Card>
      ) : (
        // One keyed list (not one card per group) so a bill that moves between groups
        // after being paid keeps its row state, including the "paid" confirmation.
        <Card padded={false}>
              <ul className="divide-y divide-line">
                {groups.flatMap((g) => [
                  <li key={`group-${g.title}`} className="bg-surface-2 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink-2 first:rounded-t-xl">
                    {g.title} · {g.bills.length}
                  </li>,
                  ...g.bills.map((b) => (
                  <li key={b.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/bills/${b.id}`} className="font-medium hover:underline">{b.name}</Link>
                        <DueBadge dueOn={b.next_due_on} today={today} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
                        <span>Due {formatDate(b.next_due_on)}</span>
                        <span>{RECURRENCE_LABELS[b.recurrence]}</span>
                        <span className="inline-flex items-center gap-1.5"><CategoryDot color={b.category?.color ?? null} />{b.category?.name ?? "Uncategorized"}</span>
                        <span>{b.assignee ? `Responsible: ${b.assignee.name}` : "Anyone can pay"}</span>
                        <span>Reminds {b.remind_days_before === 0 ? "on the day" : `${b.remind_days_before}d before`}</span>
                      </div>
                      {canPay && <div className="mt-3"><PayBillForm id={b.id} amount={amountToInput(b.amount_minor, workspace.currency)} currency={workspace.currency} /></div>}
                    </div>
                    <Money cents={b.amount_minor} currency={workspace.currency} className="text-base font-semibold sm:text-right" />
                  </li>
                  )),
                ])}
              </ul>
        </Card>
      )}

      {stopped.length > 0 && (
        <Card title="Stopped or completed" className="mt-6" padded={false}>
          <ul className="divide-y divide-line">
            {stopped.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <div>
                  <Link href={`/bills/${b.id}`} className="font-medium hover:underline">{b.name}</Link>
                  <div className="text-xs text-ink-3">{RECURRENCE_LABELS[b.recurrence]} · last due {formatDate(b.next_due_on)}</div>
                </div>
                {canManage && (
                  <form action={setBillActive}>
                    <input type="hidden" name="id" value={b.id} />
                    <input type="hidden" name="active" value="1" />
                    <button className="btn btn-secondary btn-sm">Resume</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

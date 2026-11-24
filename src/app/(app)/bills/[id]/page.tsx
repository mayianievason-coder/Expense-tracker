import Link from "next/link";
import { notFound } from "next/navigation";
import { can, requireContext } from "@/lib/workspace";
import { get } from "@/lib/db";
import { RECURRENCE_LABELS } from "@/lib/dates";
import { centsToInput, formatDate } from "@/lib/format";
import { billPayments, getCategories, getMembers, listBills, type Bill } from "@/lib/queries";
import { setBillActive } from "@/app/actions/bills";
import { BillForm, PayBillForm } from "@/components/forms";
import { Badge, Card, EmptyState, Money } from "@/components/ui";
import { DueBadge } from "@/components/bill-status";

export const metadata = { title: "Scheduled payment" };

export default async function BillPage({ params }: PageProps<"/bills/[id]">) {
  const { id } = await params;
  const { workspace } = await requireContext();
  if (!get("SELECT 1 FROM bills WHERE id = ? AND workspace_id = ?", id, workspace.id)) notFound();
  const bill = [...listBills(workspace.id, true), ...listBills(workspace.id, false)].find((b) => b.id === id) as Bill;
  const payments = billPayments(workspace.id, id);
  const canManage = can(workspace.role, "bill:manage");

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/bills" className="text-sm text-accent hover:underline">← Bills & reminders</Link>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{bill.name}</h1>
            {bill.active ? <DueBadge dueOn={bill.next_due_on} /> : <Badge>Stopped</Badge>}
          </div>
          <p className="text-sm text-ink-2">
            {RECURRENCE_LABELS[bill.recurrence]} · next due {formatDate(bill.next_due_on)} · added by {bill.created_by_name}
          </p>
        </div>
        <Money cents={bill.amount_cents} currency={workspace.currency} className="text-3xl font-semibold" />
      </div>

      {bill.active === 1 && can(workspace.role, "bill:pay") && (
        <div className="mt-4"><PayBillForm id={bill.id} amount={centsToInput(bill.amount_cents)} currency={workspace.currency} /></div>
      )}

      <Card title="Payment history" className="mt-6" padded={false}>
        {payments.length === 0 ? (
          <EmptyState title="No payments recorded yet" />
        ) : (
          <ul className="divide-y divide-line">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <Link href={`/transactions/${p.id}`} className="hover:underline">
                  {formatDate(p.occurred_on)} · {p.created_by_name} {p.status === "voided" && <Badge tone="bad">Voided</Badge>}
                </Link>
                <Money cents={p.amount_cents} currency={workspace.currency} className={p.status === "voided" ? "text-ink-3 line-through" : "font-medium"} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {canManage && (
        <>
          <Card title="Edit payment" className="mt-6">
            <BillForm
              categories={getCategories(workspace.id)}
              members={getMembers(workspace.id)}
              currency={workspace.currency}
              defaults={{
                id: bill.id, name: bill.name, amount: centsToInput(bill.amount_cents), category_id: bill.category_id, payee: bill.payee,
                next_due_on: bill.next_due_on, recurrence: bill.recurrence, remind_days_before: bill.remind_days_before,
                assignee_id: bill.assignee_id, notes: bill.notes,
              }}
            />
          </Card>
          <form action={setBillActive} className="mt-4">
            <input type="hidden" name="id" value={bill.id} />
            <input type="hidden" name="active" value={bill.active ? "0" : "1"} />
            <button className={bill.active ? "btn btn-danger" : "btn btn-secondary"}>
              {bill.active ? "Stop this payment & its reminders" : "Resume this payment"}
            </button>
          </form>
        </>
      )}
      {!canManage && bill.notes && <Card title="Notes" className="mt-6"><p className="whitespace-pre-wrap text-sm">{bill.notes}</p></Card>}
    </div>
  );
}

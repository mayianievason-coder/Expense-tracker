import Link from "next/link";
import { notFound } from "next/navigation";
import { canEditTransaction, requireContext } from "@/lib/workspace";
import { centsToInput, formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { get } from "@/lib/db";
import { getCategories, getRevisions, getTransactionDetail, type Revision } from "@/lib/queries";
import { StatusForm, TransactionForm } from "@/components/forms";
import { Badge, Card, CategoryDot, Money, Notice } from "@/components/ui";

export const metadata = { title: "Transaction" };

const CHANGE_LABEL: Record<Revision["change_type"], { label: string; tone: "accent" | "neutral" | "bad" | "good" }> = {
  created: { label: "Created", tone: "accent" },
  edited: { label: "Edited", tone: "neutral" },
  voided: { label: "Voided", tone: "bad" },
  restored: { label: "Restored", tone: "good" },
};

function diff(rev: Revision, prev: Revision | undefined, currency: string): string[] {
  if (!prev) return [];
  const out: string[] = [];
  if (rev.amount_cents !== prev.amount_cents) out.push(`Amount: ${formatMoney(prev.amount_cents, currency)} → ${formatMoney(rev.amount_cents, currency)}`);
  if (rev.payee !== prev.payee) out.push(`Paid to: ${prev.payee} → ${rev.payee}`);
  if (rev.occurred_on !== prev.occurred_on) out.push(`Date: ${formatDate(prev.occurred_on)} → ${formatDate(rev.occurred_on)}`);
  if (rev.category_name !== prev.category_name) out.push(`Category: ${prev.category_name ?? "Uncategorized"} → ${rev.category_name ?? "Uncategorized"}`);
  if (rev.method !== prev.method) out.push(`Method: ${prev.method} → ${rev.method}`);
  if ((rev.notes ?? "") !== (prev.notes ?? "")) out.push(`Notes: “${prev.notes ?? ""}” → “${rev.notes ?? ""}”`);
  return out;
}

export default async function TransactionPage({ params }: PageProps<"/transactions/[id]">) {
  const { id } = await params;
  const { user, workspace } = await requireContext();
  const tx = getTransactionDetail(workspace.id, id);
  if (!tx) notFound();
  const revisions = getRevisions(tx.id);
  const editable = canEditTransaction(workspace, user.id, tx.created_by);
  const bill = tx.bill_id ? get<{ id: string; name: string }>("SELECT id, name FROM bills WHERE id = ?", tx.bill_id) : undefined;
  const cur = workspace.currency;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/transactions" className="text-sm text-accent hover:underline">← All transactions</Link>

      <div className="mt-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className={`text-2xl font-semibold tracking-tight ${tx.status === "voided" ? "text-ink-3 line-through" : ""}`}>{tx.payee}</h1>
            {tx.status === "voided" && <Badge tone="bad">Voided</Badge>}
          </div>
          <p className="text-sm text-ink-2">{formatDate(tx.occurred_on)} · {tx.method}</p>
        </div>
        <Money cents={tx.amount_cents} currency={cur} className={`text-3xl font-semibold ${tx.status === "voided" ? "text-ink-3 line-through" : ""}`} />
      </div>

      {tx.status === "voided" && (
        <div className="mt-4">
          <Notice tone="warn">This transaction was voided and doesn&apos;t count toward totals. It stays in the record permanently.</Notice>
        </div>
      )}

      <Card className="mt-5">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-ink-3">Category</dt><dd className="mt-0.5 flex items-center gap-2"><CategoryDot color={tx.category_color} />{tx.category_name ?? "Uncategorized"}</dd></div>
          <div><dt className="text-ink-3">Recorded by</dt><dd className="mt-0.5">{tx.created_by_name} · {formatDateTime(tx.created_at)}</dd></div>
          {bill && <div><dt className="text-ink-3">Scheduled payment</dt><dd className="mt-0.5"><Link href={`/bills/${bill.id}`} className="text-accent hover:underline">{bill.name}</Link></dd></div>}
          <div className="sm:col-span-2"><dt className="text-ink-3">Notes</dt><dd className="mt-0.5 whitespace-pre-wrap">{tx.notes || "—"}</dd></div>
          <div><dt className="text-ink-3">Reference</dt><dd className="mt-0.5 font-mono text-xs">{tx.id}</dd></div>
        </dl>
      </Card>

      {editable && tx.status === "active" && (
        <details className="group mt-5 rounded-xl border border-line bg-surface">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold">
            <span className="text-ink-3 group-open:hidden">▸ </span><span className="hidden text-ink-3 group-open:inline">▾ </span>Correct this record
          </summary>
          <div className="border-t border-line p-4">
            <TransactionForm
              categories={getCategories(workspace.id, true)}
              currency={cur}
              defaults={{
                id: tx.id, amount: centsToInput(tx.amount_cents), occurred_on: tx.occurred_on, payee: tx.payee,
                method: tx.method, category_id: tx.category_id, notes: tx.notes,
              }}
            />
          </div>
        </details>
      )}

      {editable && (
        <details className="group mt-3 rounded-xl border border-line bg-surface">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold">
            <span className="text-ink-3 group-open:hidden">▸ </span><span className="hidden text-ink-3 group-open:inline">▾ </span>
            {tx.status === "active" ? "Void this transaction" : "Restore this transaction"}
          </summary>
          <div className="border-t border-line p-4"><StatusForm id={tx.id} status={tx.status} /></div>
        </details>
      )}

      {!editable && workspace.role !== "viewer" && (
        <p className="mt-4 text-sm text-ink-3">Only {tx.created_by_name}, admins and owners can correct this record.</p>
      )}

      <Card title={`History · ${revisions.length} version${revisions.length === 1 ? "" : "s"}`} className="mt-6" padded={false}>
        <ol className="divide-y divide-line">
          {revisions.map((r, i) => {
            const changes = diff(r, revisions[i + 1], cur);
            const meta = CHANGE_LABEL[r.change_type];
            return (
              <li key={r.id} className="px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  <span className="font-medium">{r.changed_by_name}</span>
                  <span className="text-ink-3">{formatDateTime(r.changed_at)}</span>
                  <span className="ml-auto text-xs text-ink-3">v{r.revision}</span>
                </div>
                {r.change_note && <p className="mt-1.5 text-ink-2">“{r.change_note}”</p>}
                {changes.length > 0 && (
                  <ul className="mt-1.5 list-inside list-disc text-xs text-ink-2">{changes.map((c) => <li key={c}>{c}</li>)}</ul>
                )}
                {r.change_type === "created" && (
                  <p className="mt-1.5 text-xs text-ink-3">
                    {formatMoney(r.amount_cents, cur)} to {r.payee} on {formatDate(r.occurred_on)} · {r.category_name ?? "Uncategorized"} · {r.method}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </Card>
    </div>
  );
}

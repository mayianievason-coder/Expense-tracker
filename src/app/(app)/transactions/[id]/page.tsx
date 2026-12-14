import Link from "next/link";
import { notFound } from "next/navigation";
import { canEditExpense, requireContext } from "@/lib/workspace";
import { centsToInput, formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { getBill, getCategories, getExpense, getVersions, type Version } from "@/lib/queries";
import { StatusForm, TransactionForm } from "@/components/forms";
import { Badge, Card, CategoryDot, Money, Notice } from "@/components/ui";

export const metadata = { title: "Expense" };

const CHANGE_LABEL: Record<Version["change_type"], { label: string; tone: "accent" | "neutral" | "bad" | "good" }> = {
  created: { label: "Created", tone: "accent" },
  edited: { label: "Edited", tone: "neutral" },
  voided: { label: "Voided", tone: "bad" },
  restored: { label: "Restored", tone: "good" },
};

function diff(v: Version, prev: Version | undefined, currency: string, categoryName: (id: string | null) => string): string[] {
  if (!prev) return [];
  const out: string[] = [];
  if (v.amount_minor !== prev.amount_minor) out.push(`Amount: ${formatMoney(prev.amount_minor, currency)} → ${formatMoney(v.amount_minor, currency)}`);
  if (v.payee !== prev.payee) out.push(`Paid to: ${prev.payee} → ${v.payee}`);
  if (v.occurred_on !== prev.occurred_on) out.push(`Date: ${formatDate(prev.occurred_on)} → ${formatDate(v.occurred_on)}`);
  if (v.category_id !== prev.category_id) out.push(`Category: ${categoryName(prev.category_id)} → ${categoryName(v.category_id)}`);
  if (v.method !== prev.method) out.push(`Method: ${prev.method} → ${v.method}`);
  if ((v.notes ?? "") !== (prev.notes ?? "")) out.push(`Notes: “${prev.notes ?? ""}” → “${v.notes ?? ""}”`);
  return out;
}

export default async function ExpensePage({ params }: PageProps<"/transactions/[id]">) {
  const { id } = await params;
  const { user, workspace } = await requireContext();
  const tx = await getExpense(workspace.id, id);
  if (!tx) notFound();
  const [versions, categories, bill] = await Promise.all([
    getVersions(tx.id),
    getCategories(workspace.id, true),
    tx.bill_id ? getBill(workspace.id, tx.bill_id) : Promise.resolve(null),
  ]);
  const categoryName = (cid: string | null) => categories.find((c) => c.id === cid)?.name ?? "Uncategorized";
  const editable = canEditExpense(workspace, user.id, tx.created_by);
  const cur = tx.currency;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/transactions" className="text-sm text-accent hover:underline">← All expenses</Link>

      <div className="mt-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className={`text-2xl font-semibold tracking-tight ${tx.status === "voided" ? "text-ink-3 line-through" : ""}`}>{tx.payee}</h1>
            {tx.status === "voided" && <Badge tone="bad">Voided</Badge>}
          </div>
          <p className="text-sm text-ink-2">{formatDate(tx.occurred_on)} · {tx.method}</p>
        </div>
        <Money cents={tx.amount_minor} currency={cur} className={`text-3xl font-semibold ${tx.status === "voided" ? "text-ink-3 line-through" : ""}`} />
      </div>

      {tx.status === "voided" && (
        <div className="mt-4">
          <Notice tone="warn">This expense was voided and doesn&apos;t count toward totals. It stays in the record permanently.</Notice>
        </div>
      )}

      <Card className="mt-5">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-ink-3">Category</dt><dd className="mt-0.5 flex items-center gap-2"><CategoryDot color={tx.category?.color ?? null} />{tx.category?.name ?? "Uncategorized"}</dd></div>
          <div><dt className="text-ink-3">Recorded by</dt><dd className="mt-0.5">{tx.creator.name} · {formatDateTime(tx.created_at)}</dd></div>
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
              categories={categories}
              currency={cur}
              defaults={{
                id: tx.id, amount: centsToInput(tx.amount_minor), occurred_on: tx.occurred_on, payee: tx.payee,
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
            {tx.status === "active" ? "Void this expense" : "Restore this expense"}
          </summary>
          <div className="border-t border-line p-4"><StatusForm id={tx.id} status={tx.status} /></div>
        </details>
      )}

      {!editable && workspace.role === "member" && (
        <p className="mt-4 text-sm text-ink-3">Only {tx.creator.name}, admins and owners can correct this record.</p>
      )}

      <Card title={`History · ${versions.length} version${versions.length === 1 ? "" : "s"}`} className="mt-6" padded={false}>
        <ol className="divide-y divide-line">
          {versions.map((v, i) => {
            const changes = diff(v, versions[i + 1], cur, categoryName);
            const meta = CHANGE_LABEL[v.change_type];
            return (
              <li key={v.id} className="px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  <span className="font-medium">{v.changer?.name ?? "System"}</span>
                  <span className="text-ink-3">{formatDateTime(v.changed_at)}</span>
                  <span className="ml-auto text-xs text-ink-3">v{v.version}</span>
                </div>
                {v.change_note && <p className="mt-1.5 text-ink-2">“{v.change_note}”</p>}
                {changes.length > 0 && (
                  <ul className="mt-1.5 list-inside list-disc text-xs text-ink-2">{changes.map((c) => <li key={c}>{c}</li>)}</ul>
                )}
                {v.change_type === "created" && (
                  <p className="mt-1.5 text-xs text-ink-3">
                    {formatMoney(v.amount_minor, cur)} to {v.payee} on {formatDate(v.occurred_on)} · {categoryName(v.category_id)} · {v.method}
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

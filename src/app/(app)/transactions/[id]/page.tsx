import Link from "next/link";
import { notFound } from "next/navigation";
import { canEditExpense, requireContext } from "@/lib/workspace";
import { formatDate, formatDateTime } from "@/lib/format";
import { amountToInput, formatMoney } from "@/lib/money";
import { tagsToInput } from "@/lib/tags";
import { getBill, getCategories, getExpense, getPaymentMethods, getVersions, type Version } from "@/lib/queries";
import { StatusForm, TransactionForm } from "@/components/forms";
import { Badge, Card, CategoryDot, Money, Notice } from "@/components/ui";

export const metadata = { title: "Expense" };

// "voided" is the stored value for an archived expense.
const CHANGE_LABEL: Record<Version["change_type"], { label: string; tone: "accent" | "neutral" | "bad" | "good" }> = {
  created: { label: "Created", tone: "accent" },
  edited: { label: "Edited", tone: "neutral" },
  voided: { label: "Archived", tone: "bad" },
  restored: { label: "Restored", tone: "good" },
};

const money = (v: Version) => formatMoney(v.amount_minor, v.currency);

function diff(v: Version, prev: Version | undefined, categoryName: (id: string | null) => string): string[] {
  if (!prev) return [];
  const out: string[] = [];
  if (v.amount_minor !== prev.amount_minor || v.currency !== prev.currency) out.push(`Amount: ${money(prev)} → ${money(v)}`);
  if (v.fx_rate != null && prev.fx_rate != null && v.fx_rate !== prev.fx_rate) out.push(`Exchange rate: ${prev.fx_rate} → ${v.fx_rate}`);
  if (v.payee !== prev.payee) out.push(`Paid to: ${prev.payee} → ${v.payee}`);
  if (v.occurred_on !== prev.occurred_on) out.push(`Date: ${formatDate(prev.occurred_on)} → ${formatDate(v.occurred_on)}`);
  if (v.category_id !== prev.category_id) out.push(`Category: ${categoryName(prev.category_id)} → ${categoryName(v.category_id)}`);
  if (v.method !== prev.method) out.push(`Method: ${prev.method} → ${v.method}`);
  const tags = (t: string[] | null) => (t?.length ? tagsToInput(t) : "none");
  if (v.tags && prev.tags && tags(v.tags) !== tags(prev.tags)) out.push(`Tags: ${tags(prev.tags)} → ${tags(v.tags)}`);
  if ((v.notes ?? "") !== (prev.notes ?? "")) out.push(`Notes: “${prev.notes ?? ""}” → “${v.notes ?? ""}”`);
  return out;
}

export default async function ExpensePage({ params }: PageProps<"/transactions/[id]">) {
  const { id } = await params;
  const { user, workspace, today } = await requireContext();
  const tx = await getExpense(workspace.id, id);
  if (!tx) notFound();
  const [versions, categories, methods, bill] = await Promise.all([
    getVersions(tx.id),
    getCategories(workspace.id, true),
    getPaymentMethods(workspace.id),
    tx.bill_id ? getBill(workspace.id, tx.bill_id) : Promise.resolve(null),
  ]);
  const categoryName = (cid: string | null) => categories.find((c) => c.id === cid)?.name ?? "Uncategorized";
  const editable = canEditExpense(workspace, user.id, tx.created_by);
  const archived = tx.status === "voided";
  const foreign = tx.currency !== workspace.currency;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/transactions" className="text-sm text-accent hover:underline">← All expenses</Link>

      <div className="mt-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className={`text-2xl font-semibold tracking-tight ${archived ? "text-ink-3 line-through" : ""}`}>{tx.payee}</h1>
            {archived && <Badge tone="bad">Archived</Badge>}
          </div>
          <p className="text-sm text-ink-2">{formatDate(tx.occurred_on)} · {tx.method}</p>
        </div>
        <div className="text-left sm:text-right">
          <Money cents={tx.amount_minor} currency={tx.currency} className={`text-3xl font-semibold ${archived ? "text-ink-3 line-through" : ""}`} />
          {foreign && (
            <p className="tabular text-sm text-ink-2">
              = {formatMoney(tx.base_amount_minor, workspace.currency)} at {tx.fx_rate} {workspace.currency}/{tx.currency}
            </p>
          )}
        </div>
      </div>

      {archived && (
        <div className="mt-4">
          <Notice tone="warn">This expense is archived and doesn&apos;t count toward totals. It stays in the record permanently and can be restored below.</Notice>
        </div>
      )}

      <Card className="mt-5">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-ink-3">Category</dt><dd className="mt-0.5 flex items-center gap-2"><CategoryDot color={tx.category?.color ?? null} />{tx.category?.name ?? "Uncategorized"}</dd></div>
          <div><dt className="text-ink-3">Recorded by</dt><dd className="mt-0.5">{tx.creator.name} · {formatDateTime(tx.created_at)}</dd></div>
          <div>
            <dt className="text-ink-3">Tags</dt>
            <dd className="mt-0.5 flex flex-wrap gap-1">
              {tx.tags.length ? tx.tags.map((t) => (
                <Link key={t} href={`/transactions?tag=${t}`} className="hover:underline"><Badge tone="accent">#{t}</Badge></Link>
              )) : "—"}
            </dd>
          </div>
          {bill && <div><dt className="text-ink-3">Scheduled payment</dt><dd className="mt-0.5"><Link href={`/bills/${bill.id}`} className="text-accent hover:underline">{bill.name}</Link></dd></div>}
          <div className="sm:col-span-2"><dt className="text-ink-3">Notes</dt><dd className="mt-0.5 whitespace-pre-wrap">{tx.notes || "—"}</dd></div>
          <div><dt className="text-ink-3">Reference</dt><dd className="mt-0.5 font-mono text-xs">{tx.id}</dd></div>
        </dl>
      </Card>

      {editable && !archived && (
        <details className="group mt-5 rounded-xl border border-line bg-surface">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold">
            <span className="text-ink-3 group-open:hidden">▸ </span><span className="hidden text-ink-3 group-open:inline">▾ </span>Correct this record
          </summary>
          <div className="border-t border-line p-4">
            <TransactionForm
              categories={categories}
              currency={workspace.currency}
              today={today}
              customMethods={methods.map((m) => m.name)}
              defaults={{
                id: tx.id,
                amount: amountToInput(tx.amount_minor, tx.currency),
                currency: tx.currency,
                fx_rate: foreign ? String(tx.fx_rate) : "",
                occurred_on: tx.occurred_on,
                payee: tx.payee,
                method: tx.method,
                category_id: tx.category_id,
                notes: tx.notes,
                tags: tagsToInput(tx.tags),
              }}
            />
          </div>
        </details>
      )}

      {editable && (
        <details className="group mt-3 rounded-xl border border-line bg-surface">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold">
            <span className="text-ink-3 group-open:hidden">▸ </span><span className="hidden text-ink-3 group-open:inline">▾ </span>
            {archived ? "Restore this expense" : "Archive this expense"}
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
            const changes = diff(v, versions[i + 1], categoryName);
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
                    {money(v)} to {v.payee} on {formatDate(v.occurred_on)} · {categoryName(v.category_id)} · {v.method}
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

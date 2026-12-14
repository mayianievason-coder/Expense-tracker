import Link from "next/link";
import { can, requireContext } from "@/lib/workspace";
import { formatDate } from "@/lib/format";
import { getCategories, getMembers, listExpenses, sumExpenses } from "@/lib/queries";
import { Badge, Card, CategoryDot, EmptyState, Money, PageHeader } from "@/components/ui";
import { filtersToQuery, parseExpenseFilters } from "./filters";

export const metadata = { title: "Expenses" };

export default async function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  const { workspace } = await requireContext();
  const filters = parseExpenseFilters(await searchParams);
  const [rows, totals, categories, members] = await Promise.all([
    listExpenses(workspace.id, filters),
    sumExpenses(workspace.id, filters),
    getCategories(workspace.id, true),
    getMembers(workspace.id),
  ]);
  const query = filtersToQuery(filters);
  const hasFilters = query.length > 0;

  return (
    <>
      <PageHeader
        title="Expenses"
        description="Every expense recorded in this workspace. Nothing is ever deleted — corrections and voids are kept in each record's history."
        actions={
          <>
            <a href={`/transactions/export${query ? `?${query}` : ""}`} className="btn btn-secondary">Export CSV</a>
            {can(workspace.role, "expense:create") && <Link href="/transactions/new" className="btn btn-primary">Add expense</Link>}
          </>
        }
      />

      <form className="mb-4 grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface p-3 md:grid-cols-6" role="search">
        <input name="q" defaultValue={filters.q} placeholder="Search payee or notes" className="input col-span-2" aria-label="Search" />
        <input name="from" type="date" defaultValue={filters.from} className="input" aria-label="From date" />
        <input name="to" type="date" defaultValue={filters.to} className="input" aria-label="To date" />
        <select name="category" defaultValue={filters.category ?? ""} className="input" aria-label="Category">
          <option value="">All categories</option>
          <option value="none">Uncategorized</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select name="member" defaultValue={filters.member ?? ""} className="input" aria-label="Recorded by">
          <option value="">Everyone</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select name="status" defaultValue={filters.status} className="input" aria-label="Status">
          <option value="active">Active</option>
          <option value="voided">Voided only</option>
          <option value="all">Active + voided</option>
        </select>
        <div className="col-span-2 flex gap-2 md:col-span-5 md:justify-end">
          {hasFilters && <Link href="/transactions" className="btn btn-ghost">Clear</Link>}
          <button className="btn btn-secondary">Apply filters</button>
        </div>
      </form>

      <Card padded={false}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3 text-sm">
          <span className="text-ink-2">{totals.count} active expense{totals.count === 1 ? "" : "s"}{hasFilters ? " matching filters" : ""}</span>
          <span>Total <Money cents={totals.total} currency={workspace.currency} className="font-semibold" /></span>
        </div>
        {rows.length === 0 ? (
          <EmptyState
            title={hasFilters ? "No expenses match these filters" : "No expenses yet"}
            action={!hasFilters && can(workspace.role, "expense:create") ? <Link href="/transactions/new" className="btn btn-primary btn-sm">Record your first expense</Link> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-ink-3">
                <tr>
                  <th className="px-4 py-2 font-medium">Date</th>
                  <th className="px-4 py-2 font-medium">Paid to</th>
                  <th className="px-4 py-2 font-medium">Category</th>
                  <th className="px-4 py-2 font-medium">Recorded by</th>
                  <th className="px-4 py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((t) => (
                  <tr key={t.id} className={`hover:bg-surface-2 ${t.status === "voided" ? "text-ink-3" : ""}`}>
                    <td className="whitespace-nowrap px-4 py-2.5">{formatDate(t.occurred_on)}</td>
                    <td className="px-4 py-2.5">
                      <Link href={`/transactions/${t.id}`} className="font-medium hover:underline">
                        <span className={t.status === "voided" ? "line-through" : ""}>{t.payee}</span>
                      </Link>
                      <span className="ml-2 inline-flex gap-1">
                        {t.status === "voided" && <Badge tone="bad">Voided</Badge>}
                        {t.version > 1 && t.status !== "voided" && <Badge>Edited</Badge>}
                        {t.bill_id && <Badge tone="accent">Bill</Badge>}
                      </span>
                      <div className="text-xs text-ink-3">{t.method}{t.notes ? ` · ${t.notes.slice(0, 60)}` : ""}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-2"><CategoryDot color={t.category?.color ?? null} />{t.category?.name ?? "Uncategorized"}</span>
                    </td>
                    <td className="px-4 py-2.5 text-ink-2">{t.creator.name}</td>
                    <td className="px-4 py-2.5 text-right"><Money cents={t.amount_minor} currency={t.currency} className={`font-medium ${t.status === "voided" ? "line-through" : ""}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length >= 500 && <p className="border-t border-line px-4 py-2 text-xs text-ink-3">Showing the latest 500. Narrow the filters or export CSV to see everything.</p>}
      </Card>
    </>
  );
}

import Link from "next/link";
import { can, requireContext } from "@/lib/workspace";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { decodeCursor, getCategories, getMembers, getSavedFilters, listExpenses, sumExpenses } from "@/lib/queries";
import { deleteFilter, saveFilter } from "@/app/actions/transactions";
import { Badge, Card, CategoryDot, EmptyState, Money, PageHeader } from "@/components/ui";
import { filtersToQuery, parseExpenseFilters } from "./filters";

export const metadata = { title: "Expenses" };

const PAGE_SIZE = 100;

export default async function ExpensesPage({ searchParams }: PageProps<"/transactions">) {
  const { user, workspace } = await requireContext();
  const sp = await searchParams;
  const filters = parseExpenseFilters(sp);
  const after = decodeCursor(typeof sp.after === "string" ? sp.after : undefined);
  const [page, totals, categories, members, saved] = await Promise.all([
    listExpenses(workspace.id, filters, { limit: PAGE_SIZE, after }),
    sumExpenses(workspace.id, filters),
    getCategories(workspace.id, true),
    getMembers(workspace.id),
    getSavedFilters(workspace.id, user.id),
  ]);
  const { rows, next } = page;
  const query = filtersToQuery(filters);
  const hasFilters = query.length > 0;
  const showingArchived = filters.status !== "active";
  const withQuery = (extra: Record<string, string>) => {
    const p = new URLSearchParams(query);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `/transactions?${p}`;
  };

  return (
    <>
      <PageHeader
        title="Expenses"
        description="Every expense recorded in this workspace. Nothing is ever deleted — corrections and archived expenses stay in each record's history."
        actions={
          <>
            <a href={`/transactions/export${query ? `?${query}` : ""}`} className="btn btn-secondary">Export CSV</a>
            {can(workspace.role, "expense:create") && <Link href="/transactions/new" className="btn btn-primary">Add expense</Link>}
          </>
        }
      />

      {saved.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm" aria-label="Saved views">
          <span className="text-ink-3">Saved views:</span>
          {saved.map((s) => (
            <span key={s.id} className={`inline-flex items-center rounded-full border ${s.query === query ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}>
              <Link href={`/transactions${s.query ? `?${s.query}` : ""}`} className="py-1 pl-3 pr-1 hover:underline">{s.name}</Link>
              <form action={deleteFilter}>
                <input type="hidden" name="id" value={s.id} />
                <button className="px-2 py-1 text-ink-3 hover:text-bad" aria-label={`Remove saved view ${s.name}`}>×</button>
              </form>
            </span>
          ))}
        </div>
      )}

      <form className="mb-4 grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface p-3 md:grid-cols-4 lg:grid-cols-8" role="search">
        <input name="q" defaultValue={filters.q} placeholder="Search payee or notes" className="input col-span-2" aria-label="Search" />
        <input name="tag" defaultValue={filters.tag ? `#${filters.tag}` : ""} placeholder="#tag" className="input" aria-label="Tag" />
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
        <select name="status" defaultValue={filters.status === "voided" ? "archived" : filters.status} className="input" aria-label="Status">
          <option value="active">Active</option>
          <option value="archived">Archived only</option>
          <option value="all">Active + archived</option>
        </select>
        <div className="col-span-2 flex flex-wrap gap-2 md:col-span-4 lg:col-span-8 lg:justify-end">
          {hasFilters && <Link href="/transactions" className="btn btn-ghost">Clear</Link>}
          <button className="btn btn-secondary">Apply filters</button>
        </div>
      </form>

      {hasFilters && !saved.some((s) => s.query === query) && (
        <form action={saveFilter} className="-mt-2 mb-4 flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="query" value={query} />
          <label htmlFor="view-name" className="text-ink-3">Save this view as</label>
          <input id="view-name" name="name" className="input w-48 py-1" placeholder="e.g. Trip to Mombasa" required maxLength={40} />
          <button className="btn btn-ghost btn-sm">Save view</button>
        </form>
      )}

      <Card padded={false}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3 text-sm">
          <span className="text-ink-2">
            {totals.count} active expense{totals.count === 1 ? "" : "s"}{hasFilters ? " matching filters" : ""}
            {!showingArchived && (
              <Link href={withQuery({ status: "all" })} className="ml-3 text-accent hover:underline">Show archived</Link>
            )}
          </span>
          <span>Total <Money cents={totals.total} currency={workspace.currency} className="font-semibold" /></span>
        </div>
        {rows.length === 0 ? (
          <EmptyState
            title={after ? "No more expenses" : hasFilters ? "No expenses match these filters" : "No expenses yet"}
            action={!hasFilters && !after && can(workspace.role, "expense:create") ? <Link href="/transactions/new" className="btn btn-primary btn-sm">Record your first expense</Link> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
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
                {rows.map((t) => {
                  const archived = t.status === "voided";
                  const foreign = t.currency !== workspace.currency;
                  return (
                    <tr key={t.id} className={`hover:bg-surface-2 ${archived ? "text-ink-3" : ""}`}>
                      <td className="whitespace-nowrap px-4 py-2.5 align-top">{formatDate(t.occurred_on)}</td>
                      <td className="px-4 py-2.5">
                        <Link href={`/transactions/${t.id}`} className="font-medium hover:underline">
                          <span className={archived ? "line-through" : ""}>{t.payee}</span>
                        </Link>
                        <span className="ml-2 inline-flex flex-wrap gap-1">
                          {archived && <Badge tone="bad">Archived</Badge>}
                          {t.version > 1 && !archived && <Badge>Edited</Badge>}
                          {t.bill_id && <Badge tone="accent">Bill</Badge>}
                          {t.tags.map((tag) => (
                            <Link key={tag} href={withQuery({ tag })} className="hover:underline"><Badge tone="accent">#{tag}</Badge></Link>
                          ))}
                        </span>
                        <div className="text-xs text-ink-3">{t.method}{t.notes ? ` · ${t.notes.slice(0, 60)}` : ""}</div>
                      </td>
                      <td className="px-4 py-2.5 align-top">
                        <span className="inline-flex items-center gap-2"><CategoryDot color={t.category?.color ?? null} />{t.category?.name ?? "Uncategorized"}</span>
                      </td>
                      <td className="px-4 py-2.5 align-top text-ink-2">{t.creator.name}</td>
                      <td className="px-4 py-2.5 text-right align-top">
                        <Money cents={t.amount_minor} currency={t.currency} className={`font-medium ${archived ? "line-through" : ""}`} />
                        {foreign && (
                          <div className="tabular text-xs text-ink-3" title={`at ${t.fx_rate} ${workspace.currency}/${t.currency}`}>
                            = {formatMoney(t.base_amount_minor, workspace.currency)}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {(next || after) && (
          <div className="flex items-center justify-between border-t border-line px-4 py-2 text-sm">
            {after ? <Link href={`/transactions${query ? `?${query}` : ""}`} className="text-accent hover:underline">← Newest</Link> : <span />}
            {next && <Link href={withQuery({ after: next })} className="btn btn-secondary btn-sm">Older expenses →</Link>}
          </div>
        )}
      </Card>
    </>
  );
}

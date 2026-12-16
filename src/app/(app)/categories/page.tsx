import { can, requireContext } from "@/lib/workspace";
import { monthEnd, monthLabel, monthStart } from "@/lib/dates";
import { amountToInput } from "@/lib/money";
import { getCategories, spendByCategory } from "@/lib/queries";
import { setCategoryArchived } from "@/app/actions/categories";
import { CategoryForm } from "@/components/forms";
import { Breakdown } from "@/components/breakdown";
import { Card, CategoryDot, Money, PageHeader } from "@/components/ui";

export const metadata = { title: "Budgets" };

export default async function CategoriesPage() {
  const { workspace, today } = await requireContext();
  const [categories, spendRows] = await Promise.all([
    getCategories(workspace.id, true),
    spendByCategory(workspace.id, monthStart(today), monthEnd(monthStart(today))),
  ]);
  const from = monthStart(today);
  const spend = new Map(spendRows.map((s) => [s.id, Number(s.total)]));
  const canManage = can(workspace.role, "category:manage");
  const live = categories.filter((c) => !c.archived);
  const archived = categories.filter((c) => c.archived);

  return (
    <>
      <PageHeader title="Budgets & categories" description="Organize spending and set monthly limits. Categories are never deleted — archive them to hide them from new expenses." />

      <Card title={`Budget progress · ${monthLabel(from)}`}>
        <Breakdown
          currency={workspace.currency}
          emptyText="No categories yet."
          rows={live.map((c) => ({ key: c.id, label: c.name, color: c.color, total: spend.get(c.id) ?? 0, budget: c.monthly_budget_minor }))}
        />
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Categories" className="lg:col-span-2" padded={false}>
          <ul className="divide-y divide-line">
            {live.map((c) => (
              <li key={c.id} className="px-4 py-3">
                {canManage ? (
                  <details className="group">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm">
                      <span className="flex items-center gap-2 font-medium"><CategoryDot color={c.color} />{c.name}</span>
                      <span className="flex items-center gap-3 text-ink-3">
                        {c.monthly_budget_minor ? <Money cents={c.monthly_budget_minor} currency={workspace.currency} /> : "No budget"}
                        <span className="text-xs text-accent group-open:hidden">Edit</span>
                      </span>
                    </summary>
                    <div className="mt-3 flex flex-col gap-3 rounded-lg bg-surface-2 p-3">
                      <CategoryForm currency={workspace.currency} defaults={{ id: c.id, name: c.name, color: c.color, budget: c.monthly_budget_minor ? amountToInput(c.monthly_budget_minor, workspace.currency) : "" }} />
                      <form action={setCategoryArchived}>
                        <input type="hidden" name="id" value={c.id} />
                        <input type="hidden" name="archived" value="1" />
                        <button className="btn btn-ghost btn-sm">Archive category</button>
                      </form>
                    </div>
                  </details>
                ) : (
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 font-medium"><CategoryDot color={c.color} />{c.name}</span>
                    <span className="text-ink-3">{c.monthly_budget_minor ? <Money cents={c.monthly_budget_minor} currency={workspace.currency} /> : "No budget"}</span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <div className="flex flex-col gap-6">
          {canManage && <Card title="New category"><CategoryForm currency={workspace.currency} /></Card>}
          {archived.length > 0 && (
            <Card title="Archived" padded={false}>
              <ul className="divide-y divide-line">
                {archived.map((c) => (
                  <li key={c.id} className="flex items-center justify-between px-4 py-2.5 text-sm text-ink-2">
                    <span className="flex items-center gap-2"><CategoryDot color={c.color} />{c.name}</span>
                    {canManage && (
                      <form action={setCategoryArchived}>
                        <input type="hidden" name="id" value={c.id} />
                        <input type="hidden" name="archived" value="0" />
                        <button className="btn btn-ghost btn-sm">Restore</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

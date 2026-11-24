import Link from "next/link";
import { requireContext } from "@/lib/workspace";
import { formatDateTime } from "@/lib/format";
import { listActivity } from "@/lib/queries";
import { Card, EmptyState, PageHeader } from "@/components/ui";

export const metadata = { title: "Activity log" };

const TYPES = [
  { value: "", label: "Everything" },
  { value: "transaction", label: "Transactions" },
  { value: "bill", label: "Bills" },
  { value: "category", label: "Categories" },
  { value: "member", label: "Members" },
  { value: "invite", label: "Invites" },
  { value: "workspace", label: "Workspace" },
];

const PAGE = 100;

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const { workspace } = await requireContext();
  const sp = await searchParams;
  const type = typeof sp.type === "string" && TYPES.some((t) => t.value === sp.type) ? sp.type : "";
  const before = typeof sp.before === "string" && /^\d+$/.test(sp.before) ? Number(sp.before) : undefined;
  const rows = listActivity(workspace.id, { limit: PAGE, before, type: type || undefined });

  return (
    <>
      <PageHeader
        title="Activity log"
        description="A permanent, append-only record of everything that happens in this workspace. Entries can't be edited or deleted — by anyone."
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {TYPES.map((t) => (
          <Link key={t.value} href={t.value ? `/activity?type=${t.value}` : "/activity"} className={`btn btn-sm ${type === t.value ? "btn-primary" : "btn-secondary"}`}>
            {t.label}
          </Link>
        ))}
      </div>
      <Card padded={false}>
        {rows.length === 0 ? (
          <EmptyState title="No activity" />
        ) : (
          <ol className="divide-y divide-line">
            {rows.map((a) => (
              <li key={a.id} className="flex flex-col gap-0.5 px-4 py-3 text-sm sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                <span>
                  <span className="font-medium">{a.actor_name ?? "System"}</span>{" "}
                  <span className="text-ink-2">{a.summary}</span>
                  {a.entity_type === "transaction" && a.entity_id && (
                    <Link href={`/transactions/${a.entity_id}`} className="ml-2 text-xs text-accent hover:underline">View</Link>
                  )}
                  {a.entity_type === "bill" && a.entity_id && (
                    <Link href={`/bills/${a.entity_id}`} className="ml-2 text-xs text-accent hover:underline">View</Link>
                  )}
                </span>
                <time className="shrink-0 text-xs text-ink-3">{formatDateTime(a.created_at)}</time>
              </li>
            ))}
          </ol>
        )}
      </Card>
      {rows.length === PAGE && (
        <div className="mt-4 text-center">
          <Link href={`/activity?${new URLSearchParams({ ...(type ? { type } : {}), before: String(rows[rows.length - 1].seq) })}`} className="btn btn-secondary">
            Older entries
          </Link>
        </div>
      )}
    </>
  );
}

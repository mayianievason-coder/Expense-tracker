import Link from "next/link";
import { requireContext } from "@/lib/workspace";
import { formatDateTime } from "@/lib/format";
import { getMembers, listAudit } from "@/lib/queries";
import { describeAudit } from "@/lib/audit";
import { Card, EmptyState, PageHeader } from "@/components/ui";

export const metadata = { title: "Activity log" };

// Values are audit_log.entity_type (table names).
const TYPES = [
  { value: "", label: "Everything" },
  { value: "expenses", label: "Expenses" },
  { value: "bills", label: "Bills" },
  { value: "categories", label: "Categories" },
  { value: "memberships", label: "Members" },
  { value: "invites", label: "Invites" },
  { value: "workspaces", label: "Workspace" },
];

const PAGE = 100;

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const { workspace } = await requireContext();
  const sp = await searchParams;
  const type = typeof sp.type === "string" && TYPES.some((t) => t.value === sp.type) ? sp.type : "";
  const before = typeof sp.before === "string" && /^\d+$/.test(sp.before) ? Number(sp.before) : undefined;
  const [rows, members] = await Promise.all([
    listAudit(workspace.id, { limit: PAGE, before, type: type || undefined }),
    getMembers(workspace.id),
  ]);
  const names = new Map(members.map((m) => [m.id, m.name]));

  return (
    <>
      <PageHeader
        title="Activity log"
        description="A permanent, append-only record of everything that happens in this workspace, written by the database itself. Entries can't be edited or deleted — by anyone."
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
            {rows.map((a) => {
              const { summary, href } = describeAudit(a, workspace.currency, names);
              return (
                <li key={a.seq} className="flex flex-col gap-0.5 px-4 py-3 text-sm sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                  <span>
                    <span className="font-medium">{a.actor?.name ?? "System"}</span>{" "}
                    <span className="text-ink-2">{summary}</span>
                    {href && <Link href={href} className="ml-2 text-xs text-accent hover:underline">View</Link>}
                  </span>
                  <time className="shrink-0 text-xs text-ink-3">{formatDateTime(a.created_at)}</time>
                </li>
              );
            })}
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

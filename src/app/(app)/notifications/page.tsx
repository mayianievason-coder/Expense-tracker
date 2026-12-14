import Link from "next/link";
import { requireContext } from "@/lib/workspace";
import { timeAgo } from "@/lib/format";
import { listNotifications } from "@/lib/queries";
import { markAllNotificationsRead, markNotificationRead } from "@/app/actions/notifications";
import { Card, EmptyState, PageHeader } from "@/components/ui";

export const metadata = { title: "Reminders" };

export default async function NotificationsPage() {
  const { user } = await requireContext();
  const items = await listNotifications(user.id);
  const unread = items.filter((n) => !n.read_at).length;

  return (
    <>
      <PageHeader
        title="Reminders"
        description="Upcoming and overdue payments across all your workspaces."
        actions={unread > 0 ? (
          <form action={markAllNotificationsRead}><button className="btn btn-secondary">Mark all as read</button></form>
        ) : undefined}
      />
      <Card padded={false}>
        {items.length === 0 ? (
          <EmptyState title="You're all caught up">Reminders appear here before scheduled payments are due.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {items.map((n) => (
              <li key={n.id} className={`flex items-start gap-3 px-4 py-3 ${n.read_at ? "" : "bg-accent-soft/40"}`}>
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-accent"}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className={`text-sm ${n.read_at ? "text-ink-2" : "font-medium"}`}>
                    {n.title.startsWith("Overdue") && <span aria-hidden>⚠ </span>}
                    {n.title}
                  </div>
                  <div className="text-xs text-ink-3">{n.body} · {timeAgo(n.created_at)}</div>
                </div>
                <div className="flex shrink-0 gap-1">
                  {n.link && <Link href={n.link} className="btn btn-ghost btn-sm">Open</Link>}
                  {!n.read_at && (
                    <form action={markNotificationRead}>
                      <input type="hidden" name="id" value={n.id} />
                      <button className="btn btn-ghost btn-sm">Mark read</button>
                    </form>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

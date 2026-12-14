import { getCurrentUser } from "@/lib/auth";
import { listNotifications, unreadCount } from "@/lib/queries";
import { maybeGenerateReminders } from "@/lib/reminders";

/** Used by the notification bell to poll for new reminders. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  await maybeGenerateReminders();
  const items = (await listNotifications(user.id, 20))
    .filter((n) => !n.read_at)
    .map(({ id, title, body, link }) => ({ id, title, body, link }));
  return Response.json({ unread: await unreadCount(user.id), items }, { headers: { "Cache-Control": "no-store" } });
}

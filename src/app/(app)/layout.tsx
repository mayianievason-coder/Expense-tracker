import { AppShell } from "@/components/shell";
import { requireContext } from "@/lib/workspace";
import { unreadCount } from "@/lib/queries";
import { maybeGenerateReminders } from "@/lib/reminders";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { user, workspace, workspaces } = await requireContext();
  maybeGenerateReminders();
  return (
    <AppShell
      user={{ name: user.name, email: user.email }}
      workspace={{ id: workspace.id, name: workspace.name, role: workspace.role, type: workspace.type }}
      workspaces={workspaces.map((w) => ({ id: w.id, name: w.name, role: w.role }))}
      unread={unreadCount(user.id)}
    >
      {children}
    </AppShell>
  );
}

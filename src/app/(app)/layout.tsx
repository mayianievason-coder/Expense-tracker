import { AppShell } from "@/components/shell";
import { can, requireContext } from "@/lib/workspace";
import { unreadCount } from "@/lib/queries";
import { maybeGenerateReminders } from "@/lib/reminders";
import { isDevIdentityEnabled } from "@/lib/dev-identity";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { user, workspace, workspaces } = await requireContext();
  await maybeGenerateReminders();
  return (
    <AppShell
      user={{ name: user.name, email: user.email }}
      workspace={{ id: workspace.id, name: workspace.name, role: workspace.role, type: workspace.type }}
      workspaces={workspaces.map((w) => ({ id: w.id, name: w.name, role: w.role }))}
      unread={await unreadCount(user.id)}
      devIdentity={isDevIdentityEnabled()}
      canAddExpense={can(workspace.role, "expense:create")}
    >
      {children}
    </AppShell>
  );
}

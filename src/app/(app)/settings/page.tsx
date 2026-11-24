import { can, requireContext } from "@/lib/workspace";
import { WORKSPACE_TYPES } from "@/lib/constants";
import { leaveWorkspace } from "@/app/actions/workspace";
import { WorkspaceSettingsForm } from "@/components/forms";
import { Card, Notice, PageHeader, RoleBadge } from "@/components/ui";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const { workspace } = await requireContext();
  const { error } = await searchParams;
  const canEdit = can(workspace.role, "workspace:settings");
  return (
    <div className="max-w-3xl">
      <PageHeader title="Workspace settings" />
      {error === "last-owner" && (
        <div className="mb-4"><Notice tone="bad">You&apos;re the only owner. Make someone else an owner on the Members page before leaving.</Notice></div>
      )}
      <Card title="General">
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-ink-2">
          {WORKSPACE_TYPES.find((t) => t.value === workspace.type)?.label} workspace · your role: <RoleBadge role={workspace.role} />
        </div>
        <WorkspaceSettingsForm name={workspace.name} currency={workspace.currency} disabled={!canEdit} />
        {!canEdit && <p className="mt-3 text-xs text-ink-3">Only owners can change these settings.</p>}
      </Card>

      <Card title="Data & history" className="mt-6">
        <ul className="flex list-inside list-disc flex-col gap-1.5 text-sm text-ink-2">
          <li>Transactions can be corrected or voided, but never deleted. Every version is kept with who changed it and why.</li>
          <li>The activity log is append-only; not even owners can edit or remove entries.</li>
          <li>You can export all transactions as CSV from the Transactions page at any time.</li>
        </ul>
      </Card>

      <Card title="Leave workspace" className="mt-6">
        <p className="text-sm text-ink-2">You&apos;ll lose access to this workspace. Records you created stay in its history.</p>
        <form action={leaveWorkspace} className="mt-3"><button className="btn btn-danger">Leave {workspace.name}</button></form>
      </Card>
    </div>
  );
}

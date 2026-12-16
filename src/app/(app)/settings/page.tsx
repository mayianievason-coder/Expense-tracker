import { can, requireContext } from "@/lib/workspace";
import { listTimeZones } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { getMembers, getPaymentMethods, hasExpenses } from "@/lib/queries";

import { setPaymentMethodArchived } from "@/app/actions/payment-methods";
import { PAYMENT_METHODS, ROLE_LABELS, WORKSPACE_TYPES } from "@/lib/constants";
import { archiveWorkspace, leaveWorkspace, restoreWorkspace } from "@/app/actions/workspace";
import { PaymentMethodForm, SubmitButton, TransferOwnershipForm, WorkspaceSettingsForm } from "@/components/forms";
import { Badge, Card, Notice, PageHeader, RoleBadge } from "@/components/ui";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const { user, workspace, archived } = await requireContext();
  const { error } = await searchParams;
  const isOwner = can(workspace.role, "workspace:settings");
  const canManageMethods = can(workspace.role, "method:manage");
  const [members, methods, locked] = await Promise.all([
    isOwner ? getMembers(workspace.id) : Promise.resolve([]),
    getPaymentMethods(workspace.id, true),
    hasExpenses(workspace.id),
  ]);
  const candidates = members.filter((m) => m.id !== user.id).map((m) => ({ id: m.id, name: m.name, role: ROLE_LABELS[m.role] }));
  const restorable = archived.filter((w) => w.role === "owner");

  return (
    <div className="max-w-3xl">
      <PageHeader title="Workspace settings" />
      {error === "last-owner" && (
        <div className="mb-4">
          <Notice tone="bad">You&apos;re the only owner. Transfer ownership below, or make someone else an owner on the Members page, before leaving.</Notice>
        </div>
      )}

      <Card title="General">
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-ink-2">
          {WORKSPACE_TYPES.find((t) => t.value === workspace.type)?.label} workspace · your role: <RoleBadge role={workspace.role} />
        </div>
        <WorkspaceSettingsForm workspace={workspace} timezones={listTimeZones()} disabled={!isOwner} currencyLocked={locked} />
        {!isOwner && <p className="mt-3 text-xs text-ink-3">Only owners can change these settings.</p>}
      </Card>

      <Card title="Payment methods" className="mt-6">
        <p className="text-sm text-ink-2">
          Built in: {PAYMENT_METHODS.join(", ")}. Add your own so everyone records them the same way — e.g. a till
          number or a specific card.
        </p>
        {methods.length > 0 && (
          <ul className="mt-3 flex flex-col divide-y divide-line rounded-lg border border-line">
            {methods.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className={m.archived ? "text-ink-3" : ""}>
                  {m.name} {m.archived && <Badge>Archived</Badge>}
                </span>
                {canManageMethods && (
                  <form action={setPaymentMethodArchived}>
                    <input type="hidden" name="id" value={m.id} />
                    <input type="hidden" name="archived" value={m.archived ? "0" : "1"} />
                    <button className="btn btn-ghost btn-sm">{m.archived ? "Restore" : "Archive"}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {canManageMethods ? (
          <div className="mt-4"><PaymentMethodForm /></div>
        ) : (
          <p className="mt-3 text-xs text-ink-3">Owners and admins can add payment methods.</p>
        )}
      </Card>

      <Card title="Data & history" className="mt-6">
        <ul className="flex list-inside list-disc flex-col gap-1.5 text-sm text-ink-2">
          <li>Expenses can be corrected or archived, but never deleted. Every version is kept with who changed it and why.</li>
          <li>The activity log is append-only; not even owners can edit or remove entries.</li>
          <li>You can export all expenses as CSV from the Expenses page at any time.</li>
        </ul>
      </Card>

      {isOwner && (
        <>
          <Card title="Transfer ownership" className="mt-6">
            <TransferOwnershipForm candidates={candidates} />
          </Card>

          <Card title="Archive this workspace" className="mt-6">
            <p className="text-sm text-ink-2">
              Archiving makes {workspace.name} read-only for everyone and hides it from the workspace switcher. Nothing is
              deleted — its full history stays, and you can restore it at any time from this page in another workspace,
              or from the welcome screen.
            </p>
            <form action={archiveWorkspace} className="mt-3">
              <SubmitButton className="btn btn-danger" pendingText="Archiving…">Archive {workspace.name}</SubmitButton>
            </form>
          </Card>
        </>
      )}

      {restorable.length > 0 && (
        <Card title="Archived workspaces" className="mt-6" padded={false}>
          <ul className="divide-y divide-line">
            {restorable.map((w) => (
              <li key={w.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>
                  <span className="font-medium">{w.name}</span>
                  <span className="ml-2 text-xs text-ink-3">archived {formatDate(w.archived_at!)}</span>
                </span>
                <form action={restoreWorkspace}>
                  <input type="hidden" name="workspaceId" value={w.id} />
                  <SubmitButton className="btn btn-secondary btn-sm" pendingText="Restoring…">Restore</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Leave workspace" className="mt-6">
        <p className="text-sm text-ink-2">You&apos;ll lose access to this workspace. Records you created stay in its history.</p>
        <form action={leaveWorkspace} className="mt-3"><button className="btn btn-danger">Leave {workspace.name}</button></form>
      </Card>
    </div>
  );
}

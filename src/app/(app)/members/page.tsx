import { can, requireContext } from "@/lib/workspace";
import { all } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";
import { getMembers } from "@/lib/queries";
import { ROLE_HINTS, ROLE_LABELS, type Role } from "@/lib/constants";
import { changeRole, removeMember, revokeInvite } from "@/app/actions/workspace";
import { CopyButton, InviteForm } from "@/components/forms";
import { Card, PageHeader, RoleBadge } from "@/components/ui";

export const metadata = { title: "Members" };

export default async function MembersPage() {
  const { user, workspace } = await requireContext();
  const members = getMembers(workspace.id);
  const canInvite = can(workspace.role, "member:invite");
  const canManage = can(workspace.role, "member:manage");
  const invites = canInvite
    ? all<{ code: string; role: Role; expires_at: string; uses: number; created_by_name: string }>(
        `SELECT i.code, i.role, i.expires_at, i.uses, u.name AS created_by_name FROM invites i JOIN users u ON u.id = i.created_by
          WHERE i.workspace_id = ? AND i.revoked_at IS NULL AND i.expires_at > ? ORDER BY i.created_at DESC`,
        workspace.id, new Date().toISOString(),
      )
    : [];

  return (
    <>
      <PageHeader title="Members" description="Everyone here can see all transactions, bills and history in this workspace." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title={`${members.length} member${members.length === 1 ? "" : "s"}`} className="lg:col-span-2" padded={false}>
          <ul className="divide-y divide-line">
            {members.map((m) => (
              <li key={m.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium">{m.name}{m.id === user.id && <span className="text-xs font-normal text-ink-3">(you)</span>}</div>
                  <div className="truncate text-xs text-ink-3">{m.email} · joined {formatDateTime(m.joined_at)}</div>
                </div>
                {canManage && m.id !== user.id ? (
                  <div className="flex items-center gap-2">
                    <form action={changeRole} className="flex items-center gap-1">
                      <input type="hidden" name="userId" value={m.id} />
                      <select name="role" defaultValue={m.role} className="input py-1 text-xs" aria-label={`Role for ${m.name}`}>
                        {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                      </select>
                      <button className="btn btn-secondary btn-sm">Update</button>
                    </form>
                    <form action={removeMember}>
                      <input type="hidden" name="userId" value={m.id} />
                      <button className="btn btn-danger btn-sm">Remove</button>
                    </form>
                  </div>
                ) : (
                  <RoleBadge role={m.role} />
                )}
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-4 py-2 text-xs text-ink-3">Removing someone ends their access. Everything they recorded stays in the history.</p>
        </Card>

        <div className="flex flex-col gap-6">
          {canInvite && (
            <Card title="Invite someone">
              <InviteForm canInviteAdmin={workspace.role === "owner"} />
              {invites.length > 0 && (
                <ul className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
                  {invites.map((i) => (
                    <li key={i.code} className="text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span>{ROLE_LABELS[i.role]} invite</span>
                        <span className="text-xs text-ink-3">expires {formatDate(i.expires_at)}</span>
                      </div>
                      <code className="mt-1 block truncate rounded bg-surface-2 px-2 py-1 text-xs">/invite/{i.code}</code>
                      <div className="mt-1.5 flex items-center gap-2">
                        <CopyButton text={`/invite/${i.code}`} label="Copy link" />
                        <form action={revokeInvite}>
                          <input type="hidden" name="code" value={i.code} />
                          <button className="btn btn-ghost btn-sm">Revoke</button>
                        </form>
                        <span className="ml-auto text-xs text-ink-3">used {i.uses}×</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          <Card title="Roles">
            <dl className="flex flex-col gap-3 text-sm">
              {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
                <div key={r}><dt className="font-medium">{ROLE_LABELS[r]}</dt><dd className="text-ink-2">{ROLE_HINTS[r]}</dd></div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}

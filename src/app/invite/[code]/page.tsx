import Link from "next/link";
import { redirect } from "next/navigation";
import { get } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { acceptInvite } from "@/app/actions/workspace";
import { ROLE_HINTS, ROLE_LABELS, WORKSPACE_TYPES, type Role, type WorkspaceType } from "@/lib/constants";
import { SubmitButton } from "@/components/forms";

export const metadata = { title: "Join workspace" };

export default async function InvitePage({ params }: PageProps<"/invite/[code]">) {
  const { code } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/signup?next=${encodeURIComponent(`/invite/${code}`)}`);

  const invite = get<{ role: Role; expires_at: string; revoked_at: string | null; workspace_id: string; name: string; type: WorkspaceType; inviter: string }>(
    `SELECT i.role, i.expires_at, i.revoked_at, i.workspace_id, w.name, w.type, u.name AS inviter
       FROM invites i JOIN workspaces w ON w.id = i.workspace_id JOIN users u ON u.id = i.created_by
      WHERE i.code = ?`,
    code,
  );
  const valid = invite && !invite.revoked_at && new Date(invite.expires_at) > new Date();
  const already = invite && get("SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ?", invite.workspace_id, user.id);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-sm">
        {!valid ? (
          <>
            <h1 className="text-xl font-semibold">This invite link isn&apos;t valid</h1>
            <p className="mt-2 text-sm text-ink-2">It may have expired or been revoked. Ask the person who invited you for a new link.</p>
            <Link href="/dashboard" className="btn btn-secondary mt-5">Go to my dashboard</Link>
          </>
        ) : already ? (
          <>
            <h1 className="text-xl font-semibold">You&apos;re already in {invite.name}</h1>
            <Link href={`/switch/${invite.workspace_id}?to=/dashboard`} className="btn btn-primary mt-5">Open workspace</Link>
          </>
        ) : (
          <>
            <p className="text-sm text-ink-2">{invite.inviter} invited you to join</p>
            <h1 className="mt-1 text-xl font-semibold">{invite.name}</h1>
            <p className="mt-1 text-sm text-ink-3">{WORKSPACE_TYPES.find((t) => t.value === invite.type)?.label} workspace</p>
            <div className="mt-4 rounded-lg bg-surface-2 p-3 text-sm">
              <div className="font-medium">You&apos;ll join as {ROLE_LABELS[invite.role]}</div>
              <div className="text-ink-2">{ROLE_HINTS[invite.role]}</div>
            </div>
            <p className="mt-4 text-xs text-ink-3">
              Members of a workspace can see all of its transactions, bills and activity history. Signed in as {user.email}.
            </p>
            <form action={acceptInvite} className="mt-5">
              <input type="hidden" name="code" value={code} />
              <SubmitButton pendingText="Joining…">Join workspace</SubmitButton>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { SIGN_IN_PATH } from "@/lib/dev-identity";
import { acceptInvite } from "@/app/actions/workspace";
import { ROLE_HINTS, ROLE_LABELS, WORKSPACE_TYPES, type Role } from "@/lib/constants";
import { SubmitButton } from "@/components/forms";

export const metadata = { title: "Join workspace" };

type InvitePreview = {
  workspace_id: string;
  workspace_name: string;
  workspace_type: string;
  role: Role;
  inviter_name: string;
  valid: boolean;
  already_member: boolean;
};

export default async function InvitePage({ params }: PageProps<"/invite/[code]">) {
  const { code } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`${SIGN_IN_PATH}?next=${encodeURIComponent(`/invite/${code}`)}`);

  const supabase = await createClient();
  const { data } = await supabase.rpc("get_invite", { p_code: code });
  const invite = (data as InvitePreview[] | null)?.[0];

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-sm">
        {!invite || !invite.valid ? (
          <>
            <h1 className="text-xl font-semibold">This invite link isn&apos;t valid</h1>
            <p className="mt-2 text-sm text-ink-2">It may have expired or been revoked. Ask the person who invited you for a new link.</p>
            <Link href="/dashboard" className="btn btn-secondary mt-5">Go to my dashboard</Link>
          </>
        ) : invite.already_member ? (
          <>
            <h1 className="text-xl font-semibold">You&apos;re already in {invite.workspace_name}</h1>
            <Link href={`/switch/${invite.workspace_id}?to=/dashboard`} className="btn btn-primary mt-5">Open workspace</Link>
          </>
        ) : (
          <>
            <p className="text-sm text-ink-2">{invite.inviter_name} invited you to join</p>
            <h1 className="mt-1 text-xl font-semibold">{invite.workspace_name}</h1>
            <p className="mt-1 text-sm text-ink-3">{WORKSPACE_TYPES.find((t) => t.value === invite.workspace_type)?.label} workspace</p>
            <div className="mt-4 rounded-lg bg-surface-2 p-3 text-sm">
              <div className="font-medium">You&apos;ll join as {ROLE_LABELS[invite.role]}</div>
              <div className="text-ink-2">{ROLE_HINTS[invite.role]}</div>
            </div>
            <p className="mt-4 text-xs text-ink-3">
              Members of a workspace can see all of its expenses, bills and activity history. Signed in as {user.email}.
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

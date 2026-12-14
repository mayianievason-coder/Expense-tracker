import { redirect } from "next/navigation";
import { CreateWorkspaceForm, SubmitButton } from "@/components/forms";
import { requireUser } from "@/lib/auth";
import { listTimeZones } from "@/lib/dates";
import { listWorkspaces } from "@/lib/workspace";
import { restoreWorkspace } from "@/app/actions/workspace";

export const metadata = { title: "Set up your workspace" };

export default async function OnboardingPage() {
  const user = await requireUser();
  const all = await listWorkspaces(user.id);
  if (all.some((w) => !w.archived_at)) redirect("/dashboard");
  const restorable = all.filter((w) => w.archived_at && w.role === "owner");
  const first = user.name.split(" ")[0];
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg rounded-xl border border-line bg-surface p-6 shadow-sm">
        <h1 className="text-xl font-semibold">Welcome, {first}</h1>
        <p className="mb-6 mt-1 text-sm text-ink-2">
          Create your first workspace. You can invite others to it later, and create more workspaces any time —
          for example one for your household and one for your business.
        </p>
        {restorable.length > 0 && (
          <div className="mb-6 rounded-lg border border-line bg-surface-2 p-3">
            <p className="text-sm font-medium">Or restore an archived workspace</p>
            <ul className="mt-2 flex flex-col gap-2">
              {restorable.map((w) => (
                <li key={w.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>{w.name}</span>
                  <form action={restoreWorkspace}>
                    <input type="hidden" name="workspaceId" value={w.id} />
                    <SubmitButton className="btn btn-secondary btn-sm" pendingText="Restoring…">Restore</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </div>
        )}
        <CreateWorkspaceForm defaultName={`${first}'s expenses`} timezones={listTimeZones()} />
        <p className="mt-6 text-xs text-ink-3">Were you invited? Open the invite link you received to join an existing workspace instead.</p>
      </div>
    </div>
  );
}

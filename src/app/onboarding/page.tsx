import { redirect } from "next/navigation";
import { CreateWorkspaceForm } from "@/components/forms";
import { requireUser } from "@/lib/auth";
import { listWorkspaces } from "@/lib/workspace";

export const metadata = { title: "Set up your workspace" };

export default async function OnboardingPage() {
  const user = await requireUser();
  if ((await listWorkspaces(user.id)).length > 0) redirect("/dashboard");
  const first = user.name.split(" ")[0];
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg rounded-xl border border-line bg-surface p-6 shadow-sm">
        <h1 className="text-xl font-semibold">Welcome, {first}</h1>
        <p className="mb-6 mt-1 text-sm text-ink-2">
          Create your first workspace. You can invite others to it later, and create more workspaces any time —
          for example one for your household and one for your business.
        </p>
        <CreateWorkspaceForm defaultName={`${first}'s expenses`} />
        <p className="mt-6 text-xs text-ink-3">Were you invited? Open the invite link you received to join an existing workspace instead.</p>
      </div>
    </div>
  );
}

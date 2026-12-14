import { notFound } from "next/navigation";
import { actAs } from "@/app/actions/auth";
import { getCurrentUser } from "@/lib/auth";
import { DEV_USERS, isDevIdentityEnabled } from "@/lib/dev-identity";
import { ROLE_LABELS, type Role } from "@/lib/constants";
import { SubmitButton } from "@/components/forms";
import { Notice } from "@/components/ui";

export const metadata = { title: "Act as a test user" };

export default async function DevLoginPage({ searchParams }: PageProps<"/dev-login">) {
  if (!isDevIdentityEnabled()) notFound();
  const { error, next } = await searchParams;
  const current = await getCurrentUser();

  return (
    <>
      <h1 className="text-xl font-semibold">Act as a test user</h1>
      <p className="mb-5 mt-1 text-sm text-ink-2">
        Development only. Real sign-in and sign-up arrive in the final milestone. Pick who you want to be.
      </p>
      {typeof error === "string" && (
        <div className="mb-4">
          <Notice tone="bad">
            Couldn&apos;t sign in: {error}. Have you run <code>npm run seed:dev</code>?
          </Notice>
        </div>
      )}
      <ul className="flex flex-col gap-2">
        {DEV_USERS.map((u) => (
          <li key={u.email}>
            <form action={actAs}>
              <input type="hidden" name="email" value={u.email} />
              {typeof next === "string" && <input type="hidden" name="next" value={next} />}
              <SubmitButton
                className={`btn w-full justify-between ${current?.email === u.email ? "btn-primary" : "btn-secondary"}`}
                pendingText="Signing in…"
              >
                <span className="flex flex-col items-start">
                  <span>{u.name}</span>
                  <span className="text-xs font-normal opacity-75">{u.email}</span>
                </span>
                <span className="text-xs font-normal">
                  {u.role === "outsider" ? "Not in the demo workspace" : ROLE_LABELS[u.role as Role]}
                </span>
              </SubmitButton>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}

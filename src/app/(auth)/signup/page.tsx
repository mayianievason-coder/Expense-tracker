import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/forms";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "Create account" };

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const { next } = await searchParams;
  const nextPath = typeof next === "string" ? next : undefined;
  if (await getCurrentUser()) redirect(nextPath ?? "/dashboard");
  return (
    <>
      <h1 className="text-xl font-semibold">Create your account</h1>
      <p className="mb-5 mt-1 text-sm text-ink-2">
        {nextPath?.startsWith("/invite/") ? "Create an account to join the workspace you were invited to." : "Start tracking spending in a minute."}
      </p>
      <AuthForm mode="signup" next={nextPath} />
      <p className="mt-5 text-center text-sm text-ink-2">
        Already have an account?{" "}
        <Link href={nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : "/login"} className="text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/forms";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const nextPath = typeof next === "string" ? next : undefined;
  if (await getCurrentUser()) redirect(nextPath ?? "/dashboard");
  return (
    <>
      <h1 className="text-xl font-semibold">Sign in</h1>
      <p className="mb-5 mt-1 text-sm text-ink-2">Welcome back.</p>
      <AuthForm mode="login" next={nextPath} />
      <p className="mt-5 text-center text-sm text-ink-2">
        New here?{" "}
        <Link href={nextPath ? `/signup?next=${encodeURIComponent(nextPath)}` : "/signup"} className="text-accent hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}

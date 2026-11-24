import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

const FEATURES = [
  {
    title: "Every expense in one place",
    body: "Record spending in seconds, organize it with categories and budgets, and see where money goes each month.",
  },
  {
    title: "Reminders before bills are due",
    body: "Schedule rent, utilities, school fees or subscriptions. Everyone gets reminded ahead of time — and again if a payment is overdue.",
  },
  {
    title: "A history that can't be rewritten",
    body: "Transactions are never deleted. Every edit keeps the original, who changed it, when, and why. Voids are recorded, not erased.",
  },
  {
    title: "Shared, with clear roles",
    body: "Invite family, colleagues or committee members as admins, members or read-only viewers. Everyone sees who spent what.",
  },
];

export default async function Home() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <div className="flex min-h-screen flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5">
        <div className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <span className="grid size-7 place-items-center rounded-lg bg-accent text-sm text-accent-ink">L</span>
          Ledgerly
        </div>
        <div className="flex gap-2">
          <Link href="/login" className="btn btn-ghost">Sign in</Link>
          <Link href="/signup" className="btn btn-primary">Get started</Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4">
        <section className="py-16 sm:py-24">
          <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
            Know where the money goes — together.
          </h1>
          <p className="mt-4 max-w-xl text-lg text-ink-2">
            A shared expense tracker for individuals, families, businesses and organizations. Timely payment reminders,
            a permanent record of every transaction, and full visibility for everyone involved.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="btn btn-primary px-5 py-2.5 text-base">Create a free account</Link>
            <Link href="/login" className="btn btn-secondary px-5 py-2.5 text-base">I already have an account</Link>
          </div>
        </section>
        <section className="grid gap-4 pb-20 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-xl border border-line bg-surface p-5">
              <h2 className="font-semibold">{f.title}</h2>
              <p className="mt-1.5 text-sm text-ink-2">{f.body}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}

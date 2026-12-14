"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { switchWorkspace } from "@/app/actions/workspace";
import { signOut } from "@/app/actions/auth";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: "M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z" },
  { href: "/transactions", label: "Transactions", icon: "M4 6h16M4 12h16M4 18h10" },
  { href: "/bills", label: "Bills & reminders", icon: "M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" },
  { href: "/categories", label: "Budgets", icon: "M12 3v9l7 4M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" },
  { href: "/members", label: "Members", icon: "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm13 9v-1a4 4 0 0 0-3-3.87M16 4.13a3 3 0 0 1 0 5.74" },
  { href: "/activity", label: "Activity log", icon: "M12 8v4l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" },
  { href: "/settings", label: "Settings", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14.5 3h-4l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z" },
];

function Icon({ d, className = "size-4" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={d} />
    </svg>
  );
}

type WorkspaceOption = { id: string; name: string; role: string };

export function AppShell({ user, workspace, workspaces, unread, devIdentity, canAddExpense, children }: {
  user: { name: string; email: string };
  workspace: WorkspaceOption & { type: string };
  workspaces: WorkspaceOption[];
  unread: number;
  devIdentity: boolean;
  canAddExpense: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    // Close the mobile menu after navigating.
    setMenuPath(pathname);
    setMenuOpen(false);
  }

  const sidebar = (
    <div className="flex h-full flex-col gap-4 p-4">
      <Link href="/dashboard" className="flex items-center gap-2 px-2 text-lg font-semibold tracking-tight">
        <span className="grid size-7 place-items-center rounded-lg bg-accent text-sm text-accent-ink">L</span>
        Ledgerly
      </Link>
      <WorkspaceSwitcher current={workspace} workspaces={workspaces} />
      <nav className="flex flex-col gap-0.5" aria-label="Main">
        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm ${
                active ? "bg-accent-soft font-medium text-accent" : "text-ink-2 hover:bg-surface-2 hover:text-ink"
              }`}
            >
              <Icon d={item.icon} />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto border-t border-line pt-3">
        <div className="px-2 text-sm font-medium">{user.name}</div>
        <div className="truncate px-2 text-xs text-ink-3">{user.email}</div>
        {devIdentity && (
          <Link href="/dev-login" className="btn btn-ghost btn-sm mt-2 w-full justify-start text-accent">Switch user (dev)</Link>
        )}
        <form action={signOut} className="mt-1">
          <button className="btn btn-ghost btn-sm w-full justify-start">Sign out</button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-line bg-surface lg:block">{sidebar}</aside>
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button aria-label="Close menu" className="absolute inset-0 bg-black/40" onClick={() => setMenuOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-surface shadow-xl">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-4 backdrop-blur">
          <button className="btn btn-ghost btn-sm lg:hidden" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Icon d="M4 6h16M4 12h16M4 18h16" className="size-5" />
          </button>
          <div className="min-w-0 truncate text-sm text-ink-2 lg:hidden">{workspace.name}</div>
          <div className="ml-auto flex items-center gap-2">
            {canAddExpense && (
              <Link href="/transactions/new" className="btn btn-primary btn-sm">
                <Icon d="M12 5v14M5 12h14" /> <span className="hidden sm:inline">Add expense</span>
              </Link>
            )}
            <NotificationBell initialUnread={unread} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}

function WorkspaceSwitcher({ current, workspaces }: { current: WorkspaceOption; workspaces: WorkspaceOption[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <div className="flex flex-col gap-1">
      <form ref={formRef} action={switchWorkspace}>
        <label htmlFor="workspaceId" className="px-2 text-xs font-medium uppercase tracking-wide text-ink-3">Workspace</label>
        <select
          id="workspaceId"
          name="workspaceId"
          className="input mt-1"
          defaultValue={current.id}
          onChange={() => formRef.current?.requestSubmit()}
        >
          {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </form>
      <Link href="/workspaces/new" className="px-2 text-xs text-accent hover:underline">+ New workspace</Link>
    </div>
  );
}

type BellItem = { id: string; title: string; body: string; link: string | null };

/** Polls for new reminders and, if the user allowed it, shows a desktop notification. */
function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const [unread, setUnread] = useState(initialUnread);
  const [canAsk, setCanAsk] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const router = useRouter();

  const [prevInitial, setPrevInitial] = useState(initialUnread);
  if (prevInitial !== initialUnread) {
    // Server re-rendered with a fresh count (e.g. after marking reminders read).
    setPrevInitial(initialUnread);
    setUnread(initialUnread);
  }

  useEffect(() => {
    let stopped = false;
    async function poll() {
      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        setCanAsk(typeof Notification !== "undefined" && Notification.permission === "default");
        if (!res.ok) return;
        const data: { unread: number; items: BellItem[] } = await res.json();
        if (stopped) return;
        setUnread(data.unread);
        const ids = new Set(data.items.map((i) => i.id));
        if (seen.current && typeof Notification !== "undefined" && Notification.permission === "granted") {
          for (const item of data.items) {
            if (!seen.current.has(item.id)) {
              const n = new Notification(item.title, { body: item.body, tag: item.id });
              n.onclick = () => { window.focus(); if (item.link) router.push(item.link); };
            }
          }
        }
        seen.current = ids;
      } catch {
        /* offline — try again next tick */
      }
    }
    poll();
    const t = setInterval(poll, 60_000);
    return () => { stopped = true; clearInterval(t); };
  }, [router]);

  return (
    <div className="flex items-center gap-1">
      {canAsk && (
        <button
          className="btn btn-ghost btn-sm hidden md:inline-flex"
          onClick={async () => { await Notification.requestPermission(); setCanAsk(false); }}
          title="Get desktop alerts when a payment is coming up"
        >
          Enable alerts
        </button>
      )}
      <Link href="/notifications" className="btn btn-ghost btn-sm relative" aria-label={`Reminders, ${unread} unread`}>
        <Icon d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" className="size-5" />
        {unread > 0 && (
          <span className="tabular absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-bad px-1 text-[10px] font-semibold leading-4 text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
    </div>
  );
}

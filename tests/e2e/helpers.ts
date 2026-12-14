import { expect, type Browser, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

export const USERS = {
  owner: { email: "owner@ledgerly.test", name: "Grace Wanjiru" },
  admin: { email: "admin@ledgerly.test", name: "David Otieno" },
  member: { email: "member@ledgerly.test", name: "Brian Kamau" },
  viewer: { email: "viewer@ledgerly.test", name: "Ruth Achieng" },
  outsider: { email: "outsider@ledgerly.test", name: "Peter Mwangi" },
} as const;
export type Who = keyof typeof USERS;

/** A fresh browser context signed in as a dev user via the "Act as" page. */
export async function actAs(browser: Browser, who: Who, next?: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/dev-login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.locator("form", { has: page.locator(`input[value="${USERS[who].email}"]`) }).getByRole("button").click();
  await page.waitForURL((url) => !url.pathname.startsWith("/dev-login"));
  return page;
}

/** Switch the active workspace through the sidebar switcher. */
export async function switchTo(page: Page, workspaceName: string) {
  await page.goto("/dashboard");
  await page.locator("#workspaceId").selectOption({ label: workspaceName });
  await expect(page.getByRole("heading", { level: 1, name: workspaceName })).toBeVisible();
}

/** A Supabase client signed in as a dev user — talks to the API directly, bypassing the UI. */
export async function apiAs(who: Who) {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email: USERS[who].email, password: process.env.DEV_USER_PASSWORD! });
  if (error) throw error;
  return client;
}

/** Unique suffix so repeated runs against the shared dev database don't collide. */
export const runId = () => new Date().toISOString().slice(5, 16).replace(/[-T:]/g, "");

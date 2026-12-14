/**
 * Seed the development Supabase project with the dev-identity users and a
 * realistic demo workspace. Safe to run repeatedly.
 *
 *   npm run seed:dev
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
 * SUPABASE_SECRET_KEY and DEV_USER_PASSWORD in .env.local.
 * Refuses to run against a project with ALLOW_DEV_IDENTITY unset.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEV_USERS } from "../src/lib/dev-identity.ts";

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing ${k} in .env.local`);
  return v;
};

if (process.env.ALLOW_DEV_IDENTITY !== "true") {
  throw new Error("Refusing to seed: ALLOW_DEV_IDENTITY is not 'true'. Only seed development projects.");
}

const url = env("NEXT_PUBLIC_SUPABASE_URL");
const publishable = env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const password = env("DEV_USER_PASSWORD");
const admin = createClient(url, env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });

type DevRole = (typeof DEV_USERS)[number]["role"];
const TIMEZONE = "Africa/Nairobi";

async function ensureUsers(): Promise<Record<DevRole, string>> {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const ids = {} as Record<DevRole, string>;
  for (const u of DEV_USERS) {
    const existing = data.users.find((x) => x.email === u.email);
    if (existing) {
      const { error: e } = await admin.auth.admin.updateUserById(existing.id, { password });
      if (e) throw e;
      ids[u.role] = existing.id;
    } else {
      const { data: created, error: e } = await admin.auth.admin.createUser({
        email: u.email, password, email_confirm: true, user_metadata: { name: u.name },
      });
      if (e) throw e;
      ids[u.role] = created.user.id;
      console.log(`  created ${u.email}`);
    }
  }
  return ids;
}

/** A client signed in as a dev user, so RLS, triggers and auditing behave exactly as in the app. */
async function signedIn(role: DevRole): Promise<SupabaseClient> {
  const client = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = DEV_USERS.find((u) => u.role === role)!.email;
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

async function ensureWorkspace(client: SupabaseClient, userId: string, name: string, type: string, currency: string) {
  const { data, error } = await client
    .from("memberships")
    .select("workspace:workspaces!inner(id, name)")
    .eq("user_id", userId);
  if (error) throw error;
  const found = (data as unknown as { workspace: { id: string; name: string } }[]).find((m) => m.workspace.name === name);
  if (found) {
    // Workspaces seeded before timezones existed default to UTC.
    await client.from("workspaces").update({ timezone: TIMEZONE }).eq("id", found.workspace.id).eq("timezone", "UTC");
    return { id: found.workspace.id, created: false };
  }
  const { data: id, error: e } = await client.rpc("create_workspace", {
    p_name: name, p_type: type, p_currency: currency, p_timezone: TIMEZONE, p_fiscal_year_start: 1,
  });
  if (e) throw e;
  console.log(`  created workspace "${name}"`);
  return { id: id as string, created: true };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysFromNow = (n: number) => iso(new Date(Date.now() + n * 86_400_000));
const monthDay = (monthOffset: number, day: number) => {
  const d = new Date();
  return iso(new Date(d.getFullYear(), d.getMonth() + monthOffset, Math.min(day, 28), 12));
};

async function main() {
  console.log("Seeding dev users…");
  const ids = await ensureUsers();

  const owner = await signedIn("owner");
  const ws = await ensureWorkspace(owner, ids.owner, "Demo Household", "family", "KES");

  console.log("Adding members…");
  const roles: [DevRole, string][] = [["admin", "admin"], ["approver", "approver"], ["member", "member"], ["viewer", "viewer"]];
  const { error: mErr } = await admin
    .from("memberships")
    .upsert(roles.map(([r, role]) => ({ workspace_id: ws.id, user_id: ids[r], role })), { onConflict: "workspace_id,user_id", ignoreDuplicates: true });
  if (mErr) throw mErr;

  const outsider = await signedIn("outsider");
  await ensureWorkspace(outsider, ids.outsider, "Peter's expenses", "personal", "KES");

  const { count } = await admin.from("expenses").select("id", { count: "exact", head: true }).eq("workspace_id", ws.id);
  if ((count ?? 0) > 0) {
    console.log("Demo data already present — done.");
    return;
  }

  console.log("Adding demo data…");
  const { data: cats, error: cErr } = await owner.from("categories").select("id, name").eq("workspace_id", ws.id);
  if (cErr) throw cErr;
  const cat = (name: string) => cats!.find((c) => c.name === name)!.id;

  for (const [name, budget] of [["Groceries", 3000000], ["Transport", 800000], ["Utilities", 1200000]] as const) {
    const { error } = await owner.from("categories").update({ monthly_budget_minor: budget }).eq("id", cat(name));
    if (error) throw error;
  }

  const member = await signedIn("member");
  const expenses: [SupabaseClient, string, number, string, string, string][] = [
    // [who, payee, amount (minor units), category, date, method]
    [owner, "Naivas Supermarket", 1245000, "Groceries", monthDay(0, 2), "Mobile money"],
    [member, "Matatu fare — week 1", 120000, "Transport", monthDay(0, 3), "Cash"],
    [owner, "Kenya Power tokens", 450000, "Utilities", monthDay(0, 4), "Mobile money"],
    [member, "Carrefour", 865000, "Groceries", monthDay(0, 6), "Card"],
    [owner, "Nairobi Water", 180000, "Utilities", monthDay(0, 7), "Bank transfer"],
    [owner, "Naivas Supermarket", 1102000, "Groceries", monthDay(-1, 5), "Mobile money"],
    [member, "Uber", 95000, "Transport", monthDay(-1, 9), "Card"],
    [owner, "Kenya Power tokens", 500000, "Utilities", monthDay(-1, 12), "Mobile money"],
    [owner, "Quickmart", 742000, "Groceries", monthDay(-2, 14), "Card"],
  ];
  for (const [client, payee, amount, category, date, method] of expenses) {
    const { error } = await client.from("expenses").insert({
      workspace_id: ws.id, amount_minor: amount, currency: "KES", category_id: cat(category),
      occurred_on: date, payee, method,
    });
    if (error) throw error;
  }

  const bills = [
    { name: "Rent", amount_minor: 4500000, next_due_on: daysFromNow(3), recurrence: "monthly", category_id: cat("Housing"), payee: "Greenview Apartments", assignee_id: ids.owner },
    { name: "School fees — Term 1", amount_minor: 6800000, next_due_on: daysFromNow(20), recurrence: "quarterly", category_id: cat("School fees"), assignee_id: ids.member },
    { name: "Home internet", amount_minor: 350000, next_due_on: daysFromNow(-2), recurrence: "monthly", category_id: cat("Utilities"), payee: "Safaricom Home Fibre" },
  ];
  for (const b of bills) {
    const { error } = await owner.from("bills").insert({ ...b, workspace_id: ws.id, remind_days_before: 3 });
    if (error) throw error;
  }
  console.log("Done.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

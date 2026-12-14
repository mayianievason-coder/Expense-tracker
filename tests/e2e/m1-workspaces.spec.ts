/**
 * Milestone 1 gate — workspaces, members & roles — against the dev Supabase
 * project. Each run creates its own uniquely named workspaces and archives
 * them at the end, so runs don't collide or clutter the switcher.
 */
import { expect, test, type Page } from "@playwright/test";
import { actAs, apiAs, runId, switchTo, USERS } from "./helpers";

const id = runId();
const FAMILY = `Family ${id}`;
const ACME = `Acme Ltd ${id}`;
let owner: Page;
let acmeId = "";

test.describe.configure({ mode: "serial" });

async function createWorkspace(page: Page, name: string, typeLabel: string) {
  await page.goto("/workspaces/new");
  await page.getByText(typeLabel, { exact: true }).click();
  await page.fill("#name", name);
  await page.selectOption("#currency", "KES");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function addExpense(page: Page, payee: string, amount = "1500") {
  await page.goto("/transactions/new");
  await page.fill("#amount", amount);
  await page.fill("#payee", payee);
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByRole("heading", { level: 1, name: payee })).toBeVisible();
}

async function invite(page: Page, role: string): Promise<string> {
  await page.goto("/members");
  await page.selectOption("#role", role);
  await page.getByRole("button", { name: "Create invite link" }).click();
  await expect(page.getByText(/Invite link for a new/)).toBeVisible();
  return (await page.locator("code").first().textContent())!.trim();
}

test.beforeAll(async ({ browser }) => {
  owner = await actAs(browser, "owner");
});

test("1. one person, two separate workspaces", async () => {
  await createWorkspace(owner, FAMILY, "Family / household");
  await createWorkspace(owner, ACME, "Business");

  const options = await owner.locator("#workspaceId option").allTextContents();
  expect(options).toEqual(expect.arrayContaining([FAMILY, ACME]));

  // A new workspace starts empty…
  await owner.goto("/transactions");
  await expect(owner.getByText("No expenses yet")).toBeVisible();

  // …and data recorded in one never shows in the other.
  await switchTo(owner, FAMILY);
  await addExpense(owner, `Family shopping ${id}`);
  await switchTo(owner, ACME);
  await owner.goto("/transactions");
  await expect(owner.getByText(`Family shopping ${id}`)).toHaveCount(0);
  await expect(owner.getByText("No expenses yet")).toBeVisible();

  acmeId = (await owner.locator("#workspaceId").inputValue())!;
  await addExpense(owner, `Acme office supplies ${id}`);
});

test("2. a viewer joins by invite and sees data but no add/edit controls", async ({ browser }) => {
  await switchTo(owner, ACME);
  const link = await invite(owner, "viewer");

  const viewer = await actAs(browser, "viewer", link);
  await expect(viewer.getByText(`You'll join as Viewer`)).toBeVisible();
  await viewer.getByRole("button", { name: "Join workspace" }).click();
  await viewer.waitForURL("**/dashboard");
  await switchTo(viewer, ACME);

  await viewer.goto("/transactions");
  await expect(viewer.getByText(`Acme office supplies ${id}`)).toBeVisible();
  await expect(viewer.getByRole("link", { name: /Add expense/ })).toHaveCount(0); // header and page

  await viewer.getByRole("link", { name: `Acme office supplies ${id}` }).click();
  await expect(viewer.getByText("History · 1 version")).toBeVisible();
  await expect(viewer.getByText("Correct this record", { exact: true })).toHaveCount(0);
  await expect(viewer.getByText("Void this expense")).toHaveCount(0);

  await viewer.goto("/bills");
  await expect(viewer.getByText("+ Schedule a payment")).toHaveCount(0);
  await expect(viewer.getByRole("button", { name: "Mark paid" })).toHaveCount(0);

  await viewer.goto("/categories");
  await expect(viewer.getByRole("button", { name: "Add category" })).toHaveCount(0);

  await viewer.goto("/members");
  await expect(viewer.getByRole("button", { name: "Create invite link" })).toHaveCount(0);
  await expect(viewer.getByRole("button", { name: "Remove" })).toHaveCount(0);
});

test("3. the viewer is refused by the database, not just hidden in the UI", async () => {
  const api = await apiAs("viewer");
  const { error } = await api.from("expenses").insert({
    workspace_id: acmeId, amount_minor: 100, currency: "KES", occurred_on: "2026-12-14", payee: "Sneaky", method: "Cash",
  });
  expect(error?.code).toBe("42501");
  expect(error?.message).toMatch(/row-level security/);

  // Reading is allowed.
  const { data } = await api.from("expenses").select("payee").eq("workspace_id", acmeId);
  expect(data?.map((e) => e.payee)).toContain(`Acme office supplies ${id}`);
});

test("4. removing a member keeps their name on the history", async ({ browser }) => {
  await switchTo(owner, ACME);
  const link = await invite(owner, "member");
  const member = await actAs(browser, "member", link);
  await member.getByRole("button", { name: "Join workspace" }).click();
  await member.waitForURL("**/dashboard");
  await switchTo(member, ACME);
  await addExpense(member, `Taxi to client ${id}`, "800");

  await owner.goto("/members");
  await owner.locator("li", { hasText: USERS.member.name }).getByRole("button", { name: "Remove" }).click();
  await expect(owner.locator("li", { hasText: USERS.member.name })).toHaveCount(0);

  await owner.goto("/transactions");
  await expect(owner.locator("tr", { hasText: `Taxi to client ${id}` })).toContainText(USERS.member.name);

  await owner.goto("/activity?type=memberships");
  await expect(owner.getByText(`removed ${USERS.member.name} from the workspace`)).toBeVisible();
  await expect(owner.getByText(`joined as member`)).toBeVisible();

  // The removed member can no longer open the workspace.
  await member.goto("/dashboard");
  expect(await member.locator("#workspaceId option").allTextContents()).not.toContain(ACME);
});

test("5. settings: timezone and financial year are saved and logged", async () => {
  await switchTo(owner, ACME);
  await owner.goto("/settings");
  await owner.selectOption("#timezone", "America/New_York");
  await owner.selectOption("#fiscal_year_start", "7");
  await owner.getByRole("button", { name: "Save settings" }).click();
  await expect(owner.getByText("Settings saved.")).toBeVisible();
  await owner.reload();
  await expect(owner.locator("#timezone")).toHaveValue("America/New_York");
  await expect(owner.locator("#fiscal_year_start")).toHaveValue("7");
  await owner.goto("/activity?type=workspaces");
  await expect(owner.getByText(/timezone .* → America\/New_York/)).toBeVisible();
});

test("6. archive makes a workspace read-only and hidden; the owner can restore it", async () => {
  await switchTo(owner, FAMILY);
  await owner.goto("/settings");
  await owner.getByRole("button", { name: `Archive ${FAMILY}` }).click();
  await owner.waitForURL("**/dashboard");
  expect(await owner.locator("#workspaceId option").allTextContents()).not.toContain(FAMILY);

  await owner.goto("/settings");
  const row = owner.locator("li", { hasText: FAMILY });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Restore" }).click();
  await expect(owner.getByRole("heading", { level: 1, name: FAMILY })).toBeVisible();
});

test.afterAll(async () => {
  // Clean up: archive both test workspaces (history is permanent, so archive is the only "delete").
  const api = await apiAs("owner");
  const { data } = await api.from("workspaces").select("id").in("name", [FAMILY, ACME]);
  for (const w of data ?? []) await api.rpc("set_workspace_archived", { p_ws: w.id, p_archived: true });
});

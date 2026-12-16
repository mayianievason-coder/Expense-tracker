/**
 * Milestone 2 gate — expenses, payment methods, currencies, archive — against
 * the dev Supabase project. Runs in its own workspace, archived at the end.
 */
import { expect, test, type Page } from "@playwright/test";
import { actAs, apiAs, runId } from "./helpers";

const id = runId();
const WS = `M2 Test ${id}`;
let owner: Page;
let expenseUrl = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  owner = await actAs(browser, "owner");
  await owner.goto("/workspaces/new");
  await owner.getByText("Family / household", { exact: true }).click();
  await owner.fill("#name", WS);
  await owner.selectOption("#currency", "KES");
  await owner.getByRole("button", { name: "Create workspace" }).click();
  await expect(owner.getByRole("heading", { level: 1, name: WS })).toBeVisible();
});

test("1. a USD expense in a KES workspace shows both amounts; totals use KES", async () => {
  await owner.goto("/transactions/new");
  await owner.fill("#amount", "20");
  await owner.selectOption("#currency", "USD");
  await owner.fill("#fx_rate", "129.45");
  await expect(owner.getByText(/= KES\s?2,589\.00/)).toBeVisible(); // live preview
  await owner.fill("#payee", `Netflix ${id}`);
  await owner.getByRole("button", { name: "Save expense" }).click();
  await expect(owner.getByRole("heading", { level: 1, name: `Netflix ${id}` })).toBeVisible();
  expenseUrl = owner.url();
  await expect(owner.getByText(/= KES\s?2,589\.00 at 129\.45 KES\/USD/)).toBeVisible();

  await owner.goto("/transactions");
  const row = owner.locator("tr", { hasText: `Netflix ${id}` });
  await expect(row).toContainText(/US\$20\.00|\$20\.00/);
  await expect(row).toContainText(/= KES\s?2,589\.00/);
  await expect(owner.getByText(/Total\s*KES\s?2,589\.00/)).toBeVisible();

  await owner.goto("/dashboard");
  await expect(owner.getByText(/KES\s?2,589\.00/).first()).toBeVisible();
});

test("2. an edit needs a reason, and the timeline shows old → new, who and why", async () => {
  await owner.goto(expenseUrl);
  await owner.locator("summary", { hasText: "Correct this record" }).click();
  await owner.fill("#amount", "25");
  await owner.getByRole("button", { name: "Save changes" }).click();
  // The reason field is required: the browser blocks the submit, nothing changes.
  await expect(owner.locator("#reason")).toHaveJSProperty("validity.valueMissing", true);
  await owner.fill("#reason", "Plan price went up");
  await owner.getByRole("button", { name: "Save changes" }).click();
  await expect(owner.getByText("The previous version is kept")).toBeVisible();
  await owner.reload();
  await expect(owner.getByText("History · 2 versions")).toBeVisible();
  await expect(owner.getByText(/Amount: (US)?\$20\.00 → (US)?\$25\.00/)).toBeVisible();
  await expect(owner.getByText("“Plan price went up”")).toBeVisible();
  await expect(owner.locator("li", { hasText: "Plan price went up" })).toContainText("Grace Wanjiru");
});

test("3. archive removes it from totals; it's under Show archived and can be restored (4 versions)", async () => {
  await owner.goto(expenseUrl);
  await owner.locator("summary", { hasText: "Archive this expense" }).click();
  await owner.fill("#reason-active", "Cancelled the subscription");
  await owner.getByRole("button", { name: "Archive expense" }).click();
  await expect(owner.getByText(/^Archived\. It no longer counts/)).toBeVisible();

  await owner.goto("/transactions");
  await expect(owner.getByText(`Netflix ${id}`)).toHaveCount(0);
  await expect(owner.getByText("0 active expenses")).toBeVisible();
  await owner.getByRole("link", { name: "Show archived" }).click();
  const row = owner.locator("tr", { hasText: `Netflix ${id}` });
  await expect(row).toContainText("Archived");

  await row.getByRole("link", { name: `Netflix ${id}` }).click();
  await owner.locator("summary", { hasText: "Restore this expense" }).click();
  await owner.fill("#reason-voided", "Re-subscribed");
  await owner.getByRole("button", { name: "Restore expense" }).click();
  await expect(owner.getByText("Restored. It counts toward totals again.")).toBeVisible();
  await owner.reload();
  await expect(owner.getByText("History · 4 versions")).toBeVisible();
  for (const label of ["Created", "Edited", "Archived", "Restored"]) {
    await expect(owner.locator("li").getByText(label, { exact: true }).first()).toBeVisible();
  }
});

test("4. quick add fills the form; a likely duplicate asks before saving", async () => {
  const add = async () => {
    await owner.goto("/transactions/new");
    await owner.fill("#quick-add", `1200 team lunch ${id} mpesa #team`);
    await owner.getByRole("button", { name: "Fill in" }).click();
    await expect(owner.locator("#amount")).toHaveValue("1200");
    await expect(owner.locator("#payee")).toHaveValue(`Team lunch ${id}`);
    await expect(owner.locator("#method")).toHaveValue("Mobile money");
    await expect(owner.locator("#tags")).toHaveValue("#team");
    await owner.getByRole("button", { name: "Save expense" }).click();
  };
  await add();
  await expect(owner.getByRole("heading", { level: 1, name: `Team lunch ${id}` })).toBeVisible();

  await add(); // same amount, payee and date
  await expect(owner.getByText("This looks like it may already be recorded")).toBeVisible();
  await owner.getByRole("button", { name: /Save anyway/ }).click();
  await expect(owner.getByRole("heading", { level: 1, name: `Team lunch ${id}` })).toBeVisible();
});

test("5. custom payment methods; currency locked once expenses exist", async () => {
  await owner.goto("/settings");
  await expect(owner.getByText("Fixed: this workspace has expenses")).toBeVisible();
  await owner.fill("#method-name", `M-Pesa Till ${id}`);
  await owner.getByRole("button", { name: "Add", exact: true }).click();
  await expect(owner.getByText(`Added “M-Pesa Till ${id}”`)).toBeVisible();

  await owner.goto("/transactions/new");
  await expect(owner.locator("#method option", { hasText: `M-Pesa Till ${id}` })).toHaveCount(1);
});

test("6. tag filter and saved views", async () => {
  await owner.goto("/transactions?tag=team");
  await expect(owner.getByText("2 active expenses matching filters")).toBeVisible();
  await owner.fill("#view-name", "Team spending");
  await owner.getByRole("button", { name: "Save view" }).click();
  await owner.goto("/transactions");
  await owner.getByRole("link", { name: "Team spending" }).click();
  await expect(owner.getByText("2 active expenses matching filters")).toBeVisible();
});

test("7. paging after a cursor keeps the search filter (two or= filters are ANDed)", async () => {
  const api = await apiAs("owner");
  const { data: ws } = await api.from("workspaces").select("id").eq("name", WS).single();
  const [first] = (await api.from("expenses").select("occurred_on, created_at, id").eq("workspace_id", ws!.id)
    .order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).order("id", { ascending: false })
    .limit(1)).data!;
  const t = `"${first.created_at}"`;
  const { data, error } = await api.from("expenses").select("payee").eq("workspace_id", ws!.id)
    .or(`payee.ilike.*Netflix*,notes.ilike.*Netflix*`)
    .or(`occurred_on.lt.${first.occurred_on},and(occurred_on.eq.${first.occurred_on},created_at.lt.${t}),and(occurred_on.eq.${first.occurred_on},created_at.eq.${t},id.lt.${first.id})`);
  expect(error).toBeNull();
  // Only Netflix rows may come back — never the lunches, which match the cursor but not the search.
  expect(data!.every((r) => r.payee.startsWith("Netflix"))).toBe(true);
});

test.afterAll(async () => {
  const api = await apiAs("owner");
  const { data } = await api.from("workspaces").select("id").eq("name", WS);
  for (const w of data ?? []) await api.rpc("set_workspace_archived", { p_ws: w.id, p_archived: true });
});


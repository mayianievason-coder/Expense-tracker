# Ledgerly — Milestone Tracker & Path to Production

Target stack: **Next.js (App Router) on Vercel + Supabase** (Postgres, Storage, Realtime, Auth).
Rule for the whole plan: **features first, sign-in/sign-up last.** Until Milestone 14, a dev-only "Act as" switcher signs the app in as seeded test users so every feature can be built and tested with real roles and real row-level security, without any account screens.

Update the status column as you go: `Not started` → `In progress` → `In test` → `Done`.
A milestone is **Done** only when every item in its **Test gate** passes. Do not start the next milestone before that.

> **⚠ Launch reminder — "Act as" is ON in Production until go-live.**
> Decided 14 Dec 2026: the dev "Act as" sign-in runs on the production site while the whole site is behind Vercel login. The build refuses to deploy if the site is publicly reachable, but before launch you must:
> 1. Delete `ALLOW_DEV_IDENTITY` and `DEV_USER_PASSWORD` from the Vercel **Production** environment.
> 2. Delete the six `@ledgerly.test` users from the production Supabase project (or never seed it).
> 3. Only then turn Vercel login protection off for production.
>
> This is also step 1 of [Stage C — Go-live](#stage-c--go-live-after-milestone-14).

---

## Status board

| # | Milestone | Covers brief items | Status |
|---|-----------|--------------------|--------|
| 0 | Foundation: Supabase + Vercel, dev identity, test harness, design rules | — | Done — deployed to Vercel on Supabase; 18/18 browser checks |
| 1 | Workspaces, members & roles | 1, 2 | Done — 175 automated + 6 browser tests; manual walkthrough passed 15 Dec 2026 |
| 2 | Expenses, payment methods, currencies & audit trail | 7, 9 | In test — 259 automated + 13 browser tests pass; manual walkthrough pending |
| 3 | Categories, tags & budgets | 5 | Prototype exists — port + extend |
| 4 | Receipts & attachments | 4 | Not started |
| 5 | Approval workflow & comments | 3 | Not started |
| 6 | Reimbursements | 11 | Not started |
| 7 | Shared & split expenses, settle up | 10 | Not started |
| 8 | Income, funding & balances | 12 | Not started |
| 9 | Recurring expenses & multi-channel reminders | 6 | Prototype exists (in-app only) — port + extend |
| 10 | Reports & exports | 8 | Partial (dashboard, CSV) — extend |
| 11 | Mobile, accessibility & offline | 14 | Partial (responsive) — extend |
| 12 | Smart features (OCR, auto-categorize, insights) | 4 (OCR) + market | Not started |
| 13 | Security, privacy, backups & operations hardening | 13 (non-login parts) | Not started |
| 14 | **Accounts & user authentication** (final milestone, then go-live) | 13 (login, 2FA) | Prototype exists (custom) — replace with Supabase Auth |

The current repo is a working prototype on local SQLite with custom auth. Milestone 0 moves it to Supabase. Features marked "Prototype exists" get ported, not rewritten from scratch.

---

## Part 1 — Feature roadmap, with market-inspired additions

The 14 items from the brief are **Core**. Features marked **Market** come from what leading products do well; the right-hand column names the kind of product that popularized each idea. **Later** means after launch.

| Area | Feature | Tier | Inspired by |
|------|---------|------|-------------|
| Capture | Quick-add in one line ("1200 lunch mpesa") parsed into amount, payee and method | Market | Personal finance apps with natural-language entry |
| Capture | Email-in receipts: forward a receipt to a workspace address and it becomes a draft expense | Market, Later | Corporate expense tools (receipt-forwarding addresses) |
| Capture | Import mobile-money and bank statements (CSV/PDF) with duplicate detection | Market | Budgeting apps with statement import |
| Capture | Duplicate warning (same amount, payee and date ±2 days) | Market | Corporate expense tools |
| Control | Spending policies: per-category limits, receipt required above X, weekend/after-hours flags | Market | Corporate card platforms |
| Control | Multi-level approvals by amount (e.g. above 50,000 needs two approvers) | Market | Corporate expense tools |
| Control | Two-person rule: archiving or editing an approved expense needs a second admin | Market | Finance controls in audit-heavy tools |
| Control | Petty-cash / cash-advance float per member, reconciled against expenses | Market | Organization expense tools |
| Organize | Projects, cost centers or grants (restricted funds for NGOs and churches) | Market | Nonprofit accounting tools |
| Organize | Saved filters and global search across expenses, notes and receipts (OCR text) | Market | Most mature finance apps |
| Budget | Rollover budgets (unspent amounts carry over) and savings goals | Market | Envelope / zero-based budgeting apps |
| Split | Split by equal, exact, percent or shares; "simplify debts"; settle-up history | Market | Group expense-splitting apps |
| Insight | Monthly digest email and anomaly alerts ("Transport is 2.4× your usual") | Market | Personal finance apps |
| Transparency | Read-only public transparency page for organizations, showing totals per category (optional, off by default) | Market, Later | Open-budget initiatives |
| Integrate | Export to accounting tools (QuickBooks / Xero / Zoho Books CSV formats), then direct sync | Market, Later | Corporate expense tools |
| Comfort | Dark mode, keyboard shortcuts, a ⌘K command palette | Market | Modern productivity apps |
| Comfort | Comments and @mentions on any expense | Market | Collaboration tools |

---

## Part 2 — Milestones

Every milestone below has the same five parts:

1. **Goal**: what a user can do when it ships.
2. **Build checklist**: tick items as they merge.
3. **Supabase / Vercel notes**: platform specifics.
4. **Test gate**: automated checks plus a manual walkthrough with expected results.
5. **Anti-slop review**: see Part 4. Run it on every milestone.

Shared commands (added in Milestone 0):

```bash
npm run lint && npm run typecheck   # static checks
npm run test                        # unit tests (Vitest)
npx supabase test db                # database tests (pgTAP): RLS, triggers, functions
npm run e2e                         # browser tests (Playwright) against local or a preview URL
```

---

### Milestone 0 — Foundation

**Goal:** The prototype runs on a local Supabase stack and deploys to protected Vercel previews. You can switch between seeded users with no login screen.

**Build checklist**
- [x] Push the repo to GitHub, import it into Vercel, and enable **Deployment Protection** (done for all deployments until launch)
- [x] Connect Supabase to Vercel: add the project keys as Vercel environment variables (the project lives in a separate Supabase account, so this is done by hand rather than through the Marketplace integration)
- [x] `npx supabase init`; all schema in `supabase/migrations/*.sql`. **Changed:** no Docker on this machine, so development uses a hosted Supabase project and database tests run in PGlite (in-process Postgres) instead of `supabase start` + pgTAP
- [x] One Supabase project for development and previews now; the production project (Pro plan) is created at go-live
- [x] Seed script (`npm run seed:dev`) creates the six test users through the Admin API plus a demo household
- [x] **Dev identity switcher:** a dev-only "Act as" menu. It calls `signInWithPassword` server-side for a seeded user, so sessions and RLS are real from day one
  - [x] Enabled only when `ALLOW_DEV_IDENTITY=true`; the build **fails** if that flag is set in Production
- [x] Data access through `@supabase/ssr`: one server client per request using the user's session. Keep the service-role key server-only and use it only for scheduled jobs and admin tasks
- [x] Port the schema from `src/lib/db.ts` to Postgres migrations
  - [x] Store money as `bigint` minor units with a currency code
  - [x] Use `timestamptz` for event times and `date` for calendar dates
- [x] Remove `node:sqlite` and the custom auth code (`src/lib/auth.ts`, sessions table)
- [x] Vitest (unit + PGlite database tests) and a GitHub Actions workflow running lint, typecheck, tests and build on every PR. Playwright e2e is added once the app runs against Supabase
- [x] Design tokens and UI rules documented in `DESIGN.md` (see Part 4)

**Supabase / Vercel notes**
- Turn RLS on for **every** table in the migration that creates it, with no exceptions. Write the policies right away; don't plan to "add them later".
- Write membership checks once as SQL functions: `is_member(ws uuid)` and `has_role(ws uuid, roles text[])`. Mark them `security definer`, `stable`, and set `search_path` explicitly.

**Test gate**
- Automated
  - [ ] CI is green on a PR that only changes a README line (proves the pipeline works)
  - [ ] pgTAP: a test that fails if any `public` table has RLS disabled
  - [ ] pgTAP: anonymous requests get zero rows from every table
- Manual
  1. Run `npx supabase start`, then `npm run dev`. The app loads and the "Act as" menu lists the six seeded users.
  2. Act as `owner@test`. You see their workspace. Switch to `outsider@test`: you see nothing of the owner's.
  3. Open a PR. Vercel posts a preview URL, and opening it in a private window asks for Vercel login (protection works).
  4. Set `ALLOW_DEV_IDENTITY=true` for Production in Vercel and trigger a build. **The build fails.** Remove the variable.

---

### Milestone 1 — Workspaces, members & roles (brief 1, 2)

**Goal:** One person belongs to several workspaces (personal, family, employer). They switch between them, and each has its own members, settings and data. Five roles control who can do what.

**Build checklist**
- [x] Workspace types: personal, family, business, organization. Each has a name, default currency, timezone and fiscal-year start
- [x] Workspace switcher remembers the last workspace used; reminder links deep-link into the right workspace
- [x] Roles, with the permission matrix defined once in code and once in SQL policies:
  - [x] **Owner**: everything, including transferring ownership. "Delete" is **archive**: the workspace becomes read-only and hidden, its history stays, and the owner can restore it
  - [x] **Admin**: manage members, categories, budgets and bills; edit any expense
  - [x] **Approver**: review, approve and reject expenses (behavior arrives in M5)
  - [x] **Member**: add expenses and edit their own drafts; view shared data
  - [x] **Viewer**: read-only (auditors, board members)
- [x] Members page: change role, remove member (their history stays); never fewer than one owner
- [x] Invites stored as records (role, expiry, revoke). Accept them as a seeded user; email delivery comes in M9/M14
- [x] Workspace settings page

**Test gate**
- Automated
  - [x] Database matrix (`tests/db/table-matrix.test.ts`): every table × every role × select/insert/update/delete checked against a written spec (40 cells). Runs in PGlite instead of pgTAP
  - [x] Removing the last owner fails; demoting yourself as the last owner fails (`tests/db/security.test.ts`)
  - [x] Unit: the permission matrix in TypeScript matches the SQL helper for all role/permission pairs
  - [x] E2E (`tests/e2e/m1-workspaces.spec.ts`, `npm run e2e`): owner creates two workspaces and switches; data stays separate. Also automates manual steps 2–4 below, plus timezone settings and archive/restore
- Manual — **passed on the live deployment, 15 Dec 2026**
  1. As `owner@test`, create "Family" and "Acme Ltd". The switcher shows both, and each dashboard is empty and separate.
  2. Invite `viewer@test` as Viewer. As the viewer, accept: you see data, and there are no add/edit buttons anywhere.
  3. As `viewer@test`, call the API directly (browser devtools → `fetch` a server action, or the Supabase client with the viewer session) to insert an expense. It is **rejected by RLS**, not just hidden in the UI.
  4. Remove a member, then check the Activity log: the removal is logged, and their old expenses still show their name.

---

### Milestone 2 — Expenses, payment methods, currencies & audit trail (brief 7, 9)

**Goal:** Recording spending is fast. Every create, edit, archive and approval is permanently traceable, and nothing is ever erased.

**Build checklist**
- [x] Expense fields: amount, currency, date, payee, category, tags, payment method, notes. Attachments come in M4. **Changed:** project/cost center moves to M8 (funds); tags cover it until then
- [x] Payment methods: Cash, Card, Bank transfer, Mobile money, Cheque, Other. Workspaces can add their own (e.g. "M-Pesa Till", "Equity card ••42")
- [x] **Multi-currency:** the workspace has a default currency (fixed once it has expenses); each expense can use another currency with an exchange rate **typed by the person recording it** (no external rate service — decided 16 Dec 2026). Totals, budgets and the dashboard use the converted amount
- [x] **Audit trail in the database (triggers), so no code path can skip it:**
  - [x] `expense_versions`: a full snapshot of every version, with editor, time and reason
  - [x] `audit_log`: append-only; `UPDATE`/`DELETE` revoked and blocked by trigger
  - [x] "Delete" is **archive**: the record stays, is hidden by default, can be restored, and the reason is required
- [x] Expense detail page shows a version timeline with field-level diffs (port from the prototype)
- [x] Quick-add one-liner (Market) and duplicate warning (Market)
- [x] Fast list: filters, saved filters, search, pagination (keyset, not offset)

**Supabase / Vercel notes**
- **Changed:** `supabase gen types` needs Docker or a linked project; types stay hand-written, and the database tests (PGlite) catch schema mismatches instead.
- Index `(workspace_id, occurred_on desc)` and `(workspace_id, category_id)`.

**Test gate**
- Automated
  - [x] Database (PGlite): direct `DELETE` on expenses, versions or audit_log fails for **every** role, including owner and service role
  - [x] Database (PGlite): an `UPDATE` without a new version row is impossible (the trigger writes it)
  - [x] Unit: money parsing and formatting across KES, USD, JPY (0 decimals) and BHD (3 decimals); FX conversion rounding
  - [x] Unit: quick-add parser covers 20+ real phrasings, with a table-driven test
  - [x] E2E (`tests/e2e/m2-expenses.spec.ts`): create → edit (with reason) → archive → restore = 4 versions; also USD-in-KES, quick add, duplicate warning, custom payment method, currency lock, saved views, keyset paging
- Manual
  1. Add an expense in USD in a KES workspace. The list shows both amounts, and the dashboard total uses KES at the stored rate.
  2. Edit the amount. The reason field is required, and the timeline shows the old value, new value, who changed it and when.
  3. Archive it. It disappears from totals but appears under "Show archived", where it can be restored.
  4. Open the Supabase SQL editor and try `delete from expenses where ...`. It fails with "permanent" in the error.

---

### Milestone 3 — Categories, tags & budgets (brief 5)

**Goal:** Spending is organized, and people are warned **before** they overspend.

**Build checklist**
- [ ] Categories with sensible defaults per workspace type; archive instead of delete
- [ ] Free-form tags (e.g. `#trip-mombasa`, `#q3-event`) with tag filters
- [ ] Budgets per category **and** per period (monthly, quarterly, yearly, custom range), with optional rollover (Market)
- [ ] Alerts at configurable thresholds (default 80% and 100%), delivered in-app now and by email in M9
- [ ] Budget vs actual view, plus a burn-rate projection ("at this pace you'll hit 112%")

**Test gate**
- Automated
  - [ ] Unit: period boundaries (month-end, quarter-end, leap year, fiscal year starting in July); rollover math
  - [ ] pgTAP: only Admin/Owner can create or change budgets
  - [ ] E2E: crossing 80% creates exactly one alert; crossing 100% creates exactly one more (no duplicates on refresh)
- Manual
  1. Set a 10,000 Transport budget. Add 8,500: an 80% warning appears for every member. Add 2,000: an over-budget alert appears, and the dashboard shows a red bar **plus** text "Over budget" (never colour alone).
  2. Set a quarterly budget in a workspace whose fiscal year starts in July. The quarter shown is Jul–Sep, not Jan–Mar.

---

### Milestone 4 — Receipts & attachments (brief 4)

**Goal:** Every expense can carry proof: photos or PDFs of receipts and invoices.

**Build checklist**
- [ ] Upload from camera (mobile) or file; several files per expense
- [ ] Client-side image compression before upload; limits of 10 MB per file and `image/*` or `application/pdf` only
- [ ] Private **Supabase Storage** bucket `receipts`, with paths `{workspace_id}/{expense_id}/{uuid}.{ext}`
- [ ] Storage RLS: only members of that workspace can read; only people allowed to edit the expense can upload
- [ ] Viewing uses short-lived **signed URLs**; nothing is public
- [ ] Attachments are versioned with the expense: removing a receipt archives it and keeps it in the audit trail
- [ ] Policy: "receipt required above X" (Market). The expense is flagged if missing

**Test gate**
- Automated
  - [ ] pgTAP / storage tests: `outsider@test` cannot read or list another workspace's files; a viewer cannot upload
  - [ ] E2E: upload a JPG and a PDF; both preview; the signed URL stops working after expiry
  - [ ] Upload a 30 MB file and an `.exe` renamed to `.jpg`: both rejected (size limit, and type checked on the server, not just by extension)
- Manual
  1. On a phone, add an expense and tap "Add receipt". The camera opens, and the photo uploads small (check the size in the Storage dashboard).
  2. Copy a receipt's URL, sign out of the dev identity, and open it in a private window. It fails.

---

### Milestone 5 — Approval workflow & comments (brief 3)

**Goal:** Companies and institutions get sign-off. An expense moves **Draft → Pending → Approved / Rejected → Paid / Reimbursed**, with comments at every step.

**Build checklist**
- [ ] Per-workspace switch: approvals on or off (off by default for personal and family)
- [ ] State machine enforced **in the database** by a `transition_expense(id, to_state, comment)` function: only legal transitions, only allowed roles, and the submitter can never approve their own expense
- [ ] Multi-level approval by amount threshold (Market)
- [ ] Approver inbox with bulk approve and a required comment on reject
- [ ] Comments and @mentions on expenses (Market); mentions create notifications
- [ ] Approved expenses are locked. Changing one reopens it to Pending and logs it (two-person rule, Market)

**Test gate**
- Automated
  - [ ] pgTAP: every illegal transition fails (e.g. Draft → Paid, Rejected → Paid); self-approval fails; a Member calling approve fails
  - [ ] Unit: threshold routing (49,999 → 1 approver; 50,000 → 2)
  - [ ] E2E: member submits, approver rejects with a comment, member edits and resubmits, approver approves, admin marks paid. The audit log shows all 5 steps in order
- Manual
  1. Act as `member@test` and submit a 60,000 expense. It shows "Pending (0 of 2 approvals)".
  2. Act as `approver@test` and approve: "1 of 2". Act as `admin@test` and approve: "Approved".
  3. As the member, try to edit the approved expense. It warns that editing reopens approval.

---

### Milestone 6 — Reimbursements (brief 11)

**Goal:** Someone who paid out of pocket claims the money back and always knows where their claim stands.

**Build checklist**
- [ ] "I paid personally" flag on an expense → creates a reimbursement claim
- [ ] Claims can bundle several expenses (an expense report)
- [ ] Status: Submitted → Approved → Paid, with payout method and reference (e.g. a mobile-money transaction code)
- [ ] A "My claims" page for each member; an admin view of what is owed to whom
- [ ] Notifications on each status change

**Test gate**
- Automated
  - [ ] pgTAP: only the claimant sees their draft claim; admins see submitted claims; viewers see totals only if workspace settings allow
  - [ ] E2E: claim with 3 expenses, approve, mark paid with reference; the claimant sees "Paid" and the reference
- Manual
  1. As a member, file a claim for two expenses. The admin's "Owed to members" shows the exact total.
  2. Mark it paid. The member gets a notification, and the claim is now read-only.

---

### Milestone 7 — Shared & split expenses, settle up (brief 10)

**Goal:** Families and groups see who paid, who owes whom, and how to settle up.

**Build checklist**
- [ ] Split an expense equally, by exact amounts, by percent or by shares (Market)
- [ ] Balances per member pair, plus a "simplify debts" option that gives the minimum number of transfers (Market)
- [ ] Record a settlement (with method and reference); settlements go into the audit trail
- [ ] Group view: "You owe Bob 1,200 · Alice owes you 3,400"

**Test gate**
- Automated
  - [ ] Unit (most important here): split rounding never loses or invents a cent. Property test: for random amounts and splits, the parts always sum exactly to the total
  - [ ] Unit: simplify-debts on known cases (3 people circular → 0 transfers; 4 people → ≤3 transfers)
  - [ ] E2E: 3 members, 4 split expenses, simplify, settle; all balances reach 0
- Manual
  1. Split 1,000 three ways. The parts are 333.34 / 333.33 / 333.33 and the remainder rule is shown in the UI.
  2. Record settlements until the group view says "All settled up".

---

### Milestone 8 — Income, funding & balances (brief 12)

**Goal:** Money coming in (salary, allocations, contributions, donations) is tracked, so the app shows a real balance, not just spending.

**Build checklist**
- [ ] Income entries with source, contributor and the same audit trail as expenses
- [ ] Accounts / funds (e.g. "Household pot", "Grant A – restricted") with opening balances
- [ ] Balance = opening + income − expenses, per fund and per workspace; cash-flow chart
- [ ] Contributions per member (family pots, chamas / savings groups, church giving)

**Test gate**
- Automated
  - [ ] pgTAP: balance view matches a hand-computed fixture exactly
  - [ ] Unit: restricted-fund rule — an expense tagged to Grant A can't exceed Grant A's balance unless an admin overrides it (and the override is logged)
- Manual
  1. Add a 50,000 opening balance and 20,000 income, then spend 30,000. Dashboard balance = 40,000.
  2. Archive the income entry. Balance = 20,000, and the archive appears in the audit log.

---

### Milestone 9 — Recurring expenses & multi-channel reminders (brief 6)

**Goal:** Rent, school fees, subscriptions and loan repayments never sneak up on anyone.

**Build checklist**
- [ ] Recurring rules: weekly, monthly (incl. "last day of month"), quarterly, yearly, custom interval; end date or count
- [ ] Reminder schedule per bill: e.g. 3 days before, on the due date, when overdue (then every N days)
- [ ] Channels per user preference:
  - [ ] **In-app**, live via **Supabase Realtime** (replaces the prototype's 60-second polling)
  - [ ] **Email**, through a Vercel Marketplace email provider (e.g. Resend) on your own domain
  - [ ] **SMS / WhatsApp**, through an SMS/WhatsApp provider that covers your users' countries
- [ ] Quiet hours, plus per-user timezone so "9 am" means the user's 9 am
- [ ] "Mark paid" creates the expense and rolls to the next due date (port from the prototype)
- [ ] Weekly / monthly digest email (Market)

**Supabase / Vercel notes**
- Run reminders from **Vercel Schedules** (the replacement for legacy Cron Jobs; see https://vercel.com/docs/schedules), calling a protected route every 15 minutes. Supabase `pg_cron` is an alternative if you'd rather keep scheduling in the database.
- Each send writes a `notification_deliveries` row with a unique key (`bill, due date, stage, user, channel`). Retries can never double-send.

**Test gate**
- Automated
  - [ ] Unit: next-occurrence math (31 Jan + monthly = 28/29 Feb; "last day" rule; DST-free date handling)
  - [ ] Integration: run the reminder job twice for the same time; exactly one delivery per user per channel
  - [ ] Integration: email provider in test mode receives the message with the correct deep link
- Manual
  1. Create a bill due tomorrow with a 1-day reminder. Trigger the schedule manually from the Vercel dashboard. The in-app badge updates **without a refresh**, and the email arrives.
  2. Set quiet hours covering now and trigger again. Nothing is sent until quiet hours end.
  3. Mark it paid. The bill moves to next month, and stale reminders disappear.

---

### Milestone 10 — Reports & exports (brief 8)

**Goal:** Accountants, boards and tax filings get exactly what they need.

**Build checklist**
- [ ] Reports: by category, member, period, tag, project/fund, payment method; budget vs actual; income vs expense
- [ ] Charts follow the data-viz rules in Part 4 (one hue for magnitude, fixed categorical order, a table view for every chart)
- [ ] Export **CSV**, **Excel (.xlsx)** with formatted sheets, and **PDF** (branded summary with charts)
- [ ] Large exports run in the background: the file goes to Storage and the user gets a signed link
- [ ] Scheduled reports emailed monthly to chosen members (Market)
- [ ] Accounting-tool export formats (Market, Later)

**Supabase / Vercel notes**
- Do aggregation in Postgres (views or RPC functions), not by pulling every row into a function.
- Vercel request and response bodies are limited to 4.5 MB, so serve large files through Storage signed URLs.

**Test gate**
- Automated
  - [ ] Golden-file tests: a fixed seed produces byte-stable CSV and the same xlsx cell values every run
  - [ ] Totals in every report equal the dashboard totals for the same filter (one test per report)
  - [ ] CSV injection: a payee of `=HYPERLINK(...)` is exported escaped
- Manual
  1. Export the same quarter as CSV, Excel and PDF. The three grand totals match, and Excel opens without a repair warning.
  2. Hand the PDF to someone outside the project: can they read it without explanation? If not, fix the labels.

---

### Milestone 11 — Mobile, accessibility & offline (brief 14)

**Goal:** Recording on the go is the main use case, so it has to work on any phone, for anyone, even with a weak connection.

**Build checklist**
- [ ] Installable PWA (manifest, icons, splash)
- [ ] Mobile-first add-expense flow: big numeric keypad, recent payees, one-thumb reach
- [ ] **Offline entry:** expenses saved to IndexedDB with a client-generated UUID, then synced on reconnect. The UUID is an idempotency key, so a sync can never create duplicates
- [ ] Clear offline banner and "3 waiting to sync" indicator
- [ ] Accessibility to **WCAG 2.2 AA**: keyboard-only use, visible focus, labels, 4.5:1 text contrast, no colour-only meaning
- [ ] Dark mode and reduced-motion support

**Test gate**
- Automated
  - [ ] axe-core in Playwright on every page: zero serious or critical violations
  - [ ] E2E (offline): go offline, add 3 expenses, reload the page, go online. Exactly 3 appear on the server
  - [ ] Lighthouse on mobile: Performance ≥ 90, Accessibility ≥ 95 on dashboard and add-expense
- Manual
  1. On a real Android phone with airplane mode on, add 2 expenses, turn data back on, and check they sync once each.
  2. Do the whole add-expense flow with only a keyboard, then again with a screen reader (TalkBack or NVDA).
  3. Check at 360 px width: there is no horizontal scrolling on any page.

---

### Milestone 12 — Smart features (OCR + market intelligence)

**Goal:** Less typing and earlier warnings. AI **suggests**; a human always confirms.

**Build checklist**
- [ ] Receipt OCR: extract amount, date, vendor and currency into a pre-filled form the user confirms. Use a vision model through **Vercel AI Gateway** with a strict structured-output schema
- [ ] Auto-categorize from payee history (rules first, model second)
- [ ] Anomaly alerts ("unusually high", "possible duplicate")
- [ ] Search across OCR text

**Rules (anti-slop for AI features)**
- Never write AI output to the ledger without a human click
- Show a confidence label and highlight the fields that were extracted
- Every AI-filled value is marked as AI-filled in the version history

**Test gate**
- Automated
  - [ ] An evaluation set of 50 real receipts (yours, anonymized), with expected fields. Track accuracy per field; the bar is ≥ 90% on amount and ≥ 85% on date
  - [ ] Timeout or model failure falls back to manual entry with no error page
- Manual
  1. Photograph a crumpled receipt. The fields pre-fill and you correct one; the version history shows "AI-filled, corrected by you".

---

### Milestone 13 — Security, privacy, backups & operations (brief 13, non-login parts)

**Goal:** The app is safe to trust with a family's or an organization's money records.

**Build checklist**
- [ ] Encryption: TLS everywhere (default on Vercel/Supabase) and encryption at rest (Supabase default). Optionally encrypt notes with `pgsodium`/Vault for extra-sensitive workspaces
- [ ] Secrets only in Vercel environment variables, never in the repo; service-role key server-only
- [ ] Security headers (CSP, HSTS, frame-ancestors), plus Vercel Firewall rate limits on write endpoints
- [ ] Backups: Supabase daily backups (paid plans), plus the **Point-in-Time Recovery** add-on for production
  - [ ] Write a restore runbook and practise it
- [ ] Data protection: privacy policy, data-processing record, user data export and account-deletion flows (history is anonymized, not erased), breach-response plan
  - [ ] Check the law where you operate: e.g. GDPR, Kenya DPA 2019, Nigeria NDPA, South Africa POPIA
- [ ] Observability: Vercel Observability and logs, Supabase logs, error tracking, uptime check on `/api/health`
- [ ] Dependency and secret scanning in CI

**Test gate**
- Automated
  - [ ] `npx supabase db lint` and the Supabase **Security Advisor** report zero errors
  - [ ] Header check: securityheaders.com grade A on staging
  - [ ] Rate limit: 100 rapid writes from one client get throttled
- Manual
  1. **Restore drill:** restore staging to a point 1 hour ago into a new project, and confirm the data matches. Time it, and write the time in the runbook.
  2. Run a data export for a test user: the zip contains everything they can see and nothing they can't.
  3. Do a short penetration pass with the OWASP ASVS Level 1 checklist; fix every finding before M14.

---

### Milestone 14 — Accounts & user authentication (final milestone)

**Goal:** Real people sign up, sign in securely and join workspaces by email. The dev switcher is removed, and the app goes live.

**Build checklist**
- [ ] **Supabase Auth** with `@supabase/ssr` (cookie sessions, refreshed in `proxy.ts`; check the bundled Next.js docs for `proxy`)
- [ ] Sign up, sign in, sign out; email + password **and** magic link; Google sign-in (optional, recommended)
- [ ] Email verification, password reset, change email/password
- [ ] **Two-factor authentication (TOTP)** with Supabase Auth MFA; required for Owners/Admins of business and organization workspaces (configurable)
- [ ] Session list with "sign out other devices"
- [ ] Invite by email: link → sign up or sign in → join with the invited role
- [ ] Onboarding: create your first workspace, or accept a pending invite
- [ ] Custom SMTP on your domain for auth emails; branded email templates
- [ ] Delete the dev identity switcher and seed passwords from production config; keep the switcher in local dev only
- [ ] Leaked-password protection and auth rate limits enabled in Supabase

**Test gate**
- Automated
  - [ ] E2E: sign up → verify email (local Supabase Inbucket/Mailpit inbox) → create workspace → invite → second user signs up via the invite → lands in the workspace with the right role
  - [ ] E2E: enrol TOTP, sign out, sign in with code; a wrong code fails; a recovery path works
  - [ ] E2E: every page under `/(app)` redirects to sign-in when signed out
  - [ ] Re-run **all** earlier test gates with real sign-in instead of the dev switcher. They must all pass unchanged
- Manual
  1. In a private window on production-like staging, sign up with a real email. The verification email arrives from your domain, not a default sender.
  2. Request a password reset twice: only the newest link works.
  3. Confirm the "Act as" menu does not exist on the staging build.

**Exit = go-live.** Follow Part 3, Stage C.

---

## Part 3 — Path to production, step by step

### Stage A — One-time setup (during Milestone 0)

1. **GitHub:** create the repo, protect `main` (PR required, CI must pass, 1 review).
2. **Vercel:** import the repo. Framework is auto-detected. Set the Node.js version to 24 or 26.
3. **Supabase:** create `ledgerly-staging` and `ledgerly-prod` in the region nearest your users. Note each project ref.
4. **Connect them:** in Vercel → Integrations (Marketplace) → Supabase, link **staging** to Preview and Development, and **prod** to Production. Then run `vercel env pull .env.local` locally.
5. **Local stack:** install Docker, then run `npx supabase init`, `npx supabase start`, and `npx supabase db reset` (applies migrations and seed).
6. **Migrations in CI:**
   - On every PR, CI runs `supabase start`, then `supabase db reset`, then `supabase test db`.
   - On merge to `main`, a job runs `supabase db push` against **prod** *before* Vercel promotes the production deployment.
7. **Protect previews:** turn on Vercel Deployment Protection for Preview deployments.

### Stage B — For every milestone

1. Branch → build → open a PR. CI runs the full gate, and Vercel gives a preview on staging data.
2. Run that milestone's **manual walkthrough** on the preview URL.
3. Run the **Anti-slop review** (Part 4).
4. Merge. Migrations go to prod and the app deploys to production. The app stays private (password-protected or not publicly linked) until Stage C.
5. Update the status board in this file in the same PR.

### Stage C — Go-live (after Milestone 14)

- [ ] **FIRST: switch off "Act as" in Production.** Delete `ALLOW_DEV_IDENTITY` and `DEV_USER_PASSWORD` from Vercel Production, remove the `@ledgerly.test` users from the production database, and confirm `/dev-login` returns 404 on production. Only after that, turn Vercel login protection off for production.
- [ ] Custom domain on Vercel with HTTPS (automatic); `www` redirect chosen
- [ ] Email DNS: SPF, DKIM and DMARC for the sending domain (auth and reminder emails)
- [ ] Supabase prod: Pro plan, PITR enabled, Security Advisor clean, connection pooling on
- [ ] Vercel: production environment variables reviewed, `ALLOW_DEV_IDENTITY` absent, Firewall rules on, Observability on
- [ ] Load test the add-expense and dashboard paths at 10× the expected peak
- [ ] Privacy policy and terms published; cookie notice if required
- [ ] Rollback plan:
  - [ ] App: Vercel **Instant Rollback** to the previous deployment
  - [ ] Database: migrations are forward-only; every risky migration ships with a written fix-forward script
- [ ] Soft launch: a few real families or one organization for 2 weeks; fix what they hit, then open up

---

## Part 4 — Anti-AI-slop standards

"AI slop" is output that looks plausible but is generic, unchecked or padded. These rules apply to code, UI and words, whether a person or an AI wrote them.

**Product and UI**
- No generic hero copy ("Revolutionize your finances!"). Say what it does in plain words.
- No decorative gradients, glassmorphism, emoji-as-icons or stock illustrations. Use one icon set and the design tokens in `DESIGN.md`.
- Every empty state says what to do next. Every error says what happened and how to fix it.
- Numbers use tabular figures. Status never relies on colour alone; it always has text or an icon.
- Charts: one hue for magnitude, a fixed categorical order, no dual axes, and a table view for each.
- Use real sample data in demos (realistic payees and amounts), never "Lorem ipsum" or "John Doe $123".

**Code**
- Read every generated line before committing. If you can't explain it, delete it.
- No speculative abstractions, unused helpers, commented-out code, or `any` without a comment saying why.
- No silent `catch {}`. Handle the error or let it surface.
- Business rules live in one place: the database for permissions and permanence; the shared TypeScript module for display logic.
- Every bug fix ships with a test that failed before the fix.

**Words (docs, emails, notifications)**
- Short and specific: "Rent (KES 25,000) is due tomorrow", not "Friendly reminder about an upcoming payment!".
- No filler intros or outros, and no exclamation marks in system messages.

**Per-milestone review checklist** (copy into each PR)
- [ ] Every screen I touched has a real empty, loading and error state
- [ ] Copy reviewed for filler and vagueness
- [ ] Works at 360 px and with the keyboard only
- [ ] No unused code, no TODOs without an issue link
- [ ] Tests cover the new rules, including at least one "should be denied" case

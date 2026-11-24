# Ledgerly — shared expense tracker

Record, organize and monitor spending in one place — for individuals, families, businesses and organizations.

- **Shared workspaces** (personal / family / business / organization) with roles: owner, admin, member, viewer. Invite people with expiring links.
- **Transactions** with categories, payment method, notes, filters, search and CSV export.
- **Permanent history.** Transactions are never deleted: corrections create a new version (with a required reason), voids are recorded, and every version is kept. The activity log is append-only. Both are enforced by SQLite triggers, not just app code.
- **Bills & reminders.** Schedule one-time or recurring payments (weekly → yearly) with a reminder window and a responsible person. Every member gets in-app reminders (plus optional desktop alerts) before the due date, on the day, and every 3 days while overdue. "Mark paid" records the transaction and rolls the bill to its next due date.
- **Budgets & dashboard.** Monthly budgets per category, spend vs. budget, 6-month trend, upcoming/overdue payments, and "who spent what" for shared workspaces.

## Run it

Requires **Node.js 22.13+** (uses the built-in `node:sqlite`; developed on Node 26).

```bash
npm install
npm run dev        # http://localhost:3000
```

Sign up, create a workspace, and you're in. Data is stored in `data/expense-tracker.db` (git-ignored).

## Configuration

| Variable | Purpose |
|---|---|
| `DATABASE_PATH` | SQLite file location (default `./data/expense-tracker.db`) |
| `CRON_SECRET` | Enables `GET /api/cron/reminders` (send `Authorization: Bearer <secret>`) |

Reminders are generated while people use the app (throttled to once a minute). To make them timely even when nobody is signed in, call the cron endpoint on a schedule, e.g. hourly:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://your-host/api/cron/reminders
```

## Project layout

```
src/lib/db.ts          schema, permanence triggers, connection
src/lib/ledger.ts      create / edit / void transactions (writes revisions + activity)
src/lib/reminders.ts   reminder generation (idempotent)
src/lib/workspace.ts   active workspace + role permissions
src/lib/queries.ts     read models for pages
src/app/actions/       server actions (auth, workspace, transactions, bills, categories)
src/app/(app)/         signed-in pages
```

## Deployment note

SQLite on local disk suits a single server (a VPS, a home server, Docker with a volume). Serverless hosts such as Vercel have no persistent disk, so deploying there means moving the data layer to a hosted Postgres; the SQL is kept in `src/lib` so that swap stays contained.

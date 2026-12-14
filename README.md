# Ledgerly — shared expense tracker

Record, organize and monitor spending together: individuals, families, businesses and organizations. Payment reminders, a permanent history of every expense, and full visibility for every member.

**Stack:** Next.js 16 (App Router) on Vercel · Supabase (Postgres with Row Level Security).
**Roadmap and test gates:** [MILESTONES.md](MILESTONES.md) · **Design rules:** [DESIGN.md](DESIGN.md)

> Sign-in and sign-up arrive in the final milestone. Until then the app uses a **dev identity**: an "Act as" page that signs in as seeded test users, with real Supabase sessions and real database permissions.

## Run it locally

Requires Node.js 22.13+ (developed on 26) and a Supabase project for development.

```bash
npm install
cp .env.example .env.local     # then fill it in (see comments in the file)
npm run db:push                # apply supabase/migrations to your dev project
npm run seed:dev               # create the 6 test users + a demo household
npm run dev                    # http://localhost:3000 → "Act as" a test user
```

## Tests

```bash
npm test             # everything: unit + database tests
npm run test:db      # database only: RLS, roles, permanence, invites, bills
npm run typecheck
npm run e2e          # browser tests against .env.local's Supabase (PW_CHANNEL=msedge to use Edge)
npx eslint src tests scripts
```

Database tests apply the real migrations to **PGlite** (Postgres compiled to WebAssembly) inside the test process, with stand-ins for Supabase's `auth` schema and roles. No Docker and no cloud project are needed, so they also run in CI.

## How the data is protected

All in [supabase/migrations](supabase/migrations), enforced by Postgres rather than app code:

- **Row Level Security on every table.** Members see only their workspaces; roles (owner, admin, approver, member, viewer) decide who may write what. A test checks the app's permission table against the database for every role.
- **Permanent history.** Expenses, versions, the audit log, categories and bills cannot be deleted or truncated by anyone, including the service role. Edits and voids need a reason and write an immutable version row.
- **Append-only audit log.** Written by triggers on every tracked table, so no code path can skip it.

## Configuration

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase project |
| `SUPABASE_SECRET_KEY` | Server-only; reminders job and dev seeding |
| `SUPABASE_DB_URL` | Session-pooler connection string, for `npm run db:push` |
| `ALLOW_DEV_IDENTITY`, `DEV_USER_PASSWORD` | Dev "Act as" page. A Production build refuses to run with this on. |
| `CRON_SECRET` | Protects `GET /api/cron/reminders` |

## Project layout

```
supabase/migrations/   schema, RLS policies, triggers, RPC functions
src/lib/supabase/      server, admin and env helpers
src/lib/queries.ts     read models (run as the signed-in user)
src/lib/audit.ts       turns audit rows into readable sentences
src/app/actions/       server actions
src/proxy.ts           refreshes the Supabase session on each request
tests/db/              database tests (PGlite)
tests/unit/            pure logic tests
scripts/               db:push and seed:dev
```

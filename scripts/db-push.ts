/**
 * Apply pending migrations in supabase/migrations to the database in
 * SUPABASE_DB_URL (from .env.local):
 *
 *   npm run db:push            # shows what will run, then applies it
 *   npm run db:push -- --dry-run
 *
 * The URL is passed as an argument array (no shell), so the password is
 * never interpreted by a shell.
 */
import { spawnSync } from "node:child_process";

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) throw new Error("Missing SUPABASE_DB_URL in .env.local");

const extra = process.argv.slice(2);
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const result = spawnSync(npx, ["supabase", "db", "push", "--db-url", dbUrl, "--yes", ...extra], {
  stdio: "inherit",
  shell: false,
});
process.exit(result.status ?? 1);

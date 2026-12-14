/**
 * Apply pending migrations in supabase/migrations to the database in
 * SUPABASE_DB_URL (from .env.local):
 *
 *   npm run db:push -- --dry-run   # list what would run
 *   npm run db:push                # apply it
 *
 * Runs the Supabase CLI's JS entry point with Node directly (no shell), so the
 * database password is never interpreted by a shell, on any OS.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) throw new Error("Missing SUPABASE_DB_URL in .env.local");

const require = createRequire(import.meta.url);
const pkgDir = path.dirname(require.resolve("supabase/package.json"));
const cli = path.join(pkgDir, (require("supabase/package.json") as { bin: { supabase: string } }).bin.supabase);

const result = spawnSync(process.execPath, [cli, "db", "push", `--remote=${dbUrl}`, "--yes", ...process.argv.slice(2)], {
  encoding: "utf8",
  shell: false,
});

// Never echo the connection string (it contains the password).
const redact = (s: string | null) => (s ?? "").replace(/postgres(?:ql)?:\/\/\S+/g, "<SUPABASE_DB_URL>");
process.stdout.write(redact(result.stdout));
process.stderr.write(redact(result.stderr));
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);

import { defineConfig } from "@playwright/test";

/**
 * Browser tests against a running app and the dev Supabase project.
 *
 *   npm run build && npm run e2e            # starts the app on :3123 itself
 *   E2E_BASE_URL=https://… npm run e2e      # or point at a running deployment
 *
 * Uses the dev "Act as" users, so .env.local must hold DEV_USER_PASSWORD and
 * the Supabase keys. Set PW_CHANNEL=msedge (or chrome) to use an installed
 * browser instead of `npx playwright install chromium`.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  // CI provides the variables directly.
}

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3123";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false, // tests share the dev database and seeded users
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL,
    channel: process.env.PW_CHANNEL,
    viewport: { width: 1280, height: 900 },
    trace: "retain-on-failure",
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "npx next start -p 3123", url: `${baseURL}/dev-login`, reuseExistingServer: true, timeout: 120_000 },
});

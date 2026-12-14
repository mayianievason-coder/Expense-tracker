import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page in this app is per-user and per-workspace, so we render on
  // demand rather than using Cache Components / Partial Prefetching.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

/**
 * The dev "Act as" page signs in as seeded test users. Until launch it is
 * allowed on Production ONLY while the site is behind Vercel Authentication.
 * This verifies that, instead of trusting a flag: the production URL must not
 * be reachable without logging in to Vercel. Fails closed if it can't check.
 *
 * REMOVE AT GO-LIVE: delete ALLOW_DEV_IDENTITY from Production (MILESTONES.md, Stage C).
 */
async function assertProductionIsPrivate() {
  if (process.env.VERCEL_ENV !== "production" || process.env.ALLOW_DEV_IDENTITY !== "true") return;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const refuse = (why: string) => {
    throw new Error(
      `ALLOW_DEV_IDENTITY=true on a Production build, and ${why}. ` +
        "Either turn Vercel Authentication on for all deployments, or remove ALLOW_DEV_IDENTITY from Production.",
    );
  };
  if (!host) refuse("VERCEL_PROJECT_PRODUCTION_URL is not available to check that the site is private");
  let status: number;
  try {
    const res = await fetch(`https://${host}/`, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
    status = res.status;
  } catch (e) {
    return refuse(`the production URL could not be checked (${(e as Error).message})`);
  }
  // Vercel Authentication answers 401, or redirects to the Vercel login.
  if (status >= 200 && status < 300) refuse(`https://${host} is publicly reachable (HTTP ${status})`);
  console.warn(`⚠ Dev identity ("Act as") is ON in Production — site verified private (HTTP ${status}). Remove before launch.`);
}

export default async function config(): Promise<NextConfig> {
  await assertProductionIsPrivate();
  return nextConfig;
}

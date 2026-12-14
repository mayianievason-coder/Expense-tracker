import type { NextConfig } from "next";

// The dev "Act as" switcher signs in as seeded test users. It must never be
// reachable in production, so refuse to build if it is switched on there.
if (process.env.VERCEL_ENV === "production" && process.env.ALLOW_DEV_IDENTITY === "true") {
  throw new Error(
    "ALLOW_DEV_IDENTITY=true is set for a Production build. Remove it from the Production environment variables.",
  );
}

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

export default nextConfig;

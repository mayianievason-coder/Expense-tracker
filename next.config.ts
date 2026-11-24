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

export default nextConfig;

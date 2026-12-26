import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  // The build for scripts/bench.mjs must not take the place of the real one.
  distDir: process.env.NEXT_PUBLIC_BENCH ? ".next-bench" : ".next",
  // Written into the files even when it is not set, see src/lib/inside.ts.
  env: { NEXT_PUBLIC_BENCH: process.env.NEXT_PUBLIC_BENCH ?? "" },
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: "/courses/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" }],
      },
      {
        // The browser has to see at once that there is a new version.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
    ];
  },
};

export default config;

import { execSync } from "node:child_process";
import type { NextConfig } from "next";

/** The commit that is built. GAME_VERSION is for trying out what happens when a new version comes. */
function version(): string {
  const { GAME_VERSION, VERCEL_GIT_COMMIT_SHA } = process.env;
  const known = GAME_VERSION || VERCEL_GIT_COMMIT_SHA;
  if (known) return known.slice(0, 7);
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).slice(0, 7);
  } catch {
    return "dev";
  }
}

const config: NextConfig = {
  reactStrictMode: true,
  // The build for scripts/bench.mjs must not take the place of the real one.
  distDir: process.env.NEXT_PUBLIC_BENCH ? ".next-bench" : ".next",
  // Written into the files even when it is not set, see src/lib/inside.ts.
  env: { NEXT_PUBLIC_BENCH: process.env.NEXT_PUBLIC_BENCH ?? "", NEXT_PUBLIC_VERSION: version() },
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
        source: "/img/home/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" }],
      },
      {
        // The browser has to see at once that there is a new version.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
      {
        source: "/version.json",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default config;

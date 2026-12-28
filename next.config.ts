import { execSync } from "node:child_process";
import type { NextConfig } from "next";
import files from "./src/lib/files.json" with { type: "json" };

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

const FOREVER = "public, max-age=31536000, immutable";
const ASK = "public, max-age=0, must-revalidate";
/** Marks in one rule, a pattern must not get too long for Vercel. */
const MARKS = 150;

/**
 * Files with the mark of what is in them in their name, see src/lib/files.ts, may be kept for ever. Only the marks of this very build are named:
 * an address that is not there, for example the one of an older version, must not be remembered as missing for a year.
 */
function stamped() {
  const marks = [...new Set(Object.values(files))];
  return Array.from({ length: Math.ceil(marks.length / MARKS) }, (_, i) => ({
    source: `/:folder(courses|icons|img|music|sounds|splash)/:file(.*\\.(?:${marks.slice(i * MARKS, (i + 1) * MARKS).join("|")})\\.\\w+)`,
    headers: [{ key: "Cache-Control", value: FOREVER }],
  }));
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
      ...stamped(),
      // Everything whose name stays the same is asked for every time.
      ...["/icon.svg", "/logo.svg", "/favicon.ico", "/manifest.webmanifest", "/robots.txt", "/sitemap.xml", "/og/:file*"].map((source) => ({ source, headers: [{ key: "Cache-Control", value: ASK }] })),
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

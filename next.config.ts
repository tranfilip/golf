import { execSync } from "node:child_process";
import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { usableDsn } from "./src/lib/report/dsn.ts";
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

const warn = (what: string) => console.warn(`[sentry] ${what}`);

const config: NextConfig = {
  reactStrictMode: true,
  // The build for scripts/bench.mjs must not take the place of the real one.
  distDir: process.env.NEXT_PUBLIC_BENCH ? ".next-bench" : ".next",
  // Written into the files even when it is not set, see src/lib/inside.ts.
  env: {
    NEXT_PUBLIC_BENCH: process.env.NEXT_PUBLIC_BENCH ?? "", NEXT_PUBLIC_VERSION: version(),
    // Without the first one nothing of Sentry gets into the game, see src/lib/report. The other is "production" or "preview" on Vercel.
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_BENCH ? "" : usableDsn(process.env.NEXT_PUBLIC_SENTRY_DSN, warn), NEXT_PUBLIC_ENVIRONMENT: process.env.VERCEL_ENV ?? "development",
  },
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

/**
 * Source maps, so that Sentry shows the code as it was written. Off until all three are set, then they are sent there with each build and taken
 * out of it again, players never get them. Everything else that this could add to the game stays off.
 */
const { SENTRY_AUTH_TOKEN: authToken, SENTRY_ORG: org, SENTRY_PROJECT: project } = process.env;
const maps = authToken && org && project && !process.env.NEXT_PUBLIC_BENCH;
// The tool that sends them would also tell its makers how it is used. `telemetry: false` below does not stop that.
if (!maps && (authToken || org || project) && !process.env.NEXT_PUBLIC_BENCH) warn("no source maps are uploaded, SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are needed all three.");
if (maps) process.env.SENTRY_CLI_NO_TELEMETRY = "1";

export default maps
  ? withSentryConfig(config, {
      authToken, org, project, telemetry: false,
      // The log of the build has to say whether they got there. A failure does not stop the build.
      silent: false,
      // No list of commits: it has the e-mails of those who made them.
      release: { name: version(), inject: false, setCommits: false },
      sourcemaps: { deleteSourcemapsAfterUpload: true },
      suppressOnRouterTransitionStartWarning: true,
      buildTimeInstrumentation: false, routeManifestInjection: false,
    })
  : config;

/**
 * Lets scripts look into the running game: render-previews.mjs with the development server, bench.mjs with a build made just
 * for it. In a build for the players this is always false, so nobody finds anything there.
 */
export const INSIDE = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_BENCH === "1";

export function show(parts: Record<string, unknown>): void {
  if (typeof window === "undefined") return;
  const page = window as unknown as { golfingers?: object };
  page.golfingers = { ...page.golfingers, ...parts };
}

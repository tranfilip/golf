import type { Change } from "@/scene/pace";

/** One turn of the display as the scene has seen it. */
export type Turn = {
  /** When it was, as the browser tells it, in milliseconds. */
  at: number;
  /** The very first one of a scene, or after a pause. */
  first: boolean;
  /** Whether there was a new picture, and whether it came right after the one before. A very fast display may get only every second one. */
  painted: boolean;
  full: boolean;
  /** Milliseconds that the game has worked on the picture. */
  work: number;
  calls: number;
  triangles: number;
  /** Share of its own size that the picture has right now, pixels of it for one pixel of the page, and its size. */
  scale: number;
  /** Pixels it may have, infinite without a limit, and why that has changed the last time. */
  limit: number;
  change: Change | null;
  dots: number;
  size: readonly [number, number];
  level: string;
};

/** Whoever wants to know of every turn, and of every tap that stops a needle, see ui/PerfPanel.tsx. In a normal game nobody does, and then nothing is counted. */
export const watcher = { turn: null as ((turn: Turn) => void) | null, tap: null as (() => void) | null };

const KEY = "golfingers.perf";
/** Whether ?perf is in the address, or has been before on this visit: it gets lost on the way to a course. ?perf=0 ends it. */
export function wantsPanel(): boolean {
  const asked = new URLSearchParams(window.location.search).get("perf");
  try {
    if (asked !== null) sessionStorage.setItem(KEY, asked === "0" ? "" : "1");
    return !!sessionStorage.getItem(KEY);
  } catch {
    return asked !== null && asked !== "0";
  }
}

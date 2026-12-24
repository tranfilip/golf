/** How much of the first hole of a visit is ready, for the bar on the loading screen. Later holes are made behind the curtain. */
import { create } from "zustand";

/** Everything the loading screen waits for, as shares of the whole wait. */
const PARTS = {
  /** Data of the course. */
  course: 0.05,
  /** Golfer, cart and trees, the same on every hole. */
  stock: 0.22,
  /** The hole itself and all its models. */
  hole: 0.33,
  sky: 0.03,
  /** Shaders and textures on the graphics chip. The rest of the bar comes with the first picture. */
  shaders: 0.35,
} as const;
export type Part = keyof typeof PARTS;

/** From 0 to 1, never goes back while a hole is being loaded. */
export const useLoading = create<{ done: number }>(() => ({ done: 0 }));

let parts: Partial<Record<Part, number>> = {};

export function startLoading(): void {
  parts = {};
  useLoading.setState({ done: 0 });
}

/** `share` of one part is ready, from 0 to 1. */
export function loaded(part: Part, share = 1): void {
  if (share <= (parts[part] ?? 0)) return;
  parts[part] = Math.min(1, share);
  const done = (Object.keys(PARTS) as Part[]).reduce((sum, p) => sum + PARTS[p] * (parts[p] ?? 0), 0);
  useLoading.setState((s) => ({ done: Math.max(s.done, done) }));
}

/** The hole can be played. */
export const finishLoading = (): void => useLoading.setState({ done: 1 });

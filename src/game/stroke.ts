/**
 * Rhythm of a stroke. First the aiming line swings around the chosen direction, then the gauge fills with power,
 * both are stopped by a tap. Everything here depends on time only, so it can be tested without a screen.
 * The numbers to play with are in strokeconfig.ts.
 */
import type { ClubId } from "./clubs.ts";
import { clamp } from "./geom.ts";
import { CROSSING, GROUND_TIME, PERFECT_WIDTH, POWER_MAX, SAND_WEDGE_IN_BUNKER, WIDE_EXTRA, WIDE_WIDTH } from "./strokeconfig.ts";
import { Surf, type SurfId } from "./surface.ts";

/** Marks of the direction bar as distances from its middle, the end of the bar is 1. */
export const PERFECT = PERFECT_WIDTH;
export const WIDE = 1 - 2 * WIDE_WIDTH;

/** Names for what the player sees. The flight itself knows no zones, see `drift`. */
export type Zone = "perfect" | "hook" | "slice" | "wildLeft" | "wildRight";
export function zoneOf(sway: number): Zone {
  const off = Math.abs(sway);
  if (off <= PERFECT) return "perfect";
  if (off <= WIDE) return sway > 0 ? "hook" : "slice";
  return sway > 0 ? "wildLeft" : "wildRight";
}

/** How much of the largest hook (1) or slice (−1) the shot gets. Nothing in the perfect strip, from its edge on it grows evenly. */
export function drift(sway: number): number {
  const off = Math.abs(sway) - PERFECT;
  return off <= 0 ? 0 : Math.sign(sway) * Math.min(1, off / (1 - PERFECT));
}

/** Sidespin of a flying ball, 1 for a hook at the end of the bar if it grew evenly all the way. In the wide band it grows faster. */
export const sidespin = (sway: number): number => drift(sway) * (1 + WIDE_EXTRA * clamp((Math.abs(sway) - WIDE) / (1 - WIDE), 0, 1));

export type Rhythm = {
  /** Seconds the line needs from one side to the other, and the gauge from empty to POWER_MAX. */
  cross: number;
  /** Side the line leaves the middle to: 1 left, −1 right. */
  side: 1 | -1;
};

/** Seconds one way across the bar takes with this club from the given ground. */
export const crossingOf = (club: ClubId, lie: SurfId) =>
  CROSSING[club] * (club === "sw" && lie === Surf.Bunker ? SAND_WEDGE_IN_BUNKER : GROUND_TIME[lie]);

/** `luck` from 0 to 1 picks the side the line sets off to. */
export const rhythmOf = (club: ClubId, lie: SurfId, luck: number): Rhythm => ({ cross: crossingOf(club, lie), side: luck < 0.5 ? 1 : -1 });

/** Where the aiming line is after `t` seconds: 0 in the middle, 1 at the far left, −1 at the far right. */
export const swayAt = (t: number, r: Rhythm) => r.side * Math.sin((Math.PI * Math.max(0, t)) / r.cross);

/** Reading of the gauge after `t` seconds. It runs up to POWER_MAX and back down until it is stopped. */
export function powerAt(t: number, r: Rhythm): number {
  const phase = (Math.max(0, t) / r.cross) % 2;
  return POWER_MAX * clamp(phase < 1 ? phase : 2 - phase, 0, 1);
}

/** Overswinging adds length, but only about half of what the gauge says. */
export const lengthOf = (power: number) => (power <= 1 ? power : 1 + (power - 1) * 0.55);
/** … and makes every error of the direction larger, up to twice at the end of the gauge. */
export const overswing = (power: number) => Math.max(0, power - 1) / (POWER_MAX - 1);

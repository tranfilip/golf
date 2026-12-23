/**
 * Rhythm of a stroke. First the aiming line swings around the chosen direction, then the gauge fills with power,
 * both are stopped by a tap. Everything here depends on time only, so it can be tested without a screen.
 */
import { clubById, liePace, type ClubId } from "./clubs.ts";
import { clamp } from "./geom.ts";
import type { SurfId } from "./surface.ts";

/** End of the gauge. Everything above 1 is an overswing. */
export const POWER_MAX = 1.2;
/** Below this the swing is an easy one: less spin and a smaller spread. */
export const POWER_LIGHT = 0.8;
/** The stopped line stays on the screen for this long, so that everybody sees where it ended, in seconds. */
export const LOCK_HOLD = 1.15;
/** Short breath between the first look at the gauge and the moment it starts to fill, in seconds. */
export const BREATH = 0.3;

/** Zones of the direction bar, as distances from its middle: up to `fair` straight, beyond `wild` a miss. */
export const ZONE = { fair: 0.13, wild: 0.66 };
export type Zone = "straight" | "hook" | "slice" | "wildLeft" | "wildRight";
export function zoneOf(sway: number): Zone {
  const off = Math.abs(sway);
  if (off <= ZONE.fair) return "straight";
  if (off <= ZONE.wild) return sway > 0 ? "hook" : "slice";
  return sway > 0 ? "wildLeft" : "wildRight";
}

export type Rhythm = {
  /** Seconds the line needs to swing there and back. */
  sway: number;
  /** Seconds the gauge needs from empty to POWER_MAX. */
  rise: number;
  /** Side the line leaves the middle to: 1 left, −1 right. */
  side: 1 | -1;
};

/** `luck` from 0 to 1 changes side and pace a little, so that nobody can count the taps in advance. */
export function rhythmOf(club: ClubId, lie: SurfId, luck: number): Rhythm {
  const c = clubById(club);
  const pace = liePace(c, lie) * (0.94 + ((luck * 7) % 1) * 0.12);
  return { sway: c.sway / pace, rise: (c.rise * POWER_MAX) / pace, side: luck < 0.5 ? 1 : -1 };
}

/** Where the aiming line is after `t` seconds: 0 in the middle, 1 at the far left, −1 at the far right. */
export const swayAt = (t: number, r: Rhythm) => r.side * Math.sin((2 * Math.PI * Math.max(0, t)) / r.sway);

/** Reading of the gauge after `t` seconds. It runs up to POWER_MAX and back down until it is stopped. */
export function powerAt(t: number, r: Rhythm): number {
  const phase = (Math.max(0, t) / r.rise) % 2;
  return POWER_MAX * clamp(phase < 1 ? phase : 2 - phase, 0, 1);
}

/** Overswinging adds length, but only about half of what the gauge says. */
export const lengthOf = (power: number) => (power <= 1 ? power : 1 + (power - 1) * 0.55);
/** … and makes every error of the direction larger, up to twice at the end of the gauge. */
export const overswing = (power: number) => Math.max(0, power - 1) / (POWER_MAX - 1);

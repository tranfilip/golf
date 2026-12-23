/** Wind of a hole. It follows from the round alone, so coming back to a saved round does not change it. */
import { hash2, type Vec2 } from "./geom.ts";

export type Wind = {
  /** Metres a second, high above the ground. */
  speed: number;
  /** Direction the air moves to in radians, 0 is east, counter-clockwise. */
  to: number;
};
export const CALM: Wind = { speed: 0, to: 0 };

/** Mostly a breeze that has to be taken into account, now and then a calm or a really windy hole. */
export function windFor(seed: number, hole: number): Wind {
  const a = hash2(seed, hole, 41);
  const b = hash2(seed, hole, 42);
  return { speed: 0.5 + 7.5 * (0.7 * a + 0.3 * b * b), to: hash2(seed, hole, 43) * Math.PI * 2 };
}

export const windVector = (w: Wind): Vec2 => [Math.cos(w.to) * w.speed, Math.sin(w.to) * w.speed];

/** Close to the ground trees and grass hold the wind back, high up it blows with full strength and more. */
export const windShare = (height: number) => Math.min(1.25, 0.35 + Math.max(0, height) / 22);

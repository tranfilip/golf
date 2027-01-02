/**
 * Hot air that rises from the vents of a volcano and holds up a ball that flies over them. It is always the same: the force
 * depends on nothing but the place of the ball, so the dots, the advice and a shot that is played to its end know it as well.
 */
import { clamp } from "./geom.ts";

/** Metres around the middle of a vent in which the air rises, and so high above its mouth it has faded away. */
export const VENT = { reach: 18, high: 64 } as const;
/**
 * Upward push right above the mouth in m/s². It stays below what pulls the ball down, so no ball can hang in the air or
 * dance on a vent for ever: it only falls more slowly.
 */
const PUSH = 9.2;

/** The middle of a vent and the height of the ground there. */
export type Vent = { readonly x: number; readonly y: number; readonly z: number };

/** Upward push at a place, `z` is the height above the sea. Strongest in the middle and right above the ground. */
export function liftOver(vents: readonly Vent[], x: number, y: number, z: number): number {
  let push = 0;
  for (let i = 0; i < vents.length; i++) {
    const v = vents[i];
    const dx = x - v.x;
    const dy = y - v.y;
    const off = (dx * dx + dy * dy) / (VENT.reach * VENT.reach);
    if (off >= 1) continue;
    const share = (1 - off) * (1 - off) * (1 - clamp((z - v.z) / VENT.high, 0, 1));
    if (share > push) push = share;
  }
  return push * PUSH;
}

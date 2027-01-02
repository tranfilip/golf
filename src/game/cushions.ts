/**
 * The small firm clouds between the islands in the sky. A ball that comes down on one is thrown high up again and flies on
 * the same way. The throw depends on nothing but the ball and the cloud, so the dots, the advice and a shot that is played
 * to its end know it as well.
 */
import { clamp, long, type Vec2 } from "./geom.ts";

/** Middle of a cloud and half of its length, its width and its height. `c` and `s` belong to the way it is long. */
export type Cushion = { readonly x: number; readonly y: number; readonly z: number; readonly l: number; readonly w: number; readonly h: number; readonly c: number; readonly s: number };

/** Share of the fall that comes back, and the slowest and the fastest throw upwards, in m/s. Nobody ever lies still on a cloud. */
const SPRING = { back: 0.8, least: 14.5, most: 19 } as const;
/** Share of the speed over the ground that is left, and the least of it: every throw leads away from the cloud. */
const ONWARD = { kept: 0.86, least: 9 } as const;

/** Number of the cloud a place lies in, -1 in clear air. `z` is the height above the sea. */
export function cushionAt(all: readonly Cushion[], x: number, y: number, z: number): number {
  for (let i = 0; i < all.length; i++) {
    const a = all[i];
    const up = (z - a.z) / a.h;
    if (up > 1 || up < -1) continue;
    const dx = x - a.x;
    const dy = y - a.y;
    const f = (dx * a.c + dy * a.s) / a.l;
    const l = (-dx * a.s + dy * a.c) / a.w;
    if (f * f + l * l + up * up < 1) return i;
  }
  return -1;
}

/** Speed upwards of a ball that has come down at `fall` metres a second. */
export const thrownUp = (fall: number): number => clamp(fall * SPRING.back, SPRING.least, SPRING.most);

/** Speed over the ground after the throw, written into `v`. A ball that fell straight down is pushed off the cloud to the side it lies on. */
export function thrownOn(a: Cushion, x: number, y: number, v: Vec2): void {
  let speed = long(v[0], v[1]);
  if (speed < 0.5) {
    v[0] = x - a.x;
    v[1] = y - a.y;
    speed = long(v[0], v[1]);
    if (speed < 1e-3) {
      v[0] = a.c;
      v[1] = a.s;
      speed = 1;
    }
    v[0] *= ONWARD.least / speed;
    v[1] *= ONWARD.least / speed;
    return;
  }
  const on = Math.max(ONWARD.least, speed * ONWARD.kept) / speed;
  v[0] *= on;
  v[1] *= on;
}

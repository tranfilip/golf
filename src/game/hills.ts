/** Hills of the made up courses. A coarse grid of heights comes with the course, in between they run smoothly. */
import type { Hills } from "./course/types.ts";
import { clamp } from "./geom.ts";

/** Metres in one unit of the grid. */
const UNIT = 0.1;

/** Height of the hills at a place. Beyond the edge of the grid the ground goes on level. */
export function hillAt({ x: x0, y: y0, step, w, z }: Hills, x: number, y: number): number {
  const h = z.length / w;
  const u = clamp((x - x0) / step, 0, w - 1.001);
  const v = clamp((y - y0) / step, 0, h - 1.001);
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [fx, fy] = [u - i, v - j];
  // A cubic B-spline has no kinks, neither in the height nor in the slope.
  const ax = [(1 - fx) ** 3, 3 * fx ** 3 - 6 * fx * fx + 4, -3 * fx ** 3 + 3 * fx * fx + 3 * fx + 1, fx ** 3];
  const ay = [(1 - fy) ** 3, 3 * fy ** 3 - 6 * fy * fy + 4, -3 * fy ** 3 + 3 * fy * fy + 3 * fy + 1, fy ** 3];
  let sum = 0;
  for (let b = 0; b < 4; b++) {
    const row = clamp(j + b - 1, 0, h - 1) * w;
    let line = 0;
    for (let a = 0; a < 4; a++) line += ax[a] * z[row + clamp(i + a - 1, 0, w - 1)];
    sum += ay[b] * line;
  }
  return (sum / 36) * UNIT;
}

const spans = new WeakMap<Hills, readonly [number, number]>();
/** Lowest and highest point of the hills. */
export function spanOf(hills: Hills): readonly [number, number] {
  let span = spans.get(hills);
  if (!span) {
    let [low, high] = [Infinity, -Infinity];
    for (const v of hills.z) [low, high] = [Math.min(low, v), Math.max(high, v)];
    spans.set(hills, (span = [low * UNIT, high * UNIT]));
  }
  return span;
}

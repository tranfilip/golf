/**
 * Soft shade in the corners where things meet the ground: around walls, under trees and
 * bushes, at the foot of furniture. It is baked once into a map with one byte for each
 * metre, 255 is open ground. The shader of the ground reads it next to the distance to water.
 */
import type { Decor } from "./decor.ts";
import { distToPath, inArea, ringBox, smoothstep, type Vec2 } from "./geom.ts";
import type { ShoreMap } from "./terrain.ts";
import type { HoleWorld } from "./world.ts";

/** Radius of the shade under each kind of tree, for one of size 1. */
const CROWN = [2.5, 2.9, 2.3, 1.5];

export function groundShade(world: HoleWorld, decor: Decor, { w, h, x: x0, y: y0 }: ShoreMap): Uint8Array {
  const open = new Float32Array(w * h).fill(1);
  const over = (a: number, b: number, c: number, d: number, lit: (x: number, y: number) => number) => {
    for (let j = Math.max(0, Math.floor(b - y0)); j <= Math.min(h - 1, Math.ceil(d - y0)); j++)
      for (let i = Math.max(0, Math.floor(a - x0)); i <= Math.min(w - 1, Math.ceil(c - x0)); i++) open[j * w + i] *= lit(x0 + i, y0 + j);
  };
  const round = (x: number, y: number, r: number, dark: number) =>
    over(x - r, y - r, x + r, y + r, (u, v) => 1 - dark * (1 - smoothstep(Math.hypot(u - x, v - y) / r)));
  const walls = (ring: number[], reach: number, dark: number) => {
    const b = ringBox(ring);
    over(b[0] - reach, b[1] - reach, b[2] + reach, b[3] + reach, (u, v) =>
      inArea(u, v, [ring]) ? 1 - dark : 1 - dark * (1 - smoothstep(distToPath(u, v, ring, true) / reach)));
  };

  for (const t of world.trees) round(t.x, t.y, CROWN[t.kind] * t.s, t.kind === 3 ? 0.42 : 0.5);
  for (const b of world.course.buildings) walls(b.r, 2.6, 0.55);
  if (world.house) {
    const { x, y, yaw } = world.house;
    const at = (f: number, s: number): Vec2 => [x + Math.cos(yaw) * f - Math.sin(yaw) * s, y + Math.sin(yaw) * f + Math.cos(yaw) * s];
    walls([at(-7, -4), at(7, -4), at(7, 4), at(-7, 4)].flat(), 2.4, 0.5);
  }
  for (const { at, solids } of world.marks) {
    if (at.k === "angler") continue;
    for (const s of solids) {
      if (s.from > 0) continue;
      if (s.core.length === 2) round(s.x, s.y, s.r + 3, 0.6);
      else walls(Array.from(s.core), s.r + (at.k === "vines" ? 0.9 : 3), at.k === "vines" ? 0.4 : 0.6);
    }
  }
  for (const s of [...decor.benches, ...decor.bins, ...(decor.washer ? [decor.washer] : []), ...(decor.sign ? [decor.sign] : []), ...decor.crates, ...decor.lanterns])
    round(s.x, s.y, 1.5, 0.34);
  for (const s of decor.rocks) round(s.x, s.y, 0.7 + s.s, 0.4);
  return Uint8Array.from(open, (v) => Math.round(255 * Math.max(0.3, v)));
}

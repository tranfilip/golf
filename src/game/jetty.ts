import { resample, type Vec2 } from "./geom.ts";
import { isOpen, Surf } from "./surface.ts";
import type { HoleWorld } from "./world.ts";

/** Jetty from the bank out over the water: its foot on land, the way it points and the top of its deck. */
export type Pier = { x: number; y: number; z: number; yaw: number; len: number; w: number };

/** Wooden jetties where a pond is wide enough, close to the hole but out of the way of the ball. */
export function jetties(world: HoleWorld): Pier[] {
  // Nobody fishes in lava.
  if (world.molten) return [];
  const found: (Pier & { cost: number })[] = [];
  for (const s of world.shapes) {
    if (s.area.k !== "water" || s.area.z !== undefined) continue;
    const ring = resample(s.area.r[0], 3, true);
    let area = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    const inwards = area > 0 ? 1 : -1;
    ring.forEach((p, i) => {
      const off = world.lineDistance(p[0], p[1]);
      if (off < 15 || off > 62 || !world.inside(p[0], p[1])) return;
      const [a, b] = [ring[(i + ring.length - 2) % ring.length], ring[(i + 2) % ring.length]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const n: Vec2 = [(-(b[1] - a[1]) / l) * inwards, ((b[0] - a[0]) / l) * inwards];
      const at = (d: number): Vec2 => [p[0] + n[0] * d, p[1] + n[1] * d];
      const out = Math.min(9, -world.waterAreaDistance(...at(6)) + 2.5);
      if (out < 6 || world.waterAreaDistance(...at(out + 3)) > -3) return;
      const ground = world.plannedAt(...at(-2));
      if (!isOpen(ground) && ground !== Surf.Semi && ground !== Surf.Wetland) return;
      // Neither its planks nor whoever comes to them stand on a fairway or on a path.
      for (let d = -2; d < out; d += 1.5) if (world.playDistance(...at(d), 2.6) < 2.6) return;
      if (world.treesNear(p[0], p[1]).some((t) => Math.hypot(t.x - p[0], t.y - p[1]) < 4)) return;
      if ([0, 3, 6, 9].some((d) => world.deckAt(...at(d)) !== null || world.bridges.some((q) => Math.hypot(q.x - at(d)[0], q.y - at(d)[1]) < q.len / 2 + 6))) return;
      // An angler wants to be alone.
      if (world.marks.some((m) => Math.hypot(m.at.x - at(3)[0], m.at.y - at(3)[1]) < 9 + m.at.l / 2)) return;
      const foot = at(-1.3);
      found.push({ x: foot[0], y: foot[1], z: world.levelAt(s, ...at(3)) + 0.52, yaw: Math.atan2(n[1], n[0]), len: out + 1.3, w: 2.1, cost: off });
    });
  }
  found.sort((a, b) => a.cost - b.cost);
  const kept: Pier[] = [];
  for (const { cost, ...p } of found) {
    void cost;
    if (kept.length < 3 && kept.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 55)) kept.push(p);
  }
  return kept;
}

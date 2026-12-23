/** A clubhouse of our own. The map has only bare footprints, so it goes to the nearest free meadow by the first tee. */
import type { CourseData } from "./course/types.ts";
import { distToLine, distToPath, inRing, ringBox, type Vec2 } from "./geom.ts";

export type House = { x: number; y: number; yaw: number };

const cache = new WeakMap<CourseData, House | null>();

/** Same place for every hole of the course. */
export function clubhouseOf(course: CourseData): House | null {
  const known = cache.get(course);
  if (known !== undefined) return known;
  const house = search(course);
  cache.set(course, house);
  return house;
}

function search(course: CourseData): House | null {
  const tee = course.holes[0].line[0];
  const home = course.holes[course.holes.length - 1].pin;
  const areas = course.areas.filter((a) => a.k !== "field" && a.k !== "scrub").map((a) => ({ r: a.r[0], b: ringBox(a.r[0]) }));
  const walls = course.buildings.map((b) => ({ r: b.r, b: ringBox(b.r) }));
  const lines = course.lines.map((l) => ({ l, b: ringBox(l.p) }));
  const near = (b: number[], x: number, y: number, d: number) => x > b[0] - d && x < b[2] + d && y > b[1] - d && y < b[3] + d;
  let best: House | null = null;
  let price = Infinity;
  for (let r = 34; r <= 120; r += 6)
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const p: Vec2 = [tee[0] + Math.cos(a) * r, tee[1] + Math.sin(a) * r];
      const cost = r + Math.hypot(p[0] - home[0], p[1] - home[1]) * 0.25;
      if (cost >= price) continue;
      if (!course.outline.some((o) => inRing(p[0], p[1], o))) continue;
      if (course.holes.some((h) => distToLine(p, h.line) < 30)) continue;
      const clash = (s: { r: number[]; b: number[] }, d: number) =>
        near(s.b, p[0], p[1], d) && (inRing(p[0], p[1], s.r) || distToPath(p[0], p[1], s.r, true) < d);
      if (areas.some((s) => clash(s, 13)) || walls.some((s) => clash(s, 14))) continue;
      if (lines.some(({ l, b }) => near(b, p[0], p[1], 14) && distToPath(p[0], p[1], l.p, false) < 11 + l.w / 2)) continue;
      price = cost;
      // The terrace looks at the first tee.
      best = { x: p[0], y: p[1], yaw: a + Math.PI };
    }
  return best;
}

/** The clubhouse. That of a real course stands where the map has it, a made up one gets it on the nearest free meadow by the first tee. */
import type { CourseData } from "./course/types.ts";
import { houseSolid } from "./footprints.ts";
import { distToLine, distToPath, inRing, ringBox, type Vec2 } from "./geom.ts";
import { landmarksOf, landmarkSolids } from "./landmarks.ts";
import { gapBetween, gapTo, gapToLine } from "./solids.ts";

export type House = { x: number; y: number; yaw: number };

const cache = new WeakMap<CourseData, House | null>();

/** Same place for every hole of the course. */
export function clubhouseOf(course: CourseData): House | null {
  const known = cache.get(course);
  if (known !== undefined) return known;
  const house = course.land ? (course.clubhouse ?? null) : search(course);
  cache.set(course, house);
  return house;
}

function search(course: CourseData): House | null {
  const tee = course.holes[0].line[0];
  const home = course.holes[course.holes.length - 1].pin;
  const areas = course.areas.filter((a) => a.k !== "field" && a.k !== "scrub" && a.k !== "rough" && a.k !== "heath" && a.z === undefined).map((a) => ({ r: a.r[0], b: ringBox(a.r[0]) }));
  // The sea lies around an island, so its bank is an edge inside of it. With more than one of them the house stands on any.
  const islands = course.areas.flatMap((a) => (a.z === undefined ? [] : a.r.slice(1).map((r) => ({ r, b: ringBox(r) }))));
  const walls = course.buildings.map((b) => ({ r: b.r, b: ringBox(b.r) }));
  const lines = course.lines.map((l) => ({ l, b: ringBox(l.p) }));
  const marks = landmarksOf(course).flatMap(landmarkSolids);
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
      if (islands.length && !islands.some((s) => inRing(p[0], p[1], s.r) && distToPath(p[0], p[1], s.r, true) >= 13)) continue;
      if (course.holes.some((h) => distToLine(p, h.line) < 30)) continue;
      const clash = (s: { r: number[]; b: number[] }, d: number) =>
        near(s.b, p[0], p[1], d) && (inRing(p[0], p[1], s.r) || distToPath(p[0], p[1], s.r, true) < d);
      if (areas.some((s) => clash(s, 13)) || walls.some((s) => clash(s, 14))) continue;
      if (lines.some(({ l, b }) => near(b, p[0], p[1], 14) && distToPath(p[0], p[1], l.p, false) < 11 + l.w / 2)) continue;
      // The terrace looks at the first tee.
      const house: House = { x: p[0], y: p[1], yaw: a + Math.PI };
      const solid = houseSolid(house);
      if (marks.some((s) => Math.hypot(s.x - p[0], s.y - p[1]) < s.reach + 18 && gapBetween(s, solid) < 4)) continue;
      const reaches = (q: number[], room: number, closed: boolean) => {
        for (let i = closed ? 0 : 2, j = closed ? q.length - 2 : 0; i < q.length; j = i, i += 2) if (gapToLine(solid, q[j], q[j + 1], q[i], q[i + 1]) < room) return true;
        return q.length === 2 && gapTo(solid, q[0], q[1]) < room;
      };
      if ([...areas, ...walls].some((s) => near(s.b, p[0], p[1], 18) && reaches(s.r, 2, true)) || lines.some(({ l, b }) => near(b, p[0], p[1], 20) && reaches(l.p, l.w / 2 + 1.2, false))) continue;
      price = cost;
      best = house;
    }
  return best;
}

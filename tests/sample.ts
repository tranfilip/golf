/**
 * Which holes the slow checks look at. There are more than 800 of them, and a hole takes a good second: it is built,
 * furnished, played and walked around. So every course sends the few holes on which most can go wrong. `npm run test:all`
 * goes through every single one, that is worth it after a change to how courses are built.
 */
import type { CourseData, HoleData } from "../src/game/course/types.ts";
import { boxesTouch, lineLength, ringBox, type Box } from "../src/game/geom.ts";
import { landmarksOf } from "../src/game/landmarks.ts";

export const ALL = process.env.ALL === "1";
/** Holes of each course in the sample. */
const PER_COURSE = 4;
/** Metres around the line of a hole that count as its own. */
const AROUND = 45;

/** Holes that come on top of that: of all holes, on these the average player comes closest to the number of strokes that is still allowed. */
const TOUGH: Record<string, number[]> = { pariz: [1, 2, 15], "te-awanga": [15], greensgate: [14], albatross: [16], ropice: [17] };

/** Numbers of the map that say how much there is on a hole. For each of them the hole with the most of it is taken. */
function troubles(course: CourseData): ((h: HoleData) => number)[] {
  const boxes = new Map(course.holes.map((h) => {
    const [x0, y0, x1, y1] = ringBox(h.line.flat());
    return [h, [x0 - AROUND, y0 - AROUND, x1 + AROUND, y1 + AROUND] as Box] as const;
  }));
  const areas = course.areas.map((a) => ({ k: a.k, box: ringBox(a.r[0]) }));
  const marks = landmarksOf(course);
  const count = (h: HoleData, ...kinds: string[]) => areas.filter((a) => kinds.includes(a.k) && boxesTouch(a.box, boxes.get(h)!)).length;
  /** Corners of lines of one kind in the box of a hole. */
  const corners = (h: HoleData, ...kinds: string[]) => {
    const [x0, y0, x1, y1] = boxes.get(h)!;
    let n = 0;
    for (const { k, p } of course.lines) if (kinds.includes(k)) for (let i = 0; i < p.length; i += 2) if (p[i] > x0 && p[i] < x1 && p[i + 1] > y0 && p[i + 1] < y1) n++;
    return n;
  };
  const trees = (h: HoleData) => {
    const [x0, y0, x1, y1] = boxes.get(h)!;
    let n = 0;
    for (let i = 0; i < course.trees.length; i += 4) if (course.trees[i] > x0 && course.trees[i] < x1 && course.trees[i + 1] > y0 && course.trees[i + 1] < y1) n++;
    return n;
  };
  return [
    // Bridges, jetties and a cart that has to find its way around the water.
    (h) => (1 + corners(h, "path", "road")) * (count(h, "water") + corners(h, "stream") / 8),
    // Walls to run into and through which the camera must not go.
    (h) => course.buildings.filter((b) => boxesTouch(ringBox(b.r), boxes.get(h)!)).length + marks.filter((m) => boxesTouch([m.x - 9, m.y - 9, m.x + 9, m.y + 9], boxes.get(h)!)).length + corners(h, "rail") / 10,
    // Little room between everything that is played on.
    (h) => (count(h, "bunker", "tee") * 100) / lineLength(h.line),
    // Narrow lanes through the woods.
    (h) => trees(h) / lineLength(h.line),
  ];
}

/** The holes of a course that stand for all of it, all holes when everything is asked for. */
export function sampleOf(course: CourseData): HoleData[] {
  if (ALL) return course.holes;
  const picked = new Set(course.holes.filter((h) => TOUGH[course.id]?.includes(h.n)));
  const ranks = troubles(course).map((much) => course.holes.map((h) => ({ h, much: much(h) })).sort((a, b) => b.much - a.much || a.h.n - b.h.n));
  const size = Math.min(PER_COURSE + picked.size, course.holes.length);
  for (let i = 0; picked.size < size; i++) {
    const rank = ranks[i % ranks.length];
    // Whoever has nothing to offer, say a course without a single house, leaves the place to the next one.
    const next = rank.find(({ h, much }) => !picked.has(h) && (much > 0 || i >= ranks.length));
    if (next) picked.add(next.h);
  }
  return course.holes.filter((h) => picked.has(h));
}

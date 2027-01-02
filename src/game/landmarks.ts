/** Room that the large things of the made up courses take, and what a ball does when it runs into them. Their models are in scene/landmarkmodels.ts. */
import type { CourseData, Landmark } from "./course/types.ts";
import { disc, slab, type Solid } from "./solids.ts";

/** A row of vine is cut into pieces of this length, each of them stands on its own height. */
const PIECE = 6;
/** After so many pieces there is a gap to walk through. */
const RUN = 4;
export const ROW_GAP = 3;

/** Height at which the water comes out of a crag, as a share of its own. */
export const CLEFT = 0.8;
/** Height below the arch of a gate and the width of the passage. A cart drives through with its roof on. */
export const GATE = { high: 3.7, wide: 5.4 } as const;

const ahead = (m: Landmark, f: number): Pick<Landmark, "x" | "y"> => ({ x: m.x + Math.cos(m.turn) * f, y: m.y + Math.sin(m.turn) * f });

/** Long rows in short pieces, everything else as it is. */
function pieces(m: Landmark): Landmark[] {
  if (m.k !== "vines") return [m];
  const out: Landmark[] = [];
  const block = RUN * PIECE + ROW_GAP;
  const count = Math.max(1, Math.round((m.l + ROW_GAP) / block));
  // The pieces are a little longer or shorter than usual, so that the row ends where it should.
  const l = ((m.l + ROW_GAP) / count - ROW_GAP) / RUN;
  for (let i = 0; i < count; i++)
    for (let k = 0; k < RUN; k++) out.push({ ...m, ...ahead(m, i * (l * RUN + ROW_GAP) + (k + 0.5) * l - m.l / 2), l, seed: m.seed + i * RUN + k });
  return out;
}

const cache = new WeakMap<CourseData, Landmark[]>();
/** All landmarks of a course the way they are put up. */
export function landmarksOf(course: CourseData): readonly Landmark[] {
  let all = cache.get(course);
  if (!all) cache.set(course, (all = (course.landmarks ?? []).flatMap(pieces)));
  return all;
}

const box = ({ x, y, turn, l, w, h }: Landmark, r: number, from = 0): Solid => slab(x, y, turn, [-l / 2, l / 2], [-w / 2, w / 2], r, h, from);

/** What a landmark covers of the ground. A gate has two pillars and an arch above the way. */
export function landmarkSolids(m: Landmark): Solid[] {
  switch (m.k) {
    case "rock":
      return [box(m, Math.min(m.l, m.w) * 0.42)];
    case "basalt":
      return [box(m, 0.9)];
    case "vent":
      return [disc(m.x, m.y, m.w / 2, m.h)];
    case "puff":
      // It floats far above everything, and the ball knows it in its own way, see cushions.ts.
    case "spill":
      return [];
    case "crag":
      return [box(m, 1.6)];
    case "tower":
      return [disc(m.x, m.y, m.w / 2, m.h)];
    case "gate": {
      const side = (m.l - GATE.wide) / 2;
      const post = (k: number): Solid => box({ ...m, ...ahead(m, (k * (GATE.wide + side)) / 2), l: side }, 0.2);
      return [post(1), post(-1), box({ ...m, l: GATE.wide }, 0.1, GATE.high)];
    }
    case "angler":
      // His rod reaches out over the water.
      return [slab(m.x, m.y, m.turn, [-0.55, 0.75], [-0.5, 0.5], 0.1, 1.5), slab(m.x, m.y, m.turn, [0.75, 3.3], [-0.1, 0.45], 0.04, 2.3, 0.5)];
    default:
      return [box(m, 0.15)];
  }
}

/** Rocks and walls throw the ball back, leaves only swallow its speed. An angler gets out of the way. */
export type Stuff = "stone" | "leaves";
export const stuffOf = (m: Landmark): Stuff | null => (m.k === "angler" ? null : m.k === "vines" ? "leaves" : "stone");

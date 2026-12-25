/**
 * The shape of the land for courses by the sea and among dunes. Where the sea begins comes from the coastline in OSM. How
 * high the cliffs, the dunes and the gullies are is an estimate: heights are not in OSM, the config says roughly how large they are.
 */
import type { Area, CourseData, Hills, Ring } from "../src/game/course/types.ts";
import { clubhouseOf } from "../src/game/clubhouse.ts";
import { clamp, dist, distToLine, distToPath, inArea, inRing, noise2, ringArea, ringBox, smoothstep, stringSeed, type Box, type Vec2 } from "../src/game/geom.ts";

/** Joins pieces of coastline that go on from one to the next. All of them run with the land on their left. */
export function joinCoast(pieces: readonly Vec2[][]): Vec2[][] {
  const left = pieces.filter((p) => p.length > 1).map((p) => [...p]);
  for (let i = 0; i < left.length; i++) {
    const end = () => left[i][left[i].length - 1];
    for (let k = 0; k < left.length; k++) {
      if (k === i || dist(end(), left[k][0]) > 0.05) continue;
      left[i].push(...left[k].slice(1));
      left.splice(k, 1);
      if (k < i) i--;
      k = -1;
    }
  }
  return left;
}

const inside = (p: Vec2, b: Box) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
/** Where a ray from inside of a box leaves it. */
function leave([x, y]: Vec2, [dx, dy]: Vec2, b: Box): Vec2 {
  const t = Math.min(dx > 0 ? (b[2] - x) / dx : dx < 0 ? (b[0] - x) / dx : Infinity, dy > 0 ? (b[3] - y) / dy : dy < 0 ? (b[1] - y) / dy : Infinity);
  return [clamp(x + dx * t, b[0], b[2]), clamp(y + dy * t, b[1], b[3])];
}
/** Metres clockwise around a box to a point on its edge, from the corner in the south west. */
function around([x, y]: Vec2, [x0, y0, x1, y1]: Box): number {
  const [w, h] = [x1 - x0, y1 - y0];
  const d = [x - x0, y1 - y, x1 - x, y - y0];
  const side = d.indexOf(Math.min(...d));
  return side === 0 ? y - y0 : side === 1 ? h + x - x0 : side === 2 ? h + w + y1 - y : 2 * h + w + x1 - x;
}

/** How far back a coast is looked at to tell which way it goes on where the map ends. */
const TREND = 900;

/**
 * The sea inside of a large box: to the right of every coastline. Coasts that end before they reach the edge of the box go on
 * straight ahead, that far out only the horizon is left of them. Closed coastlines are islands.
 */
export function seaOf(pieces: readonly Vec2[][], box: Box): Vec2[][][] {
  const all = joinCoast(pieces);
  const closed = all.filter((c) => dist(c[0], c[c.length - 1]) < 0.05);
  const open = all.filter((c) => !closed.includes(c)).flatMap((coast) => {
    // Only the longest stretch inside of the box counts.
    const runs: Vec2[][] = [[]];
    for (const p of coast) inside(p, box) ? runs[runs.length - 1].push(p) : runs[runs.length - 1].length && runs.push([]);
    const run = runs.reduce((a, b) => (b.length > a.length ? b : a));
    if (run.length < 2) return [];
    const onward = (pts: Vec2[]): Vec2 => {
      const end = pts[pts.length - 1];
      const back = [...pts].reverse().find((p) => dist(p, end) > TREND) ?? pts[0];
      const l = dist(end, back) || 1;
      return leave(end, [(end[0] - back[0]) / l, (end[1] - back[1]) / l], box);
    };
    return [[onward([...run].reverse()), ...run, onward(run)]];
  });
  const total = 2 * (box[2] - box[0] + box[3] - box[1]);
  const corners: Vec2[] = [[box[0], box[1]], [box[0], box[3]], [box[2], box[3]], [box[2], box[1]]];
  const seas: Vec2[][] = [];
  const waiting = new Set(open);
  for (const first of open) {
    if (!waiting.has(first)) continue;
    const ring: Vec2[] = [];
    for (let coast = first; waiting.has(coast); ) {
      waiting.delete(coast);
      ring.push(...coast);
      // Along the edge of the box, with the sea still on the right, to the place where the next coast comes in.
      const from = around(coast[coast.length - 1], box);
      const ahead = (p: Vec2) => (around(p, box) - from + total) % total || total;
      const next = open.reduce((a, b) => (ahead(b[0]) < ahead(a[0]) ? b : a));
      ring.push(...corners.filter((c) => ahead(c) < ahead(next[0])).sort((a, b) => ahead(a) - ahead(b)));
      coast = next;
    }
    seas.push(ring);
  }
  const islands = closed.map((c) => c.slice(0, -1)).filter((c) => ringArea(c.flat()) > 0);
  return seas.map((ring) => [ring, ...islands.filter((c) => inRing(c[0][0], c[0][1], ring.flat()))]);
}

// ---- heights ----------------------------------------------------------------

/** Side of a square of the grid. */
const STEP = 14;
/** The grid reaches as far around the holes as everything else that is drawn. */
const MARGIN = 330;
/** Metres over which a flat coast falls to its beach. */
const DUNES = 70;
/** No dune and no gully begins closer to a hole or to a lawn than this, further away they grow to their full size. */
const LANE = 8;
const GROW = 30;

/**
 * `rise` is the height of the dunes between the holes in metres, below zero the depth of gullies.
 * `cliff` is the height of the cliffs above the sea, 0 for a flat coast.
 */
export type Lie = { rise: number; cliff: number };

/** Height of the sea on the scale of the course, whose own ground is around zero. */
export const seaLevel = (relief: number, cliff: number): number => -(cliff || 1.6) - relief;
/** A beach below cliffs lies this high above the sea. */
export const STRAND = 1;

/** Flat rings with their boxes, for asking many times how far away they are. */
class Near {
  private readonly rings: { r: Ring; b: Box }[];
  constructor(rings: readonly Ring[]) {
    this.rings = rings.map((r) => ({ r, b: ringBox(r) }));
  }
  /** Metres to the closest of them, 0 inside, at most `reach`. */
  at(x: number, y: number, reach: number): number {
    let d = reach;
    for (const { r, b } of this.rings) {
      if (x < b[0] - d || x > b[2] + d || y < b[1] - d || y > b[3] + d) continue;
      if (inRing(x, y, r)) return 0;
      d = Math.min(d, distToPath(x, y, r, true));
    }
    return d;
  }
}

/** Dunes or gullies between the holes and the way a flat coast goes down to the sea, as a grid of heights. The cliffs themselves are made by the game. */
export function landform(course: Omit<CourseData, "hills">, { rise, cliff }: Lie): Hills | undefined {
  const pts = course.holes.flatMap((h) => h.line);
  const x0 = Math.floor(Math.min(...pts.map((p) => p[0])) - MARGIN);
  const y0 = Math.floor(Math.min(...pts.map((p) => p[1])) - MARGIN);
  const w = Math.ceil((Math.max(...pts.map((p) => p[0])) + MARGIN - x0) / STEP) + 1;
  const h = Math.ceil((Math.max(...pts.map((p) => p[1])) + MARGIN - y0) / STEP) + 1;
  const seed = stringSeed(`${course.id}-dunes`) % 9973;
  const rings = (use: (a: Area) => boolean) => new Near(course.areas.filter(use).map((a) => a.r[0]));
  const sea = course.areas.filter((a) => a.k === "water" && a.z !== undefined);
  const wet = (x: number, y: number) => sea.some((a) => inArea(x, y, a.r));
  const coast = (x: number, y: number) => Math.min(DUNES, ...sea.map((a) => (inArea(x, y, a.r) ? 0 : Math.min(...a.r.map((r) => distToPath(x, y, r, true))))));
  const beaches = rings((a) => a.k === "sand");
  const played = rings((a) => ["fairway", "green", "tee", "bunker"].includes(a.k) || (a.k === "water" && a.z === undefined));
  const built = new Near(course.buildings.map((b) => b.r));
  const house = clubhouseOf(course as CourseData);
  const low = seaLevel(course.relief, 0) + course.relief + 0.4;

  const z: number[] = [];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const [x, y] = [x0 + i * STEP, y0 + j * STEP];
      let up = 0;
      const line = Math.min(...course.holes.map((q) => distToLine([x, y], q.line)));
      if (rise && line > 2 * LANE && !(line > 60 && wet(x, y))) {
        const free = Math.min(line - 2 * LANE, played.at(x, y, 90) - LANE, built.at(x, y, 60) - LANE, house ? dist([x, y], [house.x, house.y]) - 28 : 99);
        const grown = smoothstep(free / GROW);
        if (grown > 0) {
          const [u, v] = [x + 34 * noise2(x / 90, y / 90, seed + 3), y + 34 * noise2(x / 90, y / 90, seed + 4)];
          // Ridges along the lines where the noise changes its sign: long crests with hollows on both sides.
          const crest = (1 - Math.abs(noise2(u / 74, v / 74, seed))) ** 2;
          const hump = 0.5 + 0.5 * noise2(u / 41, v / 41, seed + 1);
          up = rise * grown * (rise > 0 ? smoothstep(crest * 1.15) * (0.55 + 0.6 * hump) : smoothstep((crest - 0.2) / 0.7));
        }
      }
      if (sea.length && !cliff) {
        const off = Math.min(beaches.at(x, y, DUNES), coast(x, y));
        if (off < DUNES) up = low + (up - low) * smoothstep(off / DUNES);
      }
      z.push(Math.round(up * 10));
    }
  return z.some((v) => v) ? { x: x0, y: y0, step: STEP, w, z } : undefined;
}

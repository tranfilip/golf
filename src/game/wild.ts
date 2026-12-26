/**
 * Where nobody mows: the tall golden grass far from every line of play. Around a few courses the map shows the rough that
 * is mown, there the tall grass begins right behind it, and on links it knows the heaths. Everywhere else it stands in
 * islands between the holes and along the edge of the course. There is none on a steep bank or at its foot: a ball that is
 * hit out of it is too slow to get up there and would come back to the same place again and again.
 *
 * It is worked out once on a coarse grid as metres to the edge of the tall grass, positive in it. The grid is fixed to the
 * course, so the same grass is seen from every hole, and rounded so smoothly that no edge shows it.
 */
import type { Area, CourseData, CourseLine, Theme } from "./course/types.ts";
import { boxesTouch, clamp, distToSegment, inArea, noise2, ringArea, ringBox, smoothstep, type Box, type FlatRing } from "./geom.ts";

const STEP = 4;
/** Metres the grid knows, on both sides of the edge, and the numbers in it for one metre. */
const KNOWN = 12;
const SCALE = 10;

/** How many metres of mown rough there are at least next to everything that is played or driven on. */
type Room = { line: number; fairway: number; green: number; tee: number; bunker: number; path: number };
const ROOM = {
  usual: { line: 21, fairway: 9, green: 12, tee: 6, bunker: 3, path: 1.6 },
  /** Where the map knows the rough itself. Only the way from the tee to the fairway is often missing there. */
  mapped: { line: 11, fairway: 4, green: 6, tee: 3.5, bunker: 1.6, path: 1 },
  heath: { line: 12, fairway: 5, green: 7, tee: 3.5, bunker: 2, path: 1.2 },
} as const satisfies Record<string, Room>;
const KINDS = ["line", "fairway", "green", "tee", "bunker", "path"] as const;
/** All of this has its own ground, the tall grass ends there. */
const OTHER: ReadonlySet<Area["k"]> = new Set(["water", "forest", "field", "wetland", "parking", "sand"]);
/** Share of the open ground that is left to itself: 0 is about a half of it, 1 all of it. */
const WILD: Partial<Record<Theme, number>> = { links: 0.5, cliffs: 0.45, maquis: 0.2, vines: 0.1, winter: 0, heap: 0.35, rocks: 0.15 };
const USUAL = 0.12;
/** On this much mown rough for each square metre of fairway the map is thought to know all of it. */
const COMPLETE = 0.8;
/** Metres the ground may climb for each metre of the way, looking at places about ten metres away. */
const CLIMB = 0.29;
const AROUND = [[2, 1], [1, 2], [2, 2], [3, 0]].flatMap(([a, b]) => [[a, b], [-b, a], [-a, -b], [b, -a]]).map(([i, j]) => ({ i, j, far: Math.hypot(i, j) * STEP }));

/** Numbers of the grid, row by row from the south west. It can be prepared elsewhere and handed over. */
export type WildData = Int8Array;

export class Wild {
  readonly data: WildData;
  private readonly x: number;
  private readonly y: number;
  private readonly w: number;
  private readonly h: number;

  /**
   * @param box   the ground around the hole that can be seen
   * @param paths those that are really there, some of them were laid by the game
   * @param base  height of the land
   */
  constructor(course: CourseData, box: Box, seed: number, paths: readonly { line: CourseLine }[], base: (x: number, y: number) => number, ready?: WildData) {
    this.x = Math.floor(box[0] / STEP) - 2;
    this.y = Math.floor(box[1] / STEP) - 2;
    this.w = Math.ceil(box[2] / STEP) + 3 - this.x;
    this.h = Math.ceil(box[3] / STEP) + 3 - this.y;
    this.data = ready ?? this.grow(course, seed, paths, base);
  }

  /** Metres into the tall grass, negative where the grass is mown. */
  at(x: number, y: number): number {
    const { data, w, h } = this;
    const [u, v] = [x / STEP - this.x, y / STEP - this.y];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    if (i < 1 || j < 1 || i > w - 3 || j > h - 3) return -KNOWN;
    const [a, b] = [u - i, v - j];
    let sum = 0;
    for (let q = -1; q <= 2; q++) {
      const row = (j + q) * w + i;
      sum += weight(q, b) * (weight(-1, a) * data[row - 1] + weight(0, a) * data[row] + weight(1, a) * data[row + 1] + weight(2, a) * data[row + 2]);
    }
    return sum / SCALE;
  }

  private grow(course: CourseData, seed: number, paths: readonly { line: CourseLine }[], base: (x: number, y: number) => number): WildData {
    const { x, y, w, h } = this;
    const n = w * h;
    const most = ROOM.usual.line + KNOWN + 6;
    const around: Box = [x * STEP - most, y * STEP - most, (x + w) * STEP + most, (y + h) * STEP + most];
    const none = () => new Float32Array(n).fill(most);
    const inside = new Uint8Array(n);
    const near = Object.fromEntries(KINDS.map((k) => [k, none()])) as Record<(typeof KINDS)[number], Float32Array>;
    const [other, rough, heath, edge] = [none(), none(), none(), none()];
    /** Keeps the distance to a line or an outline in every place of the grid close to it. */
    const draw = (into: Float32Array, p: FlatRing, closed: boolean, reach: number, half = 0) => {
      for (let b = closed ? 0 : 2, a = closed ? p.length - 2 : 0; b < p.length; a = b, b += 2) {
        const [ax, ay, bx, by] = [p[a], p[a + 1], p[b], p[b + 1]];
        const far = reach + half;
        const [i0, i1] = [Math.max(0, Math.ceil((Math.min(ax, bx) - far) / STEP) - x), Math.min(w - 1, Math.floor((Math.max(ax, bx) + far) / STEP) - x)];
        const [j0, j1] = [Math.max(0, Math.ceil((Math.min(ay, by) - far) / STEP) - y), Math.min(h - 1, Math.floor((Math.max(ay, by) + far) / STEP) - y)];
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) into[j * w + i] = Math.min(into[j * w + i], distToSegment((x + i) * STEP, (y + j) * STEP, ax, ay, bx, by) - half);
      }
    };
    /** The same for an area, with the distance below zero in it. */
    const fill = (into: Float32Array, rings: readonly FlatRing[], reach: number) => {
      const own = none();
      for (const r of rings) draw(own, r, true, reach);
      const b = ringBox(rings[0]);
      for (let j = Math.max(0, Math.floor(b[1] / STEP) - y - 1); j < Math.min(h, Math.ceil(b[3] / STEP) - y + 2); j++)
        for (let i = Math.max(0, Math.floor(b[0] / STEP) - x - 1); i < Math.min(w, Math.ceil(b[2] / STEP) - x + 2); i++) if (inArea((x + i) * STEP, (y + j) * STEP, rings)) own[j * w + i] *= -1;
      for (let i = 0; i < n; i++) if (own[i] < into[i]) into[i] = own[i];
    };

    const size = { rough: 0, fairway: 0 };
    for (const { k, r } of course.areas) {
      if (k === "rough" || k === "fairway") size[k] += Math.abs(ringArea(r[0]));
      if (!boxesTouch(ringBox(r[0]), around)) continue;
      if (k === "fairway" || k === "green" || k === "tee" || k === "bunker") fill(near[k], r, ROOM.usual[k] + KNOWN + 4);
      else if (k === "rough") fill(rough, r, KNOWN);
      else if (k === "heath") fill(heath, r, KNOWN);
      else if (OTHER.has(k)) fill(other, r, KNOWN);
    }
    for (const { line } of course.holes) draw(near.line, line.flat(), false, most);
    for (const { line } of paths) draw(near.path, line.p, false, KNOWN + 2, line.w / 2);
    for (const l of course.lines) if (l.k === "rail" || l.k === "stream") draw(other, l.p, false, KNOWN, l.w / 2);
    for (const m of course.landmarks ?? []) {
      const [c, s] = [(Math.cos(m.turn) * m.l) / 2, (Math.sin(m.turn) * m.l) / 2];
      draw(other, [m.x - c, m.y - s, m.x + c, m.y + s], false, KNOWN, m.w / 2 + 1.5);
    }
    for (const r of course.outline) {
      draw(edge, r, true, most);
      for (let i = 0; i < n; i++) if (!inside[i] && inArea((x + (i % w)) * STEP, (y + Math.floor(i / w)) * STEP, [r])) inside[i] = 1;
    }

    const land = Float32Array.from({ length: n }, (_, i) => base((x + (i % w)) * STEP, (y + Math.floor(i / w)) * STEP));
    const climb = (i: number) => {
      const [u, v] = [i % w, Math.floor(i / w)];
      let most = 0;
      for (const o of AROUND) if (u + o.i >= 0 && u + o.i < w && v + o.j >= 0 && v + o.j < h) most = Math.max(most, (land[i + o.j * w + o.i] - land[i]) / o.far);
      return most;
    };

    const mapped = size.rough > size.fairway * COMPLETE;
    const share = mapped ? 0.85 : ((course.theme && WILD[course.theme]) ?? USUAL);
    const data = new Int8Array(n);
    for (let i = 0; i < n; i++) {
      const [px, py] = [(x + (i % w)) * STEP, (y + Math.floor(i / w)) * STEP];
      // Here the mower comes a little further, there it turns earlier.
      const loose = 3.5 * noise2(px / 43, py / 43, seed + 61);
      const free = (room: Room) => {
        let d = Infinity;
        for (const k of KINDS) d = Math.min(d, near[k][i] - room[k] - (k === "path" || k === "bunker" ? 0 : loose));
        return d;
      };
      // Islands of all sizes. Along the edge of the course they grow together, beyond it there are only a few.
      const lot = share + (inside[i] ? 0.45 * (1 - smoothstep(edge[i] / 26)) : 0.3 - 0.75 * smoothstep(edge[i] / 30));
      const island = (0.72 * noise2(px / 37, py / 37, seed + 62) + 0.38 * noise2(px / 15, py / 15, seed + 63) + lot) * 20;
      let d = Math.min(free(ROOM.usual), island);
      if (mapped) d = Math.max(d, Math.min(free(ROOM.mapped), island));
      if (heath[i] < KNOWN) d = Math.max(d, Math.min(free(ROOM.heath), -heath[i]));
      // Whatever is mapped as mown is mown.
      d = Math.min(d, rough[i], other[i]);
      if (d > 0) d = Math.min(d, (CLIMB - climb(i)) * 40);
      data[i] = Math.round(clamp(d, -KNOWN, KNOWN) * SCALE);
    }
    return data;
  }
}

/** Shares of the four neighbours in a row, those of a cubic spline: it runs past the numbers, but without any bend. */
function weight(q: number, t: number): number {
  const s = 1 - t;
  return q === -1 ? (s * s * s) / 6 : q === 0 ? (3 * t * t * t - 6 * t * t + 4) / 6 : q === 1 ? (3 * s * s * s - 6 * s * s + 4) / 6 : (t * t * t) / 6;
}

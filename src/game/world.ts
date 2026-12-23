/**
 * One playable hole cut out of the course data: ground type, heights, trees and
 * boundaries. No Three.js in here, so the rules can be tested in plain Node.
 *
 * Frame: x east, y north, z up, all in metres.
 */
import type { Area, CourseData, CourseLine, HoleData, TreeKind } from "./course/types.ts";
import {
  boxesTouch, clamp, distToLine, distToPath, distToSegment, inArea, inRing, noise2, ringBox, ringCentroid, rng,
  smoothstep, stringSeed, type Box, type Vec2,
} from "./geom.ts";
import { Surf, type SurfId } from "./surface.ts";

/** Playable margin around the hole line. Anything beyond is out of bounds. */
export const PLAY_MARGIN = 85;
const VIEW_MARGIN = 240;
const TILE = 16;
const FRINGE = 1.6;
const SEMI = 3;
const BANK = 7;
const STREAM_BANK = 3.5;
/** The mapped boundary is only roughly accurate, so the stakes stand a little outside it. */
const OUT_TOLERANCE = 5;

export type Shape = { area: Area; box: Box; level: number; gx: number; gy: number; cx: number; cy: number; gz: number };
export type Stream = { line: CourseLine; box: Box };
export type Tree = { x: number; y: number; z: number; kind: TreeKind; s: number };
/** Part of a shape next to a tile. No edges means that the whole tile lies inside. */
type Piece = { s: Shape; edges: Float32Array | null };
/** Edges of nearby lines: ax, ay, bx, by, half width. */
type Tile = { shapes: Piece[]; streams: Float32Array; paths: Float32Array };

const FAR = 99;
/** No feature shapes the ground further away than this. */
const REACH = 9;

export class HoleWorld {
  readonly box: Box;
  readonly view: Box;
  readonly shapes: Shape[];
  readonly streams: Stream[];
  readonly paths: Stream[];
  readonly trees: Tree[];
  readonly green: Shape;
  readonly outline: number[][];

  private readonly w: number;
  private readonly h: number;
  private readonly heights: Float32Array;
  private readonly surf: Uint8Array;
  private readonly tiles = new Map<number, Tile>();
  private readonly seed: number;
  private readonly treeGrid = new Map<number, Tree[]>();

  readonly course: CourseData;
  readonly hole: HoleData;

  constructor(course: CourseData, hole: HoleData) {
    this.course = course;
    this.hole = hole;
    const line = ringBox(hole.line.flat());
    this.box = [
      Math.floor(line[0] - PLAY_MARGIN), Math.floor(line[1] - PLAY_MARGIN),
      Math.ceil(line[2] + PLAY_MARGIN), Math.ceil(line[3] + PLAY_MARGIN),
    ];
    this.view = [line[0] - VIEW_MARGIN, line[1] - VIEW_MARGIN, line[2] + VIEW_MARGIN, line[3] + VIEW_MARGIN];
    this.seed = stringSeed(course.id) % 10007;
    this.outline = course.outline;

    this.shapes = course.areas
      .filter((a) => a.k !== "parking")
      .map((area) => this.shape(area))
      .filter((s) => boxesTouch(s.box, this.view));
    const cut = (k: (l: CourseLine) => boolean) =>
      course.lines.filter(k).map((l) => ({ line: l, box: ringBox(l.p) })).filter((s) => boxesTouch(s.box, this.view));
    this.streams = cut((l) => l.k === "stream");
    this.paths = cut((l) => l.k === "path" || l.k === "road");
    this.green = this.shapes.find((s) => s.area.k === "green" && inArea(hole.pin[0], hole.pin[1], s.area.r))!;
    if (!this.green) throw new Error(`Hole ${hole.n} has no green under the pin`);

    this.w = this.box[2] - this.box[0] + 1;
    this.h = this.box[3] - this.box[1] + 1;
    this.heights = new Float32Array(this.w * this.h);
    this.surf = new Uint8Array(this.w * this.h);
    for (let j = 0, i = 0; j < this.h; j++)
      for (let k = 0; k < this.w; k++, i++) {
        const x = this.box[0] + k;
        const y = this.box[1] + j;
        this.heights[i] = this.exactHeight(x, y);
        this.surf[i] = this.exactSurface(x, y);
      }

    this.trees = [];
    const t = course.trees;
    for (let i = 0; i < t.length; i += 4) {
      const [x, y] = [t[i], t[i + 1]];
      if (x < this.view[0] || x > this.view[2] || y < this.view[1] || y > this.view[3]) continue;
      const tree: Tree = { x, y, z: this.height(x, y), kind: t[i + 2] as TreeKind, s: t[i + 3] };
      this.trees.push(tree);
      if (this.inside(x, y)) {
        const key = this.tileKey(x, y);
        const list = this.treeGrid.get(key);
        if (list) list.push(tree);
        else this.treeGrid.set(key, [tree]);
      }
    }
  }

  // ---- lookups used every simulation step ----------------------------------

  inside(x: number, y: number): boolean {
    return x >= this.box[0] && y >= this.box[1] && x < this.box[2] && y < this.box[3];
  }

  /** Smooth ground height. */
  height(x: number, y: number): number {
    if (!this.inside(x, y)) return this.exactHeight(x, y);
    const fx = x - this.box[0];
    const fy = y - this.box[1];
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const u = fx - i;
    const v = fy - j;
    const at = j * this.w + i;
    const g = this.heights;
    return (g[at] * (1 - u) + g[at + 1] * u) * (1 - v) + (g[at + this.w] * (1 - u) + g[at + this.w + 1] * u) * v;
  }

  /** Slope of the ground (dz/dx, dz/dy). */
  slope(x: number, y: number): Vec2 {
    const e = 0.75;
    return [
      (this.height(x + e, y) - this.height(x - e, y)) / (2 * e),
      (this.height(x, y + e) - this.height(x, y - e)) / (2 * e),
    ];
  }

  surfaceAt(x: number, y: number): SurfId {
    if (!this.inside(x, y)) return this.exactSurface(x, y);
    // Edges of greens and ponds matter, so look closer where neighbouring cells differ.
    const i = Math.floor(x - this.box[0]);
    const j = Math.floor(y - this.box[1]);
    const at = j * this.w + i;
    const a = this.surf[at];
    if (a === this.surf[at + 1] && a === this.surf[at + this.w] && a === this.surf[at + this.w + 1]) return a as SurfId;
    return this.exactSurface(x, y);
  }

  isOut(x: number, y: number): boolean {
    if (!this.inside(x, y)) return true;
    for (const r of this.outline) if (inRing(x, y, r)) return false;
    for (const r of this.outline) if (distToPath(x, y, r, true) < OUT_TOLERANCE) return false;
    return true;
  }

  treesNear(x: number, y: number): readonly Tree[] {
    const out: Tree[] = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const list = this.treeGrid.get(this.tileKey(x + i * 5, y + j * 5));
        if (list) for (const t of list) if (!out.includes(t)) out.push(t);
      }
    return out;
  }

  /** Playable spot next to the water, on the way back towards where the ball came from. */
  dropPoint(entry: Vec2, from: Vec2): Vec2 {
    const d = Math.hypot(from[0] - entry[0], from[1] - entry[1]);
    if (d < 1) return from;
    const u: Vec2 = [(from[0] - entry[0]) / d, (from[1] - entry[1]) / d];
    for (let s = 1.5; s < d; s += 1) {
      for (const side of [0, 3, -3, 7, -7]) {
        const x = entry[0] + u[0] * s - u[1] * side;
        const y = entry[1] + u[1] * s + u[0] * side;
        const k = this.surfaceAt(x, y);
        if (k === Surf.Water || k === Surf.Bunker || k === Surf.Wetland || this.isOut(x, y)) continue;
        if (this.waterDistance(x, y) > 1.6 && !this.treesNear(x, y).some((t) => Math.hypot(t.x - x, t.y - y) < 3.2)) return [x, y];
      }
    }
    return from;
  }

  // ---- exact evaluation from the polygons ----------------------------------

  private tileKey(x: number, y: number): number {
    return (Math.floor(x / TILE) + 4096) * 8192 + Math.floor(y / TILE) + 4096;
  }

  /** Shapes that can influence anything inside the tile, reduced to the edges that matter. */
  private tile(x: number, y: number): Tile {
    const key = this.tileKey(x, y);
    let t = this.tiles.get(key);
    if (!t) {
      const tx = Math.floor(x / TILE) * TILE + TILE / 2;
      const ty = Math.floor(y / TILE) * TILE + TILE / 2;
      const reach = TILE * 0.71 + REACH;
      const b: Box = [tx - reach, ty - reach, tx + reach, ty + reach];
      const shapes: Piece[] = [];
      for (const s of this.shapes) {
        if (!boxesTouch(s.box, b)) continue;
        const near: number[] = [];
        for (const r of s.area.r)
          for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
            if (distToSegment(tx, ty, r[j], r[j + 1], r[i], r[i + 1]) < reach) near.push(r[j], r[j + 1], r[i], r[i + 1]);
        if (near.length) shapes.push({ s, edges: new Float32Array(near) });
        else if (inArea(tx, ty, s.area.r)) shapes.push({ s, edges: null });
      }
      const cut = (list: Stream[]) => {
        const near: number[] = [];
        for (const { line, box } of list) {
          if (!boxesTouch(box, b)) continue;
          const p = line.p;
          for (let i = 2; i < p.length; i += 2)
            if (distToSegment(tx, ty, p[i - 2], p[i - 1], p[i], p[i + 1]) < reach + line.w)
              near.push(p[i - 2], p[i - 1], p[i], p[i + 1], line.w / 2);
        }
        return new Float32Array(near);
      };
      t = { shapes, streams: cut(this.streams), paths: cut(this.paths) };
      this.tiles.set(key, t);
    }
    return t;
  }

  private contains(p: Piece, x: number, y: number): boolean {
    if (!p.edges) return true;
    const b = p.s.box;
    return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inArea(x, y, p.s.area.r);
  }

  /** Signed distance to a shape, negative inside, cut off at `reach` outside. */
  private signed(p: Piece, x: number, y: number, reach: number): number {
    const e = p.edges;
    if (!e) return -FAR;
    const b = p.s.box;
    if (x < b[0] - reach || x > b[2] + reach || y < b[1] - reach || y > b[3] + reach) return FAR;
    let d = FAR;
    for (let i = 0; i < e.length; i += 4) d = Math.min(d, distToSegment(x, y, e[i], e[i + 1], e[i + 2], e[i + 3]));
    return inArea(x, y, p.s.area.r) ? -d : d;
  }

  private lineSide(e: Float32Array, x: number, y: number): number {
    let best = FAR;
    for (let i = 0; i < e.length; i += 5)
      best = Math.min(best, distToSegment(x, y, e[i], e[i + 1], e[i + 2], e[i + 3]) - e[i + 4]);
    return best;
  }

  waterDistance(x: number, y: number): number {
    const t = this.tile(x, y);
    let d = this.lineSide(t.streams, x, y);
    for (const p of t.shapes) if (p.s.area.k === "water") d = Math.min(d, this.signed(p, x, y, REACH));
    return d;
  }

  distanceTo(kind: Area["k"], x: number, y: number): number {
    let d = FAR;
    for (const p of this.tile(x, y).shapes) if (p.s.area.k === kind) d = Math.min(d, this.signed(p, x, y, REACH));
    return d;
  }

  exactSurface(x: number, y: number): SurfId {
    const t = this.tile(x, y);
    const onPath = this.lineSide(t.paths, x, y) < 0;
    if (!onPath && this.lineSide(t.streams, x, y) < 0) return Surf.Water;
    let fairway = FAR;
    let green = FAR;
    let best: SurfId = Surf.Rough;
    let tee = false;
    for (const p of t.shapes) {
      const k = p.s.area.k;
      if (k === "fairway") fairway = Math.min(fairway, this.signed(p, x, y, SEMI));
      else if (k === "green") green = Math.min(green, this.signed(p, x, y, FRINGE));
      else if (this.contains(p, x, y)) {
        if (k === "water") return Surf.Water;
        if (k === "bunker") best = Surf.Bunker;
        else if (k === "tee") tee = true;
        else if (best === Surf.Rough)
          best = k === "wetland" ? Surf.Wetland : k === "field" ? Surf.Field : Surf.Forest;
      }
    }
    if (green < 0) return Surf.Green;
    if (best === Surf.Bunker) return best;
    if (tee) return Surf.Tee;
    if (green < FRINGE) return Surf.Fringe;
    if (onPath) return Surf.Path;
    if (fairway < 0) return Surf.Fairway;
    if (fairway < SEMI) return Surf.Semi;
    return best;
  }

  /** Undulation without any golf features. */
  base(x: number, y: number): number {
    const r = this.course.relief;
    return r * (0.78 * noise2(x / 150, y / 150, this.seed) + 0.22 * noise2(x / 58, y / 58, this.seed + 1));
  }

  exactHeight(x: number, y: number): number {
    const t = this.tile(x, y);
    let h = this.base(x, y);
    let sand = FAR;
    let bank = BANK;
    for (const p of t.shapes) {
      const s = p.s;
      if (s.area.k === "green") {
        const d = this.signed(p, x, y, 8);
        if (d < 8) {
          // Next to a green the bank is short and steep, so that the green itself stays level.
          bank = Math.min(bank, 2 + (BANK - 2) * smoothstep(Math.max(0, d) / 8));
          const top =
            s.gz + (x - s.cx) * s.gx + (y - s.cy) * s.gy + 0.13 * noise2(x / 9, y / 9, this.seed + 2);
          h += (top - h) * smoothstep(1 - Math.max(0, d) / 8);
        }
      } else if (s.area.k === "tee") {
        const d = this.signed(p, x, y, 3);
        if (d < 3) h += (s.gz - h) * smoothstep(1 - Math.max(0, d) / 3);
      } else if (s.area.k === "bunker") sand = Math.min(sand, this.signed(p, x, y, 2));
    }
    if (sand < 0) h -= 0.7 * smoothstep(-sand / 2.4) - 0.1;
    else if (sand < 2) h += 0.1 * smoothstep(1 - sand / 2);

    if (t.streams.length) {
      const d = this.lineSide(t.streams, x, y);
      if (d < STREAM_BANK) {
        const bridge = smoothstep(this.lineSide(t.paths, x, y) / 1.5);
        const deep = 0.55 * (1 - easeOut(Math.max(0, d) / STREAM_BANK));
        h -= deep * bridge;
      }
    }
    for (const p of t.shapes) {
      const s = p.s;
      if (s.area.k !== "water") continue;
      const d = this.signed(p, x, y, bank);
      if (d <= 0) return s.level;
      if (d < bank) h = s.level + (Math.max(h, s.level + 0.3) - s.level) * easeOut(d / bank);
    }
    return h;
  }

  private shape(area: Area): Shape {
    const r = area.r[0];
    const [cx, cy] = ringCentroid(r);
    const s: Shape = { area, box: ringBox(r), level: 0, gx: 0, gy: 0, cx, cy, gz: 0 };
    if (area.k === "water") {
      let low = Infinity;
      for (let i = 0; i < r.length; i += 2) {
        if (r[i] < this.view[0] || r[i] > this.view[2] || r[i + 1] < this.view[1] || r[i + 1] > this.view[3]) continue;
        low = Math.min(low, this.base(r[i], r[i + 1]));
      }
      s.level = (low === Infinity ? this.base(cx, cy) : low) - 0.45;
    } else if (area.k === "green") {
      // A gentle tilt, mostly falling towards the side the ball comes from.
      const rand = rng(Math.round(cx * 13 + cy * 7) + this.seed);
      const l = this.hole.line;
      const own = inArea(this.hole.pin[0], this.hole.pin[1], area.r);
      const a = own ? Math.atan2(cy - l[l.length - 2][1], cx - l[l.length - 2][0]) : rand() * 6.28;
      const dir = a + (rand() - 0.5) * 1.8;
      const tilt = 0.012 + rand() * 0.012;
      s.gx = Math.cos(dir) * tilt;
      s.gy = Math.sin(dir) * tilt;
      s.gz = this.base(cx, cy) + 0.45;
    } else if (area.k === "tee") s.gz = this.base(cx, cy) + 0.4;
    return s;
  }

  /** Distance to the hole line, used for the level of detail. */
  lineDistance(x: number, y: number): number {
    return distToLine([x, y], this.hole.line);
  }
}

const easeOut = (t: number) => {
  const c = 1 - clamp(t, 0, 1);
  return 1 - c * c;
};

/**
 * Where the edges on the ground are, exactly as they are drawn. The outlines of a map have corners that the picture cuts
 * round, the shaders read them from maps with one point for each metre, and paths are laid along a curve and get lost in
 * the grass. All of that moves an edge, in a corner by up to half a metre. So the picture and the rules both start from
 * what is in here: `terrain.ts` hands these very maps and strips to the graphics chip, and `HoleWorld.surfaceAt` reads
 * them the way the shaders do. A ball lies in the sand where the player sees sand.
 */
import type { AreaKind, CourseLine } from "./course/types.ts";
import { boxesTouch, distToSegment, inArea, resample, ringBox, roundCorners, spline, type Box, type FlatRing, type Vec2 } from "./geom.ts";
import { creepAt } from "./puddles.ts";
import { APRON, FIRST_CUT } from "./surface.ts";

/** Bytes hold metres from the bank: (metres + 2) * SHORE_SCALE. Row 0 is the south edge. */
export type ShoreMap = { data: Uint8Array; w: number; h: number; x: number; y: number };
export const SHORE_SCALE = 25;
/** Bytes of the turf map hold signed metres from an edge, 128 lies right on it and less is inside. */
export const TURF_SCALE = 20;
/** Metres around the hole in which the shader still knows the banks. */
export const MARGIN = 12;
/** Everything that is mown or raked, in the order of the four bytes that the turf map has for each metre. */
export const TURF = ["fairway", "green", "bunker", "tee"] as const satisfies readonly AreaKind[];

/** How far from a sharp corner of a lawn, a bunker or a path its rounding begins, in metres. */
const ROUND = { fairway: 3, green: 2.5, bunker: 2, tee: 1.8, path: 4.5 } as const;
/** Paths are bent even where they turn by only ten degrees, their light border shows every kink. */
const GENTLE = 0.985;
/** How uneven the edges are. Gravel gets lost in the grass, asphalt hardly does. */
export const UNEVEN = { path: 1, road: 0.45, stream: 0.45, rail: 0 } as const satisfies Record<CourseLine["k"], number>;
/** How many metres the edge of a path wanders for the clouds of grain.ts, which go from about -0.4 to 0.4. */
export const CREEP = 0.34;
/** Strips are this much wider than they should be, in metres. The shader takes the rest away again and leaves an uneven edge. */
export const FRAY = 0.12;

/** Side of the blocks in which the maps are worked out. */
const CELL = 8;

/** The two maps from which the shaders draw every bank and the edge of every lawn. Whoever asks for a place before the whole maps are needed gets the blocks around it only. */
export class Edges {
  private readonly x: number;
  private readonly y: number;
  private readonly w: number;
  private readonly h: number;
  private readonly across: number;
  private maps: { shore: Uint8Array; turf: Uint8Array } | null = null;
  /** For each block 1 when its banks are known, 2 when its lawns are. */
  private done = new Uint8Array(0);
  private areas: { slot: number; rings: number[][]; box: Box }[] | null = null;
  private readonly shapes: readonly { area: { k: AreaKind; r: readonly FlatRing[] } }[];
  private readonly bank: (x: number, y: number) => number;
  /** What `lawnsAt` has found, always in the same place: it is asked in every step of a ball. */
  private readonly found = new Float64Array(4);

  /** @param bank metres to the water, negative in it */
  constructor(view: Box, shapes: readonly { area: { k: AreaKind; r: readonly FlatRing[] } }[], bank: (x: number, y: number) => number) {
    this.x = Math.floor(view[0]) - MARGIN;
    this.y = Math.floor(view[1]) - MARGIN;
    this.w = Math.ceil(view[2]) + MARGIN - this.x;
    this.h = Math.ceil(view[3]) + MARGIN - this.y;
    this.across = Math.ceil(this.w / CELL);
    this.shapes = shapes;
    this.bank = bank;
  }

  /** The whole maps for the picture. */
  all(): { shore: ShoreMap; turf: Uint8Array } {
    const { x, y, w, h } = this;
    const maps = this.made();
    for (let j = 0; j < h; j += CELL) for (let i = 0; i < w; i += CELL) this.know(i, j, 3);
    return { shore: { data: maps.shore, w, h, x, y }, turf: maps.turf };
  }

  /** Takes over maps that have been worked out elsewhere. */
  take({ shore, turf }: { shore: ShoreMap; turf: Uint8Array }): void {
    this.maps = { shore: shore.data, turf };
    this.done = new Uint8Array(this.across * Math.ceil(this.h / CELL)).fill(3);
  }

  /** Whether the maps reach that far. */
  covers(x: number, y: number): boolean {
    return x >= this.x + 1 && y >= this.y + 1 && x < this.x + this.w - 2 && y < this.y + this.h - 2;
  }

  /** Metres to the drawn bank, negative in the water: straight lines between four points of the map. */
  bankAt(x: number, y: number): number {
    const { w } = this;
    const u = x - this.x;
    const v = y - this.y;
    const i = Math.floor(u);
    const j = Math.floor(v);
    this.knowAround(i, j, i + 1, j + 1, 1);
    const map = this.maps!.shore;
    const at = j * w + i;
    const s = u - i;
    const t = v - j;
    return 2 - ((map[at] * (1 - s) + map[at + 1] * s) * (1 - t) + (map[at + w] * (1 - s) + map[at + w + 1] * s) * t) / SHORE_SCALE;
  }

  /**
   * Metres to the drawn edges of the fairway, the green, the sand and the tee, negative inside of them. Close to one of
   * them it is a spline through sixteen points of the map, elsewhere straight lines will do, see `smoothly` in Ground.tsx.
   * The next call writes over what comes back.
   */
  lawnsAt(x: number, y: number): Float64Array {
    const { w, found } = this;
    const u = x - this.x;
    const v = y - this.y;
    const i = Math.floor(u);
    const j = Math.floor(v);
    this.knowAround(i - 1, j - 1, i + 2, j + 2, 2);
    const map = this.maps!.turf;
    const s = u - i;
    const t = v - j;
    const at = (j * w + i) * 4;
    const row = w * 4;
    for (let k = 0; k < 4; k++)
      found[k] = ((map[at + k] * (1 - s) + map[at + 4 + k] * s) * (1 - t) + (map[at + row + k] * (1 - s) + map[at + row + 4 + k] * s) * t - 128) / TURF_SCALE;
    if (!nearEdge(found)) return found;
    found.fill(0);
    for (let q = -1; q <= 2; q++)
      for (let p = -1; p <= 2; p++) {
        const share = spline(q, t) * spline(p, s);
        for (let k = 0; k < 4; k++) found[k] += share * map[at + q * row + p * 4 + k];
      }
    for (let k = 0; k < 4; k++) found[k] = (found[k] - 128) / TURF_SCALE;
    return found;
  }

  private made(): { shore: Uint8Array; turf: Uint8Array } {
    if (this.maps) return this.maps;
    const { w, h } = this;
    this.done = new Uint8Array(this.across * Math.ceil(h / CELL));
    return (this.maps = { shore: new Uint8Array(w * h), turf: new Uint8Array(w * h * 4).fill(255) });
  }

  private knowAround(i0: number, j0: number, i1: number, j1: number, what: 1 | 2): void {
    this.made();
    const a = i0 - (i0 % CELL);
    const b = j0 - (j0 % CELL);
    const c = i1 - (i1 % CELL);
    const d = j1 - (j1 % CELL);
    this.know(a, b, what);
    if (c !== a) this.know(c, b, what);
    if (d !== b) this.know(a, d, what);
    if (c !== a && d !== b) this.know(c, d, what);
  }

  /** Works out the block that begins at this point of the map, unless it is there already. */
  private know(i: number, j: number, what: 1 | 2 | 3): void {
    const at = (j / CELL) * this.across + i / CELL;
    const open = what & ~this.done[at];
    if (!open) return;
    this.done[at] |= what;
    if (open & 1) this.banks(i, j);
    if (open & 2) this.lawns(i, j);
  }

  private banks(i: number, j: number): void {
    const { x, y, w, h } = this;
    const { shore } = this.maps!;
    // Whole blocks far from any bank need a single look only.
    const d = this.bank(x + i + CELL / 2, y + j + CELL / 2);
    const flat = d > 8.5 ? 0 : d < -14 ? 255 : -1;
    for (let v = j; v < Math.min(h, j + CELL); v++)
      for (let u = i; u < Math.min(w, i + CELL); u++)
        shore[v * w + u] = flat >= 0 ? flat : Math.max(0, Math.min(255, Math.round((2 - this.bank(x + u, y + v)) * SHORE_SCALE)));
  }

  private lawns(i: number, j: number): void {
    const { x, y, w, h } = this;
    const { turf } = this.maps!;
    const areas = (this.areas ??= this.shapes.flatMap(({ area: { k, r } }) => {
      const slot = TURF.indexOf(k as (typeof TURF)[number]);
      if (slot < 0) return [];
      const rings = r.map((ring) => roundCorners(ring, ROUND[TURF[slot]], true));
      return [{ slot, rings, box: ringBox(rings[0]) }];
    }));
    const reach = 127 / TURF_SCALE;
    const wide = reach + CELL * 0.71 + 0.1;
    const [cx, cy] = [x + i + CELL / 2, y + j + CELL / 2];
    const around: Box = [cx - wide, cy - wide, cx + wide, cy + wide];
    for (const { slot, rings, box } of areas) {
      if (!boxesTouch(box, around)) continue;
      // Only edges close to the block matter. Without any, all of it lies on one side.
      const edges: number[] = [];
      for (const r of rings)
        for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2)
          if (distToSegment(cx, cy, r[b], r[b + 1], r[a], r[a + 1]) < wide) edges.push(r[b], r[b + 1], r[a], r[a + 1]);
      if (!edges.length && !inArea(cx, cy, rings)) continue;
      for (let v = j; v < Math.min(h, j + CELL); v++)
        for (let u = i; u < Math.min(w, i + CELL); u++) {
          const [px, py] = [x + u, y + v];
          let d = reach;
          for (let e = 0; e < edges.length; e += 4) d = Math.min(d, distToSegment(px, py, edges[e], edges[e + 1], edges[e + 2], edges[e + 3]));
          const at = (v * w + u) * 4 + slot;
          turf[at] = Math.min(turf[at], Math.max(0, Math.min(255, Math.round(128 + (inArea(px, py, rings) ? -d : d) * TURF_SCALE))));
        }
    }
  }
}

/** For each kind of edge the middle of the strip in which it matters, and half of its width. The shader of the ground goes by the same numbers. */
export const NEAR_EDGE = [
  [FIRST_CUT / 2, FIRST_CUT / 2 + 1.2], [(APRON + FIRST_CUT) / 2, (APRON + FIRST_CUT) / 2 + 1.2], [-0.6, 1.8], [0, 1.2],
] as const;
const MIDDLE = NEAR_EDGE.map(([middle]) => middle);
const HALF = NEAR_EDGE.map(([, half]) => half);
/** Whether a place with these distances is close to any of the four edges. */
function nearEdge(found: Float64Array): boolean {
  for (let k = 0; k < 4; k++) if (Math.abs(found[k] - MIDDLE[k]) < HALF[k]) return true;
  return false;
}

/** The curve along which a path, a road or a railway is laid. */
export const curveOf = (l: CourseLine): number[] => roundCorners(l.p, l.k === "rail" ? 6 : ROUND.path, false, GENTLE);
/** One place on the way of a strip: its middle, the way to its left side, and the way ahead where it ends in a round cap. */
export type Section = { x: number; y: number; nx: number; ny: number; out: Vec2 | null };
/** Between each of these places and the next one the strip is laid, null where it is not: there are bridges over the water. */
export function sections(l: CourseLine, laid: (x: number, y: number) => boolean): (Section | null)[] {
  const p = resample(curveOf(l), l.k === "path" ? 1.3 : 2.5, false);
  const last = p.length - 1;
  return p.map(([x, y], i) => {
    if (!laid(x, y)) return null;
    const [a, b] = [p[Math.max(0, i - 1)], p[Math.min(last, i + 1)]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const out: Vec2 | null = l.k === "rail" ? null : i === 0 ? [a[0] - b[0], a[1] - b[1]] : i === last ? [b[0] - a[0], b[1] - a[1]] : null;
    return { x, y, nx: -(b[1] - a[1]) / len, ny: (b[0] - a[0]) / len, out };
  });
}
/** Corners of the half disc that closes a strip of half the width `r`. */
export function capOf({ x, y, out }: Section, r: number): Vec2[] {
  const turn = Math.atan2(out![1], out![0]) - Math.PI / 2;
  return Array.from({ length: 13 }, (_, k) => [x + Math.cos(turn + (k / 12) * Math.PI) * r, y + Math.sin(turn + (k / 12) * Math.PI) * r]);
}

/** All paths and roads, made of the same faces from which they are drawn. */
export class Strips {
  private static readonly CELL = 4;
  private readonly lines: readonly CourseLine[];
  /** Three corners of each face with the metres to the edge of the strip there, and the number of the line. */
  private readonly faces: number[] = [];
  private readonly cells = new Map<number, number[]>();

  /** @param laid whether a strip is laid at a place at all */
  constructor(lines: readonly CourseLine[], laid: (x: number, y: number) => boolean) {
    this.lines = lines;
    lines.forEach((l, n) => {
      const r = l.w / 2 + FRAY;
      let prev: Section | null = null;
      for (const s of sections(l, laid)) {
        if (s?.out) capOf(s, r).forEach((q, k, rim) => k && this.face([s.x, s.y], r, rim[k - 1], 0, q, 0, n));
        if (s && prev)
          for (const c of [-r, r]) {
            const [from, to]: Vec2[] = [[prev.x, prev.y], [s.x, s.y]];
            const [a, b]: Vec2[] = [[prev.x + prev.nx * c, prev.y + prev.ny * c], [s.x + s.nx * c, s.y + s.ny * c]];
            // Cut from corner to corner in the same way as in the picture.
            if (c < 0) {
              this.face(a, 0, to, r, from, r, n);
              this.face(a, 0, b, 0, to, r, n);
            } else {
              this.face(from, r, b, 0, a, 0, n);
              this.face(from, r, to, r, b, 0, n);
            }
          }
        prev = s;
      }
    });
  }

  private static key(u: number, v: number): number {
    return (u + 32768) * 65536 + v + 32768;
  }

  private face([ax, ay]: Vec2, ea: number, [bx, by]: Vec2, eb: number, [cx, cy]: Vec2, ec: number, n: number): void {
    const { CELL } = Strips;
    const at = this.faces.push(ax, ay, ea, bx, by, eb, cx, cy, ec, n) - 10;
    for (let u = Math.floor(Math.min(ax, bx, cx) / CELL); u <= Math.max(ax, bx, cx) / CELL; u++)
      for (let v = Math.floor(Math.min(ay, by, cy) / CELL); v <= Math.max(ay, by, cy) / CELL; v++) {
        const list = this.cells.get(Strips.key(u, v));
        if (list) list.push(at);
        else this.cells.set(Strips.key(u, v), [at]);
      }
  }

  /** The path that is seen at a place, null beside it. Where a path meets a street, the street goes on. */
  at(x: number, y: number): CourseLine | null {
    const list = this.cells.get(Strips.key(Math.floor(x / Strips.CELL), Math.floor(y / Strips.CELL)));
    if (!list) return null;
    const f = this.faces;
    let best: CourseLine | null = null;
    let creep = NaN;
    for (let i = 0; i < list.length; i++) {
      const k = list[i];
      const line = this.lines[f[k + 9]];
      if (best && line.k !== "road") continue;
      const cx = f[k + 6];
      const cy = f[k + 7];
      const ax = f[k] - cx;
      const ay = f[k + 1] - cy;
      const bx = f[k + 3] - cx;
      const by = f[k + 4] - cy;
      const d = ax * by - ay * bx;
      const u = ((x - cx) * by - (y - cy) * bx) / d;
      const v = (ax * (y - cy) - ay * (x - cx)) / d;
      if (!(u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6)) continue;
      const inside = u * f[k + 2] + v * f[k + 5] + (1 - u - v) * f[k + 8] - FRAY;
      if (creep !== creep) creep = creepAt(x, y) * CREEP;
      if (inside + creep * UNEVEN[line.k] <= 0) continue;
      best = line;
      if (line.k === "road") break;
    }
    return best;
  }
}

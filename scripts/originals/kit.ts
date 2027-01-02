/** Tools for drawing the made up courses: holes, ponds, islands and hills from a few numbers. Everything is the same after every run. */
import type { Area, AreaKind, CourseData, CourseLine, Hills, HoleData, Landmark, LandmarkKind, Ring, Theme, TreeKind } from "../../src/game/course/types.ts";
import { clamp, dist, distToLine, distToPath, inArea, lerp, lineLength, noise2, pointOnLine, resample, ringBox, rng, smoothstep, stringSeed, type Vec2 } from "../../src/game/geom.ts";
import { landmarkSolids } from "../../src/game/landmarks.ts";
import { gapBetween, gapTo, type Solid } from "../../src/game/solids.ts";

export type About = { id: string; name: string; /** Landscape that the course is inspired by, it stands on the card. */ land: string; /** It lies in no country of this world. */ nowhere?: true; theme: Theme; relief: number; origin: [number, number] };
type Par = 3 | 4 | 5;

const round1 = (v: number) => Math.round(v * 10) / 10;
export const flat = (pts: readonly Vec2[]): Ring => pts.flatMap((p) => [round1(p[0]), round1(p[1])]);
export const RAD = Math.PI / 180;
export const polar = (r: number, degrees: number, c: Vec2 = [0, 0]): Vec2 => [c[0] + r * Math.cos(degrees * RAD), c[1] + r * Math.sin(degrees * RAD)];
/** Difference of two directions, between −π and π. */
export const turnTo = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Rounds the corners of a ring or of a way. */
function chaikin(pts: readonly Vec2[], closed = true): Vec2[] {
  const out: Vec2[] = [];
  const n = pts.length;
  if (!closed) out.push(pts[0]);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b] = [pts[i], pts[(i + 1) % n]];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

/** Closed ring around a middle, `r` tells how far it is in each direction. */
export const around = (c: Vec2, r: (angle: number) => number, count = 40): Vec2[] =>
  Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    return [c[0] + Math.cos(a) * r(a), c[1] + Math.sin(a) * r(a)];
  });

export type HoleWish = {
  /** Half the width of the fairway. */
  width?: number;
  /** Stretches of fairway in metres from the tee, or from the green when negative. An empty list leaves it out. */
  fairway?: [number, number][];
  /** Both half axes of the green. */
  green?: [number, number];
  /** Metres from the tee, or from the green when negative, metres to the left and both half axes. */
  bunkers?: [d: number, s: number, rx: number, ry: number][];
};

export class Hole {
  readonly n: number;
  readonly par: Par;
  readonly line: Vec2[];
  /** The line with its bends cut round. */
  readonly way: Vec2[];
  readonly total: number;
  green: Vec2[] = [];

  constructor(n: number, par: Par, line: Vec2[]) {
    this.n = n;
    this.par = par;
    this.line = line;
    this.way = chaikin(chaikin(line, false), false);
    this.total = lineLength(this.way);
  }
  get tee(): Vec2 {
    return this.line[0];
  }
  get end(): Vec2 {
    return this.line[this.line.length - 1];
  }
  private metres = (d: number) => clamp(d < 0 ? this.total + d : d, 0, this.total);
  /** Direction of play at a place along the way. */
  yaw(d: number): number {
    const m = this.metres(d);
    const [a, b] = [pointOnLine(this.way, Math.max(0, m - 3)), pointOnLine(this.way, Math.min(this.total, m + 3))];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }
  /** Place `d` metres from the tee, or from the green when negative, and `s` metres to the left. */
  at(d: number, s = 0): Vec2 {
    const p = pointOnLine(this.way, this.metres(d));
    const a = this.yaw(d);
    return [p[0] - Math.sin(a) * s, p[1] + Math.cos(a) * s];
  }
}

/** Free space that a landmark keeps from the edge of everything that is played or driven on. */
const CLEAR = 2.2;

export class Plan {
  readonly about: About;
  readonly rand: () => number;
  readonly holes: Hole[] = [];
  readonly areas: Area[] = [];
  readonly lines: CourseLine[] = [];
  readonly landmarks: Landmark[] = [];
  readonly buildings: CourseData["buildings"] = [];
  private readonly trees: { p: Vec2; kind: TreeKind; s: number }[] = [];
  private readonly solids: Solid[] = [];
  private readonly seed: number;

  constructor(about: About) {
    this.about = about;
    this.rand = rng(stringSeed(about.id));
    this.seed = stringSeed(about.id) % 9973;
  }

  between = (a: number, b: number) => a + (b - a) * this.rand();
  coin = () => (this.rand() < 0.5 ? 1 : -1);

  area(k: AreaKind, ...rings: Vec2[][]): Area {
    const a: Area = { k, r: rings.map(flat) };
    this.areas.push(a);
    return a;
  }

  /** Oval with a few soft bulges. */
  blob(c: Vec2, rx: number, ry: number, angle: number, wobble = 0.12): Vec2[] {
    const [p1, p2] = [this.rand() * 6.28, this.rand() * 6.28];
    return Array.from({ length: 20 }, (_, i) => {
      const t = (i / 20) * Math.PI * 2;
      const f = 1 + wobble * Math.sin(2 * t + p1) + wobble * 0.6 * Math.sin(3 * t + p2);
      const [x, y] = [Math.cos(t) * rx * f, Math.sin(t) * ry * f];
      return [c[0] + x * Math.cos(angle) - y * Math.sin(angle), c[1] + x * Math.sin(angle) + y * Math.cos(angle)];
    });
  }

  hole(par: Par, line: Vec2[], { width = 16.5, fairway, green = [this.between(14, 17), this.between(11, 13)], bunkers = [] }: HoleWish = {}): Hole {
    const h = new Hole(this.holes.length + 1, par, line);
    this.holes.push(h);
    const a = h.yaw(0);
    const box = (f: number, s: number): Vec2 => [h.tee[0] + Math.cos(a) * f - Math.sin(a) * s, h.tee[1] + Math.sin(a) * f + Math.cos(a) * s];
    this.area("tee", [box(-6, -4), box(5, -4), box(5, 4), box(-6, 4)]);
    h.green = this.blob(h.end, ...green, h.yaw(-1) + this.between(-0.5, 0.5), 0.09);
    this.area("green", h.green);
    const usual: [number, number][] = par === 3 ? [[-52, -20]] : [[par === 5 ? 82 : 78, -21]];
    for (const [from, to] of fairway ?? usual) this.fairway(h, from, to, par === 3 ? width * 0.62 : width);
    for (const [d, s, rx, ry] of bunkers) this.area("bunker", this.blob(h.at(d, s), rx, ry, h.yaw(d) + this.between(-0.3, 0.3), 0.18));
    return h;
  }

  fairway(h: Hole, from: number, to: number, width: number): void {
    const [a, b] = [from, to].map((d) => (d < 0 ? h.total + d : d));
    const steps = Math.max(3, Math.round((b - a) / 11));
    const [left, right]: [Vec2[], Vec2[]] = [[], []];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cap = Math.min(1, 0.5 + Math.sin(Math.PI * Math.min((i + 0.4) / 3.4, (steps - i + 0.4) / 3.4, 0.5)) * 0.5);
      const w = (k: number) => width * cap * (1 + 0.2 * noise2(i * 0.42 + k * 50 + h.n * 13, 0.5, this.seed));
      left.push(h.at(lerp(a, b, t), w(0)));
      right.push(h.at(lerp(a, b, t), -w(1)));
    }
    this.area("fairway", chaikin([...left, ...right.reverse()]));
  }

  /**
   * Green on an island. A tongue of land reaches out to the foot of a bridge, there the cart can wait.
   * @param side  direction of the bridge in degrees, seen in the direction of play: 0 lies behind the green, 90 on its left
   * @param width of the water around the island
   */
  island(h: Hole, side: number, width = 21): Vec2[] {
    const c = h.end;
    const a = h.yaw(-1);
    const bridge = a + side * RAD;
    const edge = (t: number) => {
      // From the middle of the green to its edge.
      let r = 6;
      while (inArea(c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r, [flat(h.green)])) r += 0.5;
      return r;
    };
    const tongue = (t: number) => Math.exp(-((turnTo(bridge, t) / 0.5) ** 2));
    const inner = (t: number) => edge(t) + 4.6 + 9.5 * tongue(t) + 0.8 * noise2(Math.cos(t) * 2 + h.n * 7, Math.sin(t) * 2, this.seed);
    const outer = (t: number) => inner(t) + (width - 5 * tongue(t)) * (1 + 0.2 * noise2(Math.cos(t) * 1.4 + h.n * 5, Math.sin(t) * 1.4, this.seed + 1));
    const bank = around(c, outer, 52);
    this.area("water", bank, around(c, inner, 44));
    const out = (r: number): Vec2 => [c[0] + Math.cos(bridge) * r, c[1] + Math.sin(bridge) * r];
    this.path([out(edge(bridge) + 3.4), out(outer(bridge) + 13)]);
    return bank;
  }

  /** The sea around an island, `z` is its level. It goes on far beyond everything that can be seen. */
  sea(island: Vec2[], z = 0): void {
    const far = 2600;
    this.area("water", [[-far, -far], [far, -far], [far, far], [-far, far]], island).z = z;
  }

  path(p: Vec2[], w = 2.3, k: CourseLine["k"] = "path"): void {
    this.lines.push({ k, w, p: flat(p) });
  }

  /** Whether something with this footprint would stand on its own: off the grass that is mown, off paths and water and out of everybody's way. */
  free(solid: Solid, gap = 1.6, clear = CLEAR): boolean {
    for (const s of this.solids) if (Math.hypot(s.x - solid.x, s.y - solid.y) < s.reach + solid.reach + gap && gapBetween(s, solid) < gap) return false;
    const rings: { r: Ring; clear: number }[] = this.areas.flatMap((a) =>
      a.k === "field" || a.k === "scrub" || a.k === "forest" ? [] : a.r.map((r) => ({ r, clear: a.k === "water" ? 1.2 : a.k === "tee" || a.k === "green" ? clear + 3 : clear })));
    for (const { r, clear: c } of rings) {
      const b = ringBox(r);
      const far = solid.reach + c;
      if (solid.x < b[0] - far || solid.x > b[2] + far || solid.y < b[1] - far || solid.y > b[3] + far) continue;
      if (resample(r, 1, true).some((p) => gapTo(solid, ...p) < c)) return false;
    }
    if (this.areas.some((a) => a.k !== "field" && a.k !== "scrub" && a.k !== "forest" && inArea(solid.x, solid.y, a.r))) return false;
    return !this.lines.some((l) => resample(l.p, 1, false).some((p) => gapTo(solid, ...p) < l.w / 2 + 1.4)) && !this.buildings.some((b) => resample(b.r, 1, true).some((p) => gapTo(solid, ...p) < 3));
  }

  /** Puts up a landmark where there is room for it. */
  mark(k: LandmarkKind, [x, y]: Vec2, turn: number, l: number, w: number, h: number, { gap, clear, force = false, z }: { gap?: number; clear?: number; force?: boolean; /** Height of something that floats. */ z?: number } = {}): boolean {
    const m: Landmark = { k, x: round1(x), y: round1(y), turn: Math.round(turn * 1000) / 1000, l: round1(l), w: round1(w), h: round1(h), seed: Math.floor(this.rand() * 1000), ...(z !== undefined && { z }) };
    const solids = landmarkSolids(m);
    if (!force && !solids.every((s) => this.free(s, gap, clear))) return false;
    this.solids.push(...solids);
    this.landmarks.push(m);
    return true;
  }

  tree(p: Vec2, kind: TreeKind, s = this.between(0.85, 1.3)): void {
    if (this.holes.some((h) => distToLine(p, h.line) < 17)) return;
    this.trees.push({ p, kind, s });
  }

  /** Shortest way from a place to any hole line. */
  off = (p: Vec2) => Math.min(...this.holes.map((h) => distToLine(p, h.line)));

  /** @param raw height of the hills in metres. Greens, tees, ponds and houses get level ground. @param peak a mountain among them */
  finish(raw: (x: number, y: number) => number = () => 0, peak?: Hills["peak"]): CourseData {
    const { about, holes } = this;
    for (const [i, a] of holes.entries())
      for (const b of holes.slice(i + 1)) {
        const near = Math.min(...resample(a.line.flat(), 10, false).map((p) => distToLine(p, b.line)));
        // Tees may lie side by side, the holes run apart from there.
        if (near < 33) throw new Error(`${about.id}: holes ${a.n} and ${b.n} come as close as ${Math.round(near)} m`);
      }

    const pins = holes.map((h) => {
      const [x0, y0, x1, y1] = ringBox(flat(h.green));
      const spots: Vec2[] = [];
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (inArea(x, y, [flat(h.green)]) && distToPath(x, y, flat(h.green), true) > 5) spots.push([x, y]);
      return spots[Math.floor(this.rand() * spots.length)];
    });
    const data: HoleData[] = holes.map((h, i) => {
      const line = [...h.line.slice(0, -1), pins[i]].map((p): Vec2 => [round1(p[0]), round1(p[1])]);
      return { n: h.n, par: h.par, line, pin: line[line.length - 1], length: Math.round(lineLength(line)) };
    });

    const outline = hull(holes.flatMap((h) => resample(h.line.flat(), 40, false)).flatMap((p) => Array.from({ length: 12 }, (_, k) => polar(76, k * 30, p))));
    return {
      format: 1, id: about.id, name: about.name, city: about.land, ...(about.nowhere ? {} : { country: "CZ" }), region: "Golfingers Originals",
      layout: "fiction", estimated: [], origin: about.origin, attribution: "Golfingers", source: "scripts/build-originals.ts",
      relief: about.relief, outline: [flat(chaikin(outline))], areas: this.areas, lines: this.lines,
      trees: this.trees.flatMap((t) => [round1(t.p[0]), round1(t.p[1]), t.kind, Math.round(t.s * 100) / 100]),
      buildings: this.buildings, holes: data, series: "originals", theme: about.theme,
      hills: { ...this.hills(raw), ...(peak && { peak }) }, landmarks: this.landmarks,
    };
  }

  /** Grid of heights, level wherever something needs level ground. */
  private hills(raw: (x: number, y: number) => number): Hills {
    const STEP = 12;
    const xs = this.holes.flatMap((h) => h.line.map((p) => p[0]));
    const ys = this.holes.flatMap((h) => h.line.map((p) => p[1]));
    const [x0, y0, x1, y1] = [Math.min(...xs) - 340, Math.min(...ys) - 340, Math.max(...xs) + 340, Math.max(...ys) + 340];
    const [w, h] = [Math.ceil((x1 - x0) / STEP) + 1, Math.ceil((y1 - y0) / STEP) + 1];
    const levels: { r: Ring; z: number; from: number; to: number; c: Vec2; reach: number }[] = [];
    const level = (r: Ring, z: number, from: number, to: number) => {
      const b = ringBox(r);
      levels.push({ r, z, from, to, c: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], reach: Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + to });
    };
    const mean = (r: Ring) => {
      const pts = resample(r, 6, true);
      return pts.reduce((s, p) => s + raw(...p), 0) / pts.length;
    };
    for (const a of this.areas) {
      if (a.k === "tee") level(a.r[0], mean(a.r[0]), 9, 26);
      // On an island the water has the last word.
      else if (a.k === "green" && !this.areas.some((p) => p.k === "water" && p.r.length > 1 && inArea(a.r[0][0], a.r[0][1], [p.r[1]]) && this.about.theme !== "castle" && this.about.theme !== "sky")) level(a.r[0], mean(a.r[0]), 9, 30);
      // The land comes down to the sea by itself.
      else if (a.k === "water" && a.z === undefined) level(a.r[0], Math.min(...resample(a.r[0], 6, true).map((p) => raw(...p))), 7, 34);
    }
    for (const m of this.landmarks) {
      if (m.k !== "cellar" && m.k !== "hut" && m.k !== "headframe" && m.k !== "palace") continue;
      const s = landmarkSolids(m)[0];
      level(Array.from(s.core), raw(m.x, m.y), 6, 24);
    }
    const z: number[] = [];
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const [x, y] = [x0 + i * STEP, y0 + j * STEP];
        let [sum, all, most] = [0, 0, 0];
        for (const l of levels) {
          if (Math.hypot(x - l.c[0], y - l.c[1]) > l.reach) continue;
          const d = inArea(x, y, [l.r]) ? 0 : distToPath(x, y, l.r, true);
          const k = 1 - smoothstep((d - l.from) / (l.to - l.from));
          if (k <= 0) continue;
          sum += l.z * k * k * k;
          all += k * k * k;
          most = Math.max(most, k);
        }
        z.push(Math.round(10 * (all ? lerp(raw(x, y), sum / all, most) : raw(x, y))));
      }
    return { x: round1(x0), y: round1(y0), step: STEP, w, z };
  }
}

function hull(pts: Vec2[]): Vec2[] {
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Vec2[]) => {
    const out: Vec2[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

// ---- finding room for nine holes ----------------------------------------------

export type RouteWish = {
  /** Par and metres of each hole. */
  holes: readonly (readonly [Par, number])[];
  /** Metres between the lines of two holes. */
  gap: number;
  /** Largest bend in degrees. */
  bend: number;
  seed: number;
};

/** Lines of nine holes that lead around in a loop, each of them begins close to where the last one ended. */
export function route({ holes, gap, bend, seed }: RouteWish): Vec2[][] {
  const rand = rng(seed);
  const between = (a: number, b: number) => a + (b - a) * rand();
  const dots = (line: Vec2[]) => resample(line.flat(), 16, false);
  /** Closer than wanted by so much, 0 when there is room enough. */
  const clash = (line: Vec2[], done: Vec2[][]) => {
    const own = dots(line);
    for (const [k, other] of done.entries()) {
      const last = k === done.length - 1;
      for (const p of own) {
        const d = distToLine(p, other);
        if (d < (last ? Math.min(gap, 52 + 0.8 * dist(p, line[0])) : gap)) return true;
      }
    }
    return false;
  };
  const draw = (start: Vec2, heading: number, [par, metres]: readonly [Par, number]): Vec2[] => {
    const out: Vec2[] = [start];
    const parts = par === 3 ? [1] : par === 4 ? [0.6, 0.4] : [0.42, 0.3, 0.28];
    let a = heading;
    let side = rand() < 0.5 ? 1 : -1;
    for (const share of parts) {
      const [x, y] = out[out.length - 1];
      out.push([x + Math.cos(a) * metres * share, y + Math.sin(a) * metres * share]);
      a += side * between(0.35, 1) * bend * RAD;
      if (rand() < 0.5) side = -side;
    }
    return out;
  };
  let best: Vec2[][] | null = null;
  let price = Infinity;
  for (let attempt = 0; attempt < 700; attempt++) {
    const done: Vec2[][] = [];
    for (const [n, h] of holes.entries()) {
      let found: Vec2[] | null = null;
      let cost = Infinity;
      for (let k = 0; k < 70; k++) {
        const from = n ? done[n - 1].at(-1)! : ([0, 0] as Vec2);
        const line = draw(n ? polar(between(56, 95), between(0, 360), from) : from, between(0, 2 * Math.PI), h);
        const end = line.at(-1)!;
        // Out into the country first and home again at the end.
        const want = (n + 1) / holes.length;
        const c = Math.abs(Math.hypot(...end) - 330 * Math.sin(Math.PI * want)) + between(0, 90);
        if (c >= cost || clash(line, done)) continue;
        [found, cost] = [line, c];
      }
      if (!found) break;
      done.push(found);
    }
    if (done.length < holes.length) continue;
    const all = done.flat();
    const c = Math.hypot(...done.at(-1)!.at(-1)!) * 1.2 + Math.max(...all.map((p) => p[0])) - Math.min(...all.map((p) => p[0])) + Math.max(...all.map((p) => p[1])) - Math.min(...all.map((p) => p[1]));
    if (c < price) [best, price] = [done, c];
  }
  if (!best) throw new Error("no room for all the holes");
  return best.map((line) => line.map((p): Vec2 => [round1(p[0]), round1(p[1])]));
}

/**
 * Puts the heights of data/dem under a course: takes woods and houses off a surface model, gives cliffs their edge back,
 * finds the level of every pond and the tilt of every green and tee, and packs the rest for the game.
 */
import { pack, splineAt, unpack, unpackCover } from "../src/game/land.ts";
import type { Area, Grid, Land, Ring } from "../src/game/course/types.ts";
import { boxesTouch, clamp, distToLine, distToPath, distToSegment, inArea, resample, ringArea, ringBox, ringCentroid, smoothstep, type Box, type Vec2 } from "../src/game/geom.ts";
import type { Heights } from "./fetch-dem.ts";

/** Heights above the sea on a square grid. */
type Heap = Float64Array<ArrayBuffer>;
type Field = { x: number; y: number; step: number; w: number; h: number; z: Heap };

const fieldOf = (g: Grid): Field => {
  const z = Float64Array.from(unpack(g.z, g.w), (v) => v * g.unit);
  return { x: g.x, y: g.y, step: g.step, w: g.w, h: z.length / g.w, z };
};
const gridOf = (f: Field, alt: number, unit: number): Grid => ({ x: f.x, y: f.y, step: f.step, w: f.w, unit, z: pack(Int32Array.from(f.z, (v) => Math.round((v - alt) / unit)), f.w) });

/** Goes over all corners. */
function each(f: Field, use: (i: number, x: number, y: number) => void): void {
  for (let j = 0, i = 0; j < f.h; j++) for (let k = 0; k < f.w; k++, i++) use(i, f.x + k * f.step, f.y + j * f.step);
}

/** The part of a grid that covers a box. */
function crop(f: Field, [x0, y0, x1, y1]: Box): Field {
  const [i0, j0] = [clamp(Math.floor((x0 - f.x) / f.step), 0, f.w - 1), clamp(Math.floor((y0 - f.y) / f.step), 0, f.h - 1)];
  const [i1, j1] = [clamp(Math.ceil((x1 - f.x) / f.step), 0, f.w - 1), clamp(Math.ceil((y1 - f.y) / f.step), 0, f.h - 1)];
  const [w, h] = [i1 - i0 + 1, j1 - j0 + 1];
  return { x: f.x + i0 * f.step, y: f.y + j0 * f.step, step: f.step, w, h, z: Float64Array.from({ length: w * h }, (_, i) => f.z[(j0 + Math.floor(i / w)) * f.w + i0 + (i % w)]) };
}

/** Straight between the corners. */
function between(f: Field, x: number, y: number): number {
  const [u, v] = [clamp((x - f.x) / f.step, 0, f.w - 1.001), clamp((y - f.y) / f.step, 0, f.h - 1.001)];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [a, b, at] = [u - i, v - j, j * f.w + i];
  return (f.z[at] * (1 - a) + f.z[at + 1] * a) * (1 - b) + (f.z[at + f.w] * (1 - a) + f.z[at + f.w + 1] * a) * b;
}

/** Mean with the neighbours, which weigh 1 while the corner itself weighs `middle`, along both axes. */
function blur({ w, h }: Pick<Field, "w" | "h">, z: Heap, middle: number): Heap {
  const all = middle + 2;
  const across = z.map((v, i) => ((i % w ? z[i - 1] : v) + middle * v + (i % w < w - 1 ? z[i + 1] : v)) / all);
  return across.map((v, i) => ((i >= w ? across[i - w] : v) + middle * v + (i < w * (h - 1) ? across[i + w] : v)) / all);
}

const sorted = (list: number[]) => list.sort((a, b) => a - b);
const share = (list: number[], part: number): number => sorted(list)[Math.min(list.length - 1, Math.floor(part * list.length))];

// ---- from a surface model to the ground ----------------------------------------

/** Metres around a height of the model that have a say in it. */
const FOOTPRINT = 30;

/** How much of the ground around each corner is covered, by shapes with a weight and by single trees. */
function covered(f: Field, shapes: readonly { r: readonly Ring[]; weight: number }[], trees: readonly Vec2[], most: number): Heap {
  const sum = new Float64Array(f.z.length);
  for (const { r, weight } of shapes) {
    const [x0, y0, x1, y1] = ringBox(r[0]);
    const [i0, i1] = [Math.max(0, Math.floor((x0 - f.x) / f.step)), Math.min(f.w - 1, Math.ceil((x1 - f.x) / f.step))];
    const [j0, j1] = [Math.max(0, Math.floor((y0 - f.y) / f.step)), Math.min(f.h - 1, Math.ceil((y1 - f.y) / f.step))];
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        let hits = 0;
        for (let k = 0; k < 9; k++) if (inArea(f.x + (i + ((k % 3) - 1) / 3) * f.step, f.y + (j + (Math.floor(k / 3) - 1) / 3) * f.step, r)) hits++;
        sum[j * f.w + i] += (hits / 9) * weight;
      }
  }
  for (const [x, y] of trees) {
    const [i, j] = [Math.round((x - f.x) / f.step), Math.round((y - f.y) / f.step)];
    if (i >= 0 && j >= 0 && i < f.w && j < f.h) sum[j * f.w + i] += 50 / f.step ** 2;
  }
  let out: Heap = sum.map((v) => Math.min(most, v));
  for (let wide = f.step; wide < FOOTPRINT; wide += 2 * f.step) out = blur(f, out, 1);
  return out;
}

/** Taken for the height of trees in the model where it does not tell. No wood stands higher than the second one. */
const CANOPY = 7;
const TALLEST = 24;
/** How high a wood stands in the model: the step from the open land around it to the heights along its inner edge. */
function canopyOf(f: Field, { r }: Area, open: Heap): number {
  const [x0, y0, x1, y1] = ringBox(r[0]);
  let [inner, n, outer, m] = [0, 0, 0, 0];
  each(f, (i, x, y) => {
    if (x < x0 - 70 || x > x1 + 70 || y < y0 - 70 || y > y1 + 70) return;
    const d = Math.min(...r.map((q) => distToPath(x, y, q, true)));
    if (d > 65) return;
    if (inArea(x, y, r)) d > 8 && ((inner += f.z[i]), n++);
    else if (d > 24 && !open[i]) (outer += f.z[i]), m++;
  });
  return n < 3 || m < 8 ? CANOPY : clamp(inner / n - outer / m, 0, TALLEST);
}
/** Metres that the ground of flat country may stand out of its surroundings. */
const KNOLL = 1.6;
/** The model without anything narrower than twice `reach` that sticks out of it. */
function opened(f: Field, reach: number): Heap {
  const n = Math.round(reach / f.step);
  const pass = (z: Heap, best: (a: number, b: number) => number) => {
    const along = (from: Heap, of: (i: number, k: number) => number) => from.map((v, i) => { for (let k = -n; k <= n; k++) v = best(v, from[of(i, k)]); return v; });
    const across = along(z, (i, k) => i - (i % f.w) + clamp((i % f.w) + k, 0, f.w - 1));
    return along(across, (i, k) => (i % f.w) + clamp(Math.floor(i / f.w) + k, 0, f.h - 1) * f.w);
  };
  return blur(f, pass(pass(f.z, Math.min), Math.max), 1);
}

/** A house reaches this far into the mean height of a pixel. */
const ROOF = 0.75;

// ---- the coast ---------------------------------------------------------------

/** The sea with its coast. Heights by the sea are means of land and water, so the edge of a cliff looks like a slope. */
class Coast {
  private readonly edges: number[] = [];
  private readonly sea: readonly Area[];
  constructor(sea: readonly Area[]) {
    this.sea = sea;
    for (const { r } of sea) for (const q of r) for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) this.edges.push(q[j], q[j + 1], q[i], q[i + 1]);
  }
  /** Metres to the coast, negative in the sea, and the place on it. */
  at(x: number, y: number): { d: number; q: Vec2 } {
    let d = Infinity;
    let at = 0;
    const e = this.edges;
    for (let i = 0; i < e.length; i += 4) {
      const v = distToSegment(x, y, e[i], e[i + 1], e[i + 2], e[i + 3]);
      if (v < d) [d, at] = [v, i];
    }
    const [dx, dy] = [e[at + 2] - e[at], e[at + 3] - e[at + 1]];
    const t = clamp(((x - e[at]) * dx + (y - e[at + 1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return { d: this.sea.some((a) => inArea(x, y, a.r)) ? -d : d, q: [e[at] + dx * t, e[at + 1] + dy * t] };
  }
}
/** The heights at a cliff are taken from this many metres further inland, less and less up to the distance of `FADE`. */
const SET_BACK = 26;
const FADE = 95;
/** The sea is no more than this many metres deep into the land for whatever comes from the grid. */
const BEYOND = 45;
/** Grass is not mown on slopes steeper than this right above a drop of so many metres. The model has rounded the edge there. */
const MOWN = 0.25;
const DROP = 14;

/**
 * Tees, greens and fairways on the edge of a high cliff. The model mixes them with the face below them, so they would hang
 * metres below the top. They get the height from further up, and the edge moves to just behind them.
 */
function lift(f: Field, mown: readonly Area[]): void {
  const before: Field = { ...f, z: blur(f, f.z, 2) };
  const boxes = mown.map((a) => ringBox(a.r[0]));
  each(f, (i, x, y) => {
    let d = Infinity;
    mown.forEach(({ r }, k) => {
      const [x0, y0, x1, y1] = boxes[k];
      if (x > x0 - 16 && y > y0 - 16 && x < x1 + 16 && y < y1 + 16) d = Math.min(d, inArea(x, y, r) ? 0 : distToPath(x, y, r[0], true));
    });
    if (d >= 16) return;
    const [gx, gy] = [between(before, x + 10, y) - between(before, x - 10, y), between(before, x, y + 10) - between(before, x, y - 10)];
    const steep = Math.hypot(gx, gy) / 20;
    if (steep < MOWN) return;
    const [ux, uy] = [gx / 20 / steep, gy / 20 / steep];
    if (before.z[i] - between(before, x - ux * 50, y - uy * 50) < DROP) return;
    const top = between(before, x + ux * SET_BACK, y + uy * SET_BACK);
    f.z[i] += Math.max(0, top - f.z[i]) * smoothstep((steep - MOWN) / 0.2) * (1 - smoothstep((d - 6) / 10));
  });
}

// ---- what lies on the land ------------------------------------------------------

/** Steepest that a green and a tee may be. The real ones are built that way as well, whatever the hill around them does. */
const GREEN_TILT = 0.034;
const TEE_TILT = 0.015;
/** Part of the bank that may lie lower than the water, dams hold it back there. The heights of a surface model differ too much around a pond to go by the lowest ones. */
const BRIM = { surface: 0.42, ground: 0.2 } as const;
/** Ponds with more than this many metres between their levels have a weir between them. */
const STEP_DOWN = 0.8;
const touching = (a: Ring, b: Ring): boolean => resample(a, 4, true).some(([x, y]) => inArea(x, y, [b]) || distToPath(x, y, b, true) < 1);
/** A river that falls by less than this over the course is level. */
const RIVER_FALL = 0.8;

/** Height at a place and how it rises to the east and to the north, for the best plane through a cloud of points. */
function plane(points: readonly (readonly [number, number, number])[], [cx, cy]: Vec2): [number, number, number] {
  const n = points.length;
  const mean = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / n);
  let [xx, xy, yy, xz, yz] = [0, 0, 0, 0, 0];
  for (const p of points) {
    const [x, y, z] = [p[0] - mean[0], p[1] - mean[1], p[2] - mean[2]];
    xx += x * x; xy += x * y; yy += y * y; xz += x * z; yz += y * z;
  }
  const det = xx * yy - xy * xy;
  const [gx, gy] = det > 1e-6 * (xx + yy) ** 2 + 1e-9 ? [(xz * yy - yz * xy) / det, (yz * xx - xz * xy) / det] : [0, 0];
  return [mean[2] + gx * (cx - mean[0]) + gy * (cy - mean[1]), gx, gy];
}

export type Site = {
  /** All that the course shows, with 330 m around the holes. */
  frame: Box;
  lines: readonly Vec2[][];
  areas: Area[];
  buildings: readonly { r: Ring; h: number }[];
  trees: readonly Vec2[];
  cover: { mid: string; far: string };
  cliffs: boolean;
  /** Flat country without any knolls: what sticks out of the model there are trees that the map lacks. */
  flat: boolean;
  /** Water that may run downhill. All other water is level. */
  rivers: ReadonlySet<Area>;
};
export type Notes = {
  /** Height of the woods that were taken off, null for a model of the bare ground. */
  canopy: number | null;
  /** Lowest and highest place on the lines of the holes, above the sea. */
  low: number; high: number;
  /** Rivers that got a slope. */
  rivers: number;
  /** Ponds of some size, and those that lie on a slope in the model: they were dug after it had been measured. */
  ponds: number; young: number;
};

/** Gives the areas of a course their place on the land and returns the land itself. The areas are changed in place. */
export function settle(dem: Heights, site: Site): { land: Land; notes: Notes } {
  let near = crop(fieldOf(dem.near), site.frame);
  const [mid, far] = [fieldOf(dem.mid), fieldOf(dem.far)];
  const surface = dem.source === "GLO-30";
  const sea = site.areas.filter((a) => a.k === "water" && a.z !== undefined);
  const notes: Notes = { canopy: null, low: 0, high: 0, rivers: 0, ponds: 0, young: 0 };

  if (surface) {
    const woods = site.areas.filter((a) => a.k === "forest" || a.k === "scrub");
    const walls = site.buildings.map((b) => ({ r: [b.r], weight: b.h * ROOF }));
    const grey = covered(near, walls, [], 12);
    const under = covered(near, woods.map((a) => ({ r: a.r, weight: 1 })), site.trees, 1).map((v, i) => (v + grey[i] > 0.02 ? 1 : 0));
    const tall = woods.map((a) => canopyOf(near, a, under));
    const sizes = woods.map((a) => Math.abs(ringArea(a.r[0])));
    notes.canopy = woods.length ? tall.reduce((sum, v, i) => sum + v * sizes[i], 0) / sizes.reduce((sum, v) => sum + v, 0) : 0;
    const green = covered(near, woods.map((a, i) => ({ r: a.r, weight: tall[i] })), [], TALLEST);
    const single = covered(near, [], site.trees, 1);
    near.z.forEach((v, i) => (near.z[i] = v - Math.max(green[i], single[i] * CANOPY) - grey[i]));
    // The game puts the woods on the hills back on, so they have to come off there as well.
    for (const [f, cover] of [[mid, site.cover.mid], [far, site.cover.far]] as const) {
      const wood = blur(f, Float64Array.from(unpackCover(cover, f.z.length), (v) => (v === 1 ? 1 : 0)), 2);
      const town = covered(f, walls, [], 12);
      f.z.forEach((v, i) => (f.z[i] = v - wood[i] * (notes.canopy || CANOPY) - town[i]));
    }
  }
  if (surface && site.flat) {
    const low = opened(near, 40);
    near.z.forEach((v, i) => (near.z[i] = v - 0.85 * Math.max(0, v - low[i] - KNOLL)));
  }
  if (sea.length) {
    const coast = new Coast(sea);
    for (const f of [near, mid]) {
      const before: Field = { ...f, z: f.z.slice() };
      each(f, (i, x, y) => {
        const { d, q } = coast.at(x, y);
        const flat = d > 0 ? Math.max(f.z[i], 0.3 + Math.min(1.5, d * 0.02)) : 0;
        if (!site.cliffs || d > FADE || d < -BEYOND) return void (f.z[i] = flat);
        const l = Math.hypot(x - q[0], y - q[1]) || 1;
        const [ux, uy] = [((x - q[0]) / l) * Math.sign(d), ((y - q[1]) / l) * Math.sign(d)];
        // In the sea the height of the edge goes on, so that the grid does not drag it down.
        const from = d > 0 ? d + SET_BACK * (1 - d / FADE) : SET_BACK;
        f.z[i] = Math.max(flat, between(before, q[0] + ux * from, q[1] + uy * from));
      });
    }
  }
  if (surface && site.cliffs) lift(near, site.areas.filter((a) => a.k === "tee" || a.k === "green" || a.k === "fairway"));
  // Single heights of the surface model are off by a metre or so, those of the Czech one by a hand. The game draws a spline
  // through the grid that rounds everything a little, which the finer model does not need.
  if (surface) near.z = blur(near, near.z, 2);
  else near.z = near.z.map(((soft) => (v: number, i: number) => 2 * v - soft[i])(blur(near, near.z, 4)));
  // Nobody comes close to what lies far from all holes, it may be simpler.
  for (const [from, middle] of [[120, 2], [190, 1], [260, 1]]) {
    const soft = blur(near, near.z, middle);
    each(near, (i, x, y) => {
      const t = smoothstep((Math.min(...site.lines.map((l) => distToLine([x, y], l))) - from) / 40);
      near.z[i] += (soft[i] - near.z[i]) * t;
    });
  }

  const on = site.lines.flatMap((l) => resample(l.flat(), 5, false).map(([x, y]) => splineAt(near, x, y)));
  notes.low = Math.min(...on);
  notes.high = Math.max(...on);
  const alt = Math.round(share([...on], 0.5));
  const level = (v: number) => Math.round(v * 100) / 100;
  const slope = (v: number) => Math.round(v * 1e4) / 1e4;
  for (const a of site.areas) {
    // The sea and the beaches at the foot of its cliffs.
    if (a.z !== undefined) {
      a.z = level(a.z - alt);
      continue;
    }
    if (!["green", "tee", "water"].includes(a.k)) continue;
    const middle = ringCentroid(a.r[0]);
    const inside: [number, number, number][] = [];
    const [x0, y0, x1, y1] = ringBox(a.r[0]);
    const step = a.k === "water" ? Math.max(2, Math.sqrt(((x1 - x0) * (y1 - y0)) / 900)) : 1.5;
    for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) if (inArea(x, y, a.r)) inside.push([x, y, splineAt(near, x, y)]);
    if (inside.length < 4) inside.push([...middle, splineAt(near, ...middle)]);
    if (a.k === "water") {
      const bank = resample(a.r[0], 3, true).map(([x, y]) => splineAt(near, x, y));
      const all = inside.map((p) => p[2]);
      const river = plane(inside, middle);
      const off = (p: readonly [number, number, number]) => p[2] - (river[0] + river[1] * (p[0] - middle[0]) + river[2] * (p[1] - middle[1]));
      const fall = share([...all], 0.9) - share([...all], 0.1);
      const rest = share(inside.map((p) => Math.abs(off(p))), 0.8);
      if (!surface && !site.rivers.has(a) && all.length > 60) {
        notes.ponds++;
        if (fall > RIVER_FALL) notes.young++;
      }
      if (site.rivers.has(a) && fall > RIVER_FALL && rest < fall * 0.25 && Math.hypot(river[1], river[2]) < 0.03) {
        notes.rivers++;
        a.lie = [level(river[0] - alt - 0.2), slope(river[1]), slope(river[2])];
      } else a.lie = [level(Math.min(share(all, 0.5), share(bank, surface ? BRIM.surface : BRIM.ground) - 0.2) - alt), 0, 0];
      continue;
    }
    const [z, gx, gy] = plane(inside, middle);
    // The steeper the hill, the more of it was taken away when the green was built.
    const [tilt, most] = [Math.hypot(gx, gy), a.k === "green" ? GREEN_TILT : TEE_TILT];
    const less = tilt ? (most * (1 - Math.exp(-tilt / most))) / tilt : 1;
    a.lie = [level(z - alt), slope(gx * less), slope(gy * less)];
  }
  // Two ponds that touch on the map are one, or there would be a step in the water.
  const ponds = site.areas.filter((a) => a.k === "water" && a.lie && !a.lie[1] && !a.lie[2]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const a of ponds)
      for (const b of ponds)
        if (a.lie![0] > b.lie![0] && a.lie![0] - b.lie![0] < STEP_DOWN && boxesTouch(ringBox(a.r[0]), ringBox(b.r[0])) && touching(a.r[0], b.r[0])) {
          a.lie![0] = b.lie![0];
          changed = true;
        }
  }
  return {
    land: {
      alt, near: gridOf(near, alt, surface ? 0.1 : 0.05), mid: gridOf(mid, alt, 0.2), far: gridOf(far, alt, 1), cover: site.cover,
      source: dem.source, resolution: dem.resolution, attribution: dem.attribution, ...(site.cliffs && { cliffs: true as const }),
    },
    notes,
  };
}

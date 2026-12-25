/**
 * Real land: heights that were measured, on grids that get coarser with the distance from the holes. They come from
 * scripts/fetch-dem.ts, travel as short strings and are unpacked once, when the course is loaded.
 */
import type { Grid, Land } from "./course/types.ts";
import { clamp, smoothstep } from "./geom.ts";

// ---- strings ----------------------------------------------------------------

/** Printable characters that need no escape in JSON. The last two begin a number of two and of three characters. */
const SIGNS = Array.from({ length: 92 }, (_, i) => String.fromCharCode(35 + i)).filter((c) => c !== "\\");
const BASE = SIGNS.length;
const PLAIN = BASE - 2;
const VALUES = new Int16Array(128).fill(-1);
SIGNS.forEach((c, i) => (VALUES[c.charCodeAt(0)] = i));

/** Guess from the neighbours in the west, in the south and between them. Whatever is flat or evenly steep leaves nothing to tell. */
const guess = (w: number, s: number, sw: number): number => (sw >= Math.max(w, s) ? Math.min(w, s) : sw <= Math.min(w, s) ? Math.max(w, s) : w + s - sw);

/** Whole numbers, row by row, as the difference between each of them and what its neighbours suggest. */
export function pack(q: ArrayLike<number>, w: number): string {
  let out = "";
  for (let i = 0; i < q.length; i++) {
    const d = q[i] - expected(q, w, i);
    const n = d < 0 ? -2 * d - 1 : 2 * d;
    if (n < PLAIN) out += SIGNS[n];
    else if (n < BASE * BASE) out += SIGNS[PLAIN] + SIGNS[Math.floor(n / BASE)] + SIGNS[n % BASE];
    else if (n < BASE ** 3) out += SIGNS[PLAIN + 1] + SIGNS[Math.floor(n / BASE ** 2)] + SIGNS[Math.floor(n / BASE) % BASE] + SIGNS[n % BASE];
    else throw new Error(`a step of ${d} does not fit`);
  }
  return out;
}

const expected = (q: ArrayLike<number>, w: number, i: number): number => {
  const u = i % w;
  if (i < w) return u ? q[i - 1] : 0;
  return u ? guess(q[i - 1], q[i - w], q[i - w - 1]) : q[i - w];
};

export function unpack(text: string, w: number): Int32Array {
  const out = new Int32Array(text.length);
  let n = 0;
  for (let at = 0; at < text.length; n++) {
    let v = VALUES[text.charCodeAt(at++)];
    if (v >= PLAIN) for (let more = v - PLAIN + 2, sum = 0; more > 0; more--) v = sum = sum * BASE + VALUES[text.charCodeAt(at++)];
    out[n] = expected(out, w, n) + (v & 1 ? -(v + 1) / 2 : v / 2);
  }
  return out.slice(0, n);
}

/** What covers the country, as runs of one kind: the kind and how often it follows itself, both in the same characters. */
export function packCover(on: ArrayLike<number>): string {
  let out = "";
  for (let i = 0; i < on.length; ) {
    let n = 1;
    while (i + n < on.length && on[i + n] === on[i] && n < BASE - 1) n++;
    out += SIGNS[on[i]] + SIGNS[n];
    i += n;
  }
  return out;
}

export function unpackCover(text: string, size: number): Uint8Array {
  const out = new Uint8Array(size);
  for (let k = 0, i = 0; k < text.length; k += 2) {
    const n = VALUES[text.charCodeAt(k + 1)];
    out.fill(VALUES[text.charCodeAt(k)], i, (i += n));
  }
  return out;
}

// ---- heights ----------------------------------------------------------------

type Level = { x: number; y: number; step: number; w: number; h: number; z: Float32Array };
const levelOf = (g: Grid): Level => {
  const z = Float32Array.from(unpack(g.z, g.w), (v) => v * g.unit);
  return { x: g.x, y: g.y, step: g.step, w: g.w, h: z.length / g.w, z };
};

/** A cubic B-spline through the grid: no kinks, neither in the height nor in the slope. Beyond the edge the ground goes on level. */
export function splineAt({ x: x0, y: y0, step, w, h, z }: Pick<Level, "x" | "y" | "step" | "w" | "h"> & { z: ArrayLike<number> }, x: number, y: number): number {
  const u = clamp((x - x0) / step, 0, w - 1.001);
  const v = clamp((y - y0) / step, 0, h - 1.001);
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fx = u - i;
  const fy = v - j;
  const [a0, a1, a2, a3] = [(1 - fx) ** 3, (3 * fx - 6) * fx * fx + 4, ((3 - 3 * fx) * fx + 3) * fx + 1, fx ** 3];
  const i0 = i > 0 ? i - 1 : 0;
  const i3 = i + 2 < w ? i + 2 : w - 1;
  let sum = 0;
  for (let b = -1; b < 3; b++) {
    const row = clamp(j + b, 0, h - 1) * w;
    const c = b === -1 ? (1 - fy) ** 3 : b === 0 ? (3 * fy - 6) * fy * fy + 4 : b === 1 ? ((3 - 3 * fy) * fy + 3) * fy + 1 : fy ** 3;
    sum += c * (a0 * z[row + i0] + a1 * z[row + i] + a2 * z[row + i + 1] + a3 * z[row + i3]);
  }
  return sum / 36;
}

/** Metres in which one grid gives way to the next one. */
const SEAM = { near: 60, mid: 400 };
/** Metres to the edge of a grid, negative beyond it. */
const inward = (l: Level, x: number, y: number) => Math.min(x - l.x, y - l.y, l.x + (l.w - 1) * l.step - x, l.y + (l.h - 1) * l.step - y);

export class Relief {
  private readonly near: Level;
  private readonly mid: Level;
  private readonly far: Level;
  private readonly on: { mid: Uint8Array; far: Uint8Array };
  /** Metres from the middle of the course to where the land ends. */
  readonly reach: number;

  constructor(land: Pick<Land, "near" | "mid" | "far" | "cover">) {
    this.near = levelOf(land.near);
    this.mid = levelOf(land.mid);
    this.far = levelOf(land.far);
    this.on = { mid: unpackCover(land.cover.mid, this.mid.z.length), far: unpackCover(land.cover.far, this.far.z.length) };
    this.reach = -this.far.x;
  }

  /** Height of the bare ground, without any greens, ponds or bunkers. */
  height(x: number, y: number): number {
    const a = smoothstep((inward(this.near, x, y) - this.near.step) / SEAM.near);
    if (a === 1) return splineAt(this.near, x, y);
    const b = smoothstep((inward(this.mid, x, y) - this.mid.step) / SEAM.mid);
    const wide = (b ? b * splineAt(this.mid, x, y) : 0) + (b < 1 ? (1 - b) * splineAt(this.far, x, y) : 0);
    return a ? a * splineAt(this.near, x, y) + (1 - a) * wide : wide;
  }

  /** What covers the country beyond the map of the course: 0 open land, 1 woods, 2 water. */
  cover(x: number, y: number): number {
    const l = inward(this.mid, x, y) > 0 ? this.mid : this.far;
    const [i, j] = [Math.round((x - l.x) / l.step), Math.round((y - l.y) / l.step)];
    return i < 0 || j < 0 || i >= l.w || j >= l.h ? 0 : (l === this.mid ? this.on.mid : this.on.far)[j * l.w + i];
  }
}

const reliefs = new WeakMap<Land, Relief>();
/** Unpacked once for each course. */
export function reliefOf(land: Land): Relief {
  let r = reliefs.get(land);
  if (!r) reliefs.set(land, (r = new Relief(land)));
  return r;
}

/** Small planar geometry toolbox shared by the course builder and the game. */

export type Vec2 = [number, number];
export type FlatRing = ArrayLike<number>;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (t: number) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};
/** Shares of the four neighbours in a row, from -1 to 2, those of a cubic spline: it runs past the numbers, but without any bend. */
export function spline(q: number, t: number): number {
  const s = 1 - t;
  return q === -1 ? (s * s * s) / 6 : q === 0 ? (3 * t * t * t - 6 * t * t + 4) / 6 : q === 1 ? (3 * s * s * s - 6 * s * s + 4) / 6 : (t * t * t) / 6;
}
/** Length of a vector. Math.hypot does the same but is many times slower and leaves garbage behind. */
export const long = (x: number, y: number) => Math.sqrt(x * x + y * y);
export const dist = (a: Vec2, b: Vec2) => long(a[0] - b[0], a[1] - b[1]);

export function inRing(x: number, y: number, r: FlatRing): boolean {
  let inside = false;
  const n = r.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const yi = r[i + 1];
    const yj = r[j + 1];
    if (yi > y !== yj > y && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) inside = !inside;
  }
  return inside;
}

export function inArea(x: number, y: number, rings: readonly FlatRing[]): boolean {
  if (!inRing(x, y, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) if (inRing(x, y, rings[i])) return false;
  return true;
}

/** Square of the distance to a segment. Whoever looks for the nearest of many takes the root only once, at the end. */
export function squareToSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / len2, 0, 1) : 0;
  const u = x - ax - t * dx;
  const v = y - ay - t * dy;
  return u * u + v * v;
}

export function distToSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  return Math.sqrt(squareToSegment(x, y, ax, ay, bx, by));
}

/** Distance to a flat polyline, closed when `closed` is set. */
export function distToPath(x: number, y: number, r: FlatRing, closed: boolean): number {
  let best = Infinity;
  const n = r.length;
  for (let i = closed ? 0 : 2; i < n; i += 2) {
    const j = i === 0 ? n - 2 : i - 2;
    const d = squareToSegment(x, y, r[j], r[j + 1], r[i], r[i + 1]);
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

export function distToLine(p: Vec2, line: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++)
    best = Math.min(best, squareToSegment(p[0], p[1], line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]));
  return Math.sqrt(best);
}

export function lineLength(line: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 1; i < line.length; i++) sum += dist(line[i - 1], line[i]);
  return sum;
}

/** Distance travelled along the line at the point closest to p. */
export function projectOnLine(p: Vec2, line: readonly Vec2[]): number {
  let best = Infinity;
  let at = 0;
  let acc = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = dist(a, b);
    const t = len > 0 ? clamp(((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len), 0, 1) : 0;
    const d = dist(p, [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
    if (d < best) {
      best = d;
      at = acc + t * len;
    }
    acc += len;
  }
  return at;
}

/** Place `s` metres along the line, written into `out`. */
export function pointOnLine(line: readonly Vec2[], s: number, out: Vec2 = [0, 0]): Vec2 {
  let rest = s;
  for (let i = 1; i < line.length; i++) {
    const len = dist(line[i - 1], line[i]);
    if (rest <= len || i === line.length - 1) {
      const t = len > 0 ? clamp(rest / len, 0, 1) : 0;
      out[0] = lerp(line[i - 1][0], line[i][0], t);
      out[1] = lerp(line[i - 1][1], line[i][1], t);
      return out;
    }
    rest -= len;
  }
  out[0] = line[0][0];
  out[1] = line[0][1];
  return out;
}

export function ringArea(r: FlatRing): number {
  let a = 0;
  const n = r.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 2;
}

export function ringCentroid(r: FlatRing): Vec2 {
  const a = ringArea(r);
  let cx = 0;
  let cy = 0;
  const n = r.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const f = r[j] * r[i + 1] - r[i] * r[j + 1];
    cx += (r[j] + r[i]) * f;
    cy += (r[j + 1] + r[i + 1]) * f;
  }
  return a === 0 ? [r[0], r[1]] : [cx / (6 * a), cy / (6 * a)];
}

export type Box = [number, number, number, number];
export function ringBox(r: FlatRing): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    x0 = Math.min(x0, r[i]);
    x1 = Math.max(x1, r[i]);
    y0 = Math.min(y0, r[i + 1]);
    y1 = Math.max(y1, r[i + 1]);
  }
  return [x0, y0, x1, y1];
}
export const boxesTouch = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Points along a ring or path, no further apart than `step`. Corners are kept. */
export function resample(r: FlatRing, step: number, closed: boolean): Vec2[] {
  const out: Vec2[] = [];
  const n = r.length;
  const last = closed ? n : n - 2;
  for (let i = 0; i < last; i += 2) {
    const j = (i + 2) % n;
    const len = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]);
    const parts = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < parts; k++) out.push([lerp(r[i], r[j], k / parts), lerp(r[i + 1], r[j + 1], k / parts)]);
  }
  if (!closed) out.push([r[n - 2], r[n - 1]]);
  return out;
}

/** Deterministic pseudo random generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in the range -1 to 1. */
export function noise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v) * 2 - 1;
}

export function stringSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Cuts the sharp corners of an outline or a line round. Gentle bends stay as they are.
 * @param cut    how far from a corner the bend begins, at most
 * @param gentle cosine of the largest turn that stays
 */
export function roundCorners(r: FlatRing, cut: number, closed: boolean, gentle = 0.93): number[] {
  const n = r.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const [x, y] = [r[2 * i], r[2 * i + 1]];
    if (!closed && (i === 0 || i === n - 1)) {
      out.push(x, y);
      continue;
    }
    const [a, b] = [((i + n - 1) % n) * 2, ((i + 1) % n) * 2];
    const [ux, uy, vx, vy] = [r[a] - x, r[a + 1] - y, r[b] - x, r[b + 1] - y];
    const [lu, lv] = [Math.hypot(ux, uy), Math.hypot(vx, vy)];
    if (lu < 1e-6 || lv < 1e-6) continue;
    if (-(ux * vx + uy * vy) / (lu * lv) > gentle) {
      out.push(x, y);
      continue;
    }
    const [ku, kv] = [Math.min(cut, lu * 0.45) / lu, Math.min(cut, lv * 0.45) / lv];
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const [p, q] = [(1 - t) * (1 - t) * ku, t * t * kv];
      out.push(x + ux * p + vx * q, y + uy * p + vy * q);
    }
  }
  return out;
}

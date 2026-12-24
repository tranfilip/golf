/** Way finding on a coarse grid. Used to lay cart paths next to the holes and to drive and walk along them. */
import { dist, distToSegment, lineLength, long, pointOnLine, type Box, type Vec2 } from "./geom.ts";

/** Anything from here up is entered only when there is no other way at all. */
export const BLOCKED = 120;

export class Nav {
  readonly cell: number;
  private readonly x0: number;
  private readonly y0: number;
  private readonly w: number;
  private readonly h: number;
  private readonly cost: Float32Array;
  private readonly floor: number;

  /** @param cost price of one metre at a place, never below `floor` */
  constructor(box: Box, cell: number, floor: number, cost: (x: number, y: number) => number) {
    this.cell = cell;
    this.floor = floor;
    [this.x0, this.y0] = box;
    this.w = Math.max(2, Math.floor((box[2] - box[0]) / cell));
    this.h = Math.max(2, Math.floor((box[3] - box[1]) / cell));
    this.cost = new Float32Array(this.w * this.h);
    for (let j = 0, k = 0; j < this.h; j++) for (let i = 0; i < this.w; i++, k++) this.cost[k] = Math.max(floor, cost(...this.middle(i, j)));
  }

  private middle(i: number, j: number): Vec2 {
    return [this.x0 + (i + 0.5) * this.cell, this.y0 + (j + 0.5) * this.cell];
  }

  private at(p: Vec2): number {
    const i = Math.min(this.w - 1, Math.max(0, Math.floor((p[0] - this.x0) / this.cell)));
    const j = Math.min(this.h - 1, Math.max(0, Math.floor((p[1] - this.y0) / this.cell)));
    return j * this.w + i;
  }

  costAt(p: Vec2): number {
    return this.cost[this.at(p)];
  }

  /** Price of a straight line. */
  private straight(a: Vec2, b: Vec2): number {
    const len = dist(a, b);
    const n = Math.max(1, Math.ceil(len / (this.cell * 0.5)));
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      sum += this.costAt([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    return (sum / n) * len;
  }

  /** Cheapest way as a list of corners, with both ends exactly as given. */
  find(from: Vec2, to: Vec2): Vec2[] {
    const { w, h, cost, cell } = this;
    const start = this.at(from);
    const goal = this.at(to);
    if (start === goal) return [from, to];
    const best = new Float32Array(w * h).fill(Infinity);
    const prev = new Int32Array(w * h).fill(-1);
    const gi = goal % w;
    const gj = (goal - gi) / w;
    const heap = new Heap();
    best[start] = 0;
    heap.push(start, 0);
    for (let k = heap.pop(); k >= 0 && k !== goal; k = heap.pop()) {
      const i = k % w;
      const j = (k - i) / w;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ni = i + di;
          const nj = j + dj;
          if ((!di && !dj) || ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
          const n = nj * w + ni;
          const g = best[k] + ((cost[k] + cost[n]) / 2) * cell * (di && dj ? Math.SQRT2 : 1);
          if (g >= best[n] - 1e-4) continue;
          best[n] = g;
          prev[n] = k;
          heap.push(n, g + this.floor * cell * long(gi - ni, gj - nj));
        }
    }
    const cells: Vec2[] = [to];
    for (let k = prev[goal]; k >= 0 && k !== start; k = prev[k]) cells.push(this.middle(k % w, Math.floor(k / w)));
    cells.push(from);
    cells.reverse();

    // Cut the corners the grid put in wherever a straight line is as good.
    const out: Vec2[] = [from];
    for (let i = 0; i < cells.length - 1; ) {
      let next = i + 1;
      let along = this.straight(cells[i], cells[i + 1]);
      for (let j = i + 2; j < Math.min(cells.length, i + 14); j++) {
        along += this.straight(cells[j - 1], cells[j]);
        if (this.straight(cells[i], cells[j]) <= along * 1.015) next = j;
      }
      out.push(cells[next]);
      i = next;
    }
    return out;
  }
}

class Heap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  push(item: number, key: number): void {
    const { items, keys } = this;
    let i = items.length;
    items.push(item);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      items[i] = items[p];
      keys[i] = keys[p];
      i = p;
    }
    items[i] = item;
    keys[i] = key;
  }

  pop(): number {
    const { items, keys } = this;
    if (!items.length) return -1;
    const top = items[0];
    const item = items.pop()!;
    const key = keys.pop()!;
    const n = items.length;
    if (n) {
      let i = 0;
      for (let c = 1; c < n; c = 2 * i + 1) {
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        items[i] = items[c];
        keys[i] = keys[c];
        i = c;
      }
      items[i] = item;
      keys[i] = key;
    }
    return top;
  }
}

/** Rounds the corners (Chaikin), the ends stay. */
export function soften(line: Vec2[], times = 3): Vec2[] {
  let p = line;
  for (let k = 0; k < times && p.length > 2; k++) {
    const q: Vec2[] = [p[0]];
    for (let i = 1; i < p.length; i++) {
      const [a, b] = [p[i - 1], p[i]];
      if (i > 1) q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      if (i < p.length - 1) q.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

/** A line that can be asked for a place and a heading at any distance from its start. */
export class Track {
  readonly line: Vec2[];
  readonly length: number;

  constructor(line: Vec2[]) {
    this.line = line.length > 1 ? line : [line[0], line[0]];
    this.length = lineLength(this.line);
  }

  at(s: number, out?: Vec2): Vec2 {
    return pointOnLine(this.line, Math.max(0, s), out);
  }

  heading(s: number, reach = 0.8): number {
    const a = this.at(Math.max(0, s - reach), A);
    const b = this.at(Math.min(this.length, s + reach), B);
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }
}
const A: Vec2 = [0, 0];
const B: Vec2 = [0, 0];

/** Closest place on a set of flat lines, null when none is within reach. */
export function snap(p: Vec2, lines: readonly { p: ArrayLike<number> }[], reach: number): Vec2 | null {
  let best: Vec2 | null = null;
  let d = reach;
  for (const { p: l } of lines)
    for (let i = 2; i < l.length; i += 2) {
      const ax = l[i - 2];
      const ay = l[i - 1];
      const bx = l[i];
      const by = l[i + 1];
      const e = distToSegment(p[0], p[1], ax, ay, bx, by);
      if (e >= d) continue;
      const len2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = Math.min(1, Math.max(0, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / len2));
      best = [ax + (bx - ax) * t, ay + (by - ay) * t];
      d = e;
    }
  return best;
}

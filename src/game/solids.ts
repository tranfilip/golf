/**
 * How much room things take. Every tree, bench and wall has a plain shape seen from above and reaches from one height to
 * another. The same shapes decide where something may be put, which way the cart and the golfer go and how close the
 * camera may come. How well they fit the models is checked in tests/models.test.ts.
 */
import { distToPath, inRing, long, type FlatRing } from "./geom.ts";

export type Solid = {
  /** Middle and the furthest any part of it is away from there. */
  x: number;
  y: number;
  reach: number;
  /** Corners of the inner shape: a single point for round things, otherwise the outline. */
  core: FlatRing;
  /** What is added to the inner shape on all sides. */
  r: number;
  /** Heights above the ground between which it stands. */
  from: number;
  to: number;
};

/** Length of the slope that leads onto a bridge over a pond, its deck lies higher than the banks. */
export const BRIDGE_RAMP = 1.7;
/** Longest bridge between two islands in the sky. Its deck hangs down by so much of its length, and both ends lie on solid ground. */
export const HUNG = { most: 78, sag: 0.055, foot: 1.2, lift: 0.1 } as const;
/** How a suspension bridge hangs: 1 in its middle, nothing at its ends and on the ground behind them. */
export const sagAt = (along: number, half: number): number => {
  const t = along / (half - HUNG.foot);
  return t > -1 && t < 1 ? 1 - t * t : 0;
};

export const disc = (x: number, y: number, r: number, to: number, from = 0): Solid => ({ x, y, reach: r, core: [x, y], r, from, to });

/**
 * Rectangle with round corners, given in the frame of a model: `f` forwards and `l` to the left, as seen by somebody who looks along `turn`.
 * @param r radius of the corners, part of the rectangle
 */
export function slab(x: number, y: number, turn: number, [f0, f1]: readonly [number, number], [l0, l1]: readonly [number, number], r: number, to: number, from = 0): Solid {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (f: number, l: number) => [x + c * f - s * l, y + s * f + c * l];
  const [a0, a1, b0, b1] = [Math.min(f0 + r, f1 - r), Math.max(f0 + r, f1 - r), Math.min(l0 + r, l1 - r), Math.max(l0 + r, l1 - r)];
  const [mx, my] = at((f0 + f1) / 2, (l0 + l1) / 2);
  return { x: mx, y: my, reach: long((a1 - a0) / 2, (b1 - b0) / 2) + r, core: [...at(a0, b0), ...at(a1, b0), ...at(a1, b1), ...at(a0, b1)], r, from, to };
}

/** Any outline, for example the walls of a house. */
export function block(ring: FlatRing, r: number, to: number): Solid {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    [x0, x1] = [Math.min(x0, ring[i]), Math.max(x1, ring[i])];
    [y0, y1] = [Math.min(y0, ring[i + 1]), Math.max(y1, ring[i + 1])];
  }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, reach: long(x1 - x0, y1 - y0) / 2 + r, core: ring, r, from: 0, to };
}

/** Metres from a place to a thing, not above zero anywhere inside of it. */
export function gapTo(s: Solid, x: number, y: number): number {
  const { core } = s;
  if (core.length === 2) return long(x - core[0], y - core[1]) - s.r;
  return (inRing(x, y, core) ? 0 : distToPath(x, y, core, true)) - s.r;
}

/** Closest distance between a straight line and a point. */
function lineToPoint(ax: number, ay: number, bx: number, by: number, x: number, y: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
  return long(x - ax - t * dx, y - ay - t * dy);
}

const side = (ax: number, ay: number, bx: number, by: number, x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
function linesCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  return side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0;
}

/** Metres between a straight line and a thing, not above zero where they meet. */
export function gapToLine(s: Solid, ax: number, ay: number, bx: number, by: number): number {
  const { core } = s;
  const n = core.length;
  if (n === 2) return lineToPoint(ax, ay, bx, by, core[0], core[1]) - s.r;
  if (inRing(ax, ay, core)) return -s.r;
  let best = Math.min(distToPath(ax, ay, core, true), distToPath(bx, by, core, true));
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    if (linesCross(ax, ay, bx, by, core[j], core[j + 1], core[i], core[i + 1])) return -s.r;
    best = Math.min(best, lineToPoint(ax, ay, bx, by, core[i], core[i + 1]));
  }
  return best - s.r;
}

/** Metres between two things as seen from above, not above zero where they overlap. */
export function gapBetween(a: Solid, b: Solid): number {
  const [p, q] = [a.core, b.core];
  if (p.length === 2) return gapTo(b, p[0], p[1]) - a.r;
  if (q.length === 2) return gapTo(a, q[0], q[1]) - b.r;
  if (inRing(p[0], p[1], q) || inRing(q[0], q[1], p)) return -a.r - b.r;
  let best = Infinity;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) best = Math.min(best, gapToLine(b, p[j], p[j + 1], p[i], p[i + 1]));
  return best - a.r;
}

/** One stands above the other, like a bush under the crown of an oak. */
export const passes = (a: Solid, b: Solid) => a.from >= b.to || b.from >= a.to;

/** Things in squares, so that only those nearby have to be looked at. */
export class Solids {
  readonly all: Solid[] = [];
  private readonly cells = new Map<number, number[]>();
  private readonly seen: number[] = [];
  private round = 0;
  private readonly found: Solid[] = [];
  /** Side of the squares in which things are looked up. */
  private readonly cell: number;

  constructor(cell = 5) {
    this.cell = cell;
  }

  add(...list: readonly Solid[]): void {
    const { cell: CELL } = this;
    for (const s of list) {
      const at = this.all.push(s) - 1;
      this.seen.push(0);
      for (let i = Math.floor((s.x - s.reach) / CELL); i <= (s.x + s.reach) / CELL; i++)
        for (let j = Math.floor((s.y - s.reach) / CELL); j <= (s.y + s.reach) / CELL; j++) {
          const key = (i + 32768) * 65536 + j + 32768;
          const cell = this.cells.get(key);
          if (cell) cell.push(at);
          else this.cells.set(key, [at]);
        }
    }
  }

  /** Everything within `room` metres of a rectangle, and maybe a little more. The list is used again by the next question. */
  private among(x0: number, y0: number, x1: number, y1: number, room: number): readonly Solid[] {
    const { found, seen, cell: CELL } = this;
    found.length = 0;
    const round = ++this.round;
    for (let i = Math.floor((x0 - room) / CELL); i <= (x1 + room) / CELL; i++)
      for (let j = Math.floor((y0 - room) / CELL); j <= (y1 + room) / CELL; j++) {
        const cell = this.cells.get((i + 32768) * 65536 + j + 32768);
        if (!cell) continue;
        for (const at of cell) {
          if (seen[at] === round) continue;
          seen[at] = round;
          found.push(this.all[at]);
        }
      }
    return found;
  }

  around(x: number, y: number, room: number): readonly Solid[] {
    return this.among(x, y, x, y, room);
  }

  /** Metres to the nearest thing, `room` when nothing is closer than that. */
  distance(x: number, y: number, room: number): number {
    let best = room;
    for (const s of this.among(x, y, x, y, room)) if (long(s.x - x, s.y - y) - s.reach < best) best = Math.min(best, gapTo(s, x, y));
    return best;
  }

  /** Whether something round with this radius can move along a straight line without touching anything. */
  open(ax: number, ay: number, bx: number, by: number, radius: number): boolean {
    for (const s of this.among(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), radius))
      if (lineToPoint(ax, ay, bx, by, s.x, s.y) < s.reach + radius && gapToLine(s, ax, ay, bx, by) < radius) return false;
    return true;
  }

  /** Whether a new thing would keep this far away from everything that is here already. Heights count only without a `gap`. */
  fits(n: Solid, gap = 0): boolean {
    for (const s of this.among(n.x, n.y, n.x, n.y, n.reach + gap))
      if (long(s.x - n.x, s.y - n.y) < s.reach + n.reach + gap && !passes(s, n) && gapBetween(s, n) < gap) return false;
    return true;
  }

  /** The first thing found that overlaps with this one. */
  clash(n: Solid): Solid | undefined {
    return this.among(n.x, n.y, n.x, n.y, n.reach).find((s) => s !== n && !passes(s, n) && gapBetween(s, n) < 0);
  }
}

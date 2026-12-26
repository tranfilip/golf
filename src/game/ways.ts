/**
 * Ways for the cart and for the golfer that touch nothing: no tree, stone, bench or wall, no water and no sand.
 *
 * The cart has a net of places 2 m apart that is worked out together with the hole. A line between two of them is in the net
 * only if a cart fits along all of it. The golfer needs less room and more detail, so his net is laid out afresh around each walk.
 */
import { pierSolid } from "./footprints.ts";
import { dist, distToSegment, lerp, long, type Vec2 } from "./geom.ts";
import { snap } from "./route.ts";
import { BRIDGE_RAMP, gapTo, gapToLine, type Solid } from "./solids.ts";
import { Surf } from "./surface.ts";
import type { Bridge, HoleWorld } from "./world.ts";

/** Middle of the cart to everything solid: then it may even turn on the spot. */
const CART_ROOM = 1.76;
/** Middle of the cart to water, sand, greens and tees, so that no wheel gets there. */
const WHEEL_ROOM = 1.25;
/** Beside a bridge the cart cannot turn, it only has to fit between the railings. */
const BRIDGE_ROOM = 0.86;
/** Whoever gets out walks once around the cart. */
const PARK_ROOM = 2.5;
/** Middle of the golfer to everything solid. */
export const BODY = 0.42;
const SHORE = 0.45;

const CELL = 2;
/** Steps to the right, up, right up and left up. The other four are the same lines backwards. */
const STEPS = [[1, 0], [0, 1], [1, 1], [-1, 1]] as const;
const EIGHT = [...STEPS.map(([i, j], bit) => ({ i, j, bit, back: false })), ...STEPS.map(([i, j], bit) => ({ i: -i, j: -j, bit, back: true }))];
/** Price of a metre: path, short grass and rough, forest, wetland. */
const PRICE = [1, 2.1, 3.4, 6];
/** Regions smaller than this many places are no good for driving. */
const REGION = 90;

type Lane = { ends: [Vec2, Vec2]; long: number };
/** `net`: bits 0 to 3 are the lines that are open, bits 4 and 5 the kind of ground. `region` is 0 where no cart can stand. */
export type WaysData = { net: Uint8Array; region: Uint16Array; sizes: number[]; lanes: Lane[] };

/** Cheapest first. The arrays grow with the largest search and are then used again and again. */
class Queue {
  private items = new Int32Array(4096);
  private keys = new Float32Array(4096);
  private n = 0;

  clear(): void {
    this.n = 0;
  }

  push(item: number, key: number): void {
    if (this.n === this.items.length) {
      const [items, keys] = [new Int32Array(this.n * 2), new Float32Array(this.n * 2)];
      items.set(this.items);
      keys.set(this.keys);
      [this.items, this.keys] = [items, keys];
    }
    const { items, keys } = this;
    let i = this.n++;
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
    if (!this.n) return -1;
    const { items, keys } = this;
    const top = items[0];
    const n = --this.n;
    const [item, key] = [items[n], keys[n]];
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
    return top;
  }
}
const queue = new Queue();
/** Price so far and the place before. Shared by all searches, only one runs at a time. */
let best = new Float32Array(0);
let prev = new Int32Array(0);
function begin(n: number): void {
  if (best.length < n) [best, prev] = [new Float32Array(n), new Int32Array(n)];
  best.fill(Infinity, 0, n);
  queue.clear();
}

/** Leaves out corners wherever a straight line is as good, then rounds the rest as far as there is room. */
function smooth(way: Vec2[], ahead: number, times: number, open: (a: Vec2, b: Vec2) => boolean, good: (a: Vec2, b: Vec2, along: number) => boolean, price: (a: Vec2, b: Vec2) => number): Vec2[] {
  const out: Vec2[] = [way[0]];
  for (let i = 0; i < way.length - 1; ) {
    let next = i + 1;
    let along = price(way[i], way[i + 1]);
    for (let j = i + 2; j < Math.min(way.length, i + ahead); j++) {
      along += price(way[j - 1], way[j]);
      if (good(way[i], way[j], along) && open(way[i], way[j])) next = j;
    }
    out.push(way[next]);
    i = next;
  }
  let p = out;
  for (let k = 0; k < times && p.length > 2; k++) {
    const q: Vec2[] = [p[0]];
    for (let i = 1; i < p.length - 1; i++) {
      const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
      const u: Vec2 = [lerp(b[0], a[0], 0.25), lerp(b[1], a[1], 0.25)];
      const v: Vec2 = [lerp(b[0], c[0], 0.25), lerp(b[1], c[1], 0.25)];
      if (open(u, v)) q.push(u, v);
      else q.push(b);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

export class Ways {
  private readonly world: HoleWorld;
  private readonly w: number;
  private readonly h: number;
  private readonly net: Uint8Array;
  /** Places with the same number can be reached from each other, over bridges too. */
  private readonly region: Uint16Array;
  private readonly sizes: number[];
  private readonly lanes: Lane[];
  /** Lines from a place of the net to the end of a bridge. The ends are numbered behind the places. */
  private readonly ramps = new Map<number, { to: number; len: number }[]>();

  constructor(world: HoleWorld, ready?: WaysData) {
    this.world = world;
    this.w = Math.max(2, Math.floor((world.box[2] - world.box[0]) / CELL));
    this.h = Math.max(2, Math.floor((world.box[3] - world.box[1]) / CELL));
    if (ready) ({ net: this.net, region: this.region, sizes: this.sizes, lanes: this.lanes } = ready);
    else {
      this.net = this.layNet();
      this.lanes = world.bridges.map((b) => this.laneOver(b)).filter((l) => l !== null);
    }
    this.lanes.forEach(({ ends }, k) => ends.forEach((p, side) => this.joinRamp(this.w * this.h + 2 * k + side, p)));
    if (!ready) [this.region, this.sizes] = this.findRegions();
    this.region ??= new Uint16Array(0);
    this.sizes ??= [];
  }

  pack(): WaysData {
    return { net: this.net, region: this.region, sizes: this.sizes, lanes: this.lanes };
  }

  // ---- the net of the cart ---------------------------------------------------------

  private middle(k: number): Vec2 {
    const n = this.w * this.h;
    if (k >= n) return this.lanes[(k - n) >> 1].ends[(k - n) & 1];
    const i = k % this.w;
    return [this.world.box[0] + (i + 0.5) * CELL, this.world.box[1] + ((k - i) / this.w + 0.5) * CELL];
  }

  private layNet(): Uint8Array {
    const { world, w, h } = this;
    const [x0, y0] = world.box;
    // Ground first, on a grid of 1 m: every second point of it is a place of the net, the others lie halfway between two of them.
    const [gw, gh] = [2 * w + 1, 2 * h + 1];
    const firm = new Uint8Array(gw * gh);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) firm[j * gw + i] = world.softGround(x0 + i, y0 + j, WHEEL_ROOM) ? 0 : 1;
    const net = new Uint8Array(w * h);
    const stand = new Uint8Array(w * h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const at = (2 * j + 1) * gw + 2 * i + 1;
        if (!firm[at]) continue;
        let bits = 0;
        STEPS.forEach(([di, dj], bit) => {
          const [u, v] = [i + di, j + dj];
          if (u >= 0 && u < w && v < h && firm[at + dj * gw + di] && firm[at + 2 * (dj * gw + di)]) bits |= 1 << bit;
        });
        const [x, y] = [x0 + 2 * i + 1, y0 + 2 * j + 1];
        const k = world.surfaceAt(x, y);
        stand[j * w + i] = 1;
        net[j * w + i] = bits | ((world.pathDistance(x, y) < 0 ? 0 : k === Surf.Forest ? 2 : k === Surf.Wetland ? 3 : 1) << 4);
      }
    // Then everything that stands around takes away the lines that come too close to it.
    for (const s of [...world.solids.all, ...world.piers.map(pierSolid)]) {
      const far = s.reach + CART_ROOM;
      for (let j = Math.max(0, Math.floor((s.y - far - y0) / CELL) - 1); j <= Math.min(h - 1, (s.y + far - y0) / CELL + 1); j++)
        for (let i = Math.max(0, Math.floor((s.x - far - x0) / CELL) - 1); i <= Math.min(w - 1, (s.x + far - x0) / CELL + 1); i++) {
          const k = j * w + i;
          if (!stand[k]) continue;
          const [x, y] = [x0 + 2 * i + 1, y0 + 2 * j + 1];
          STEPS.forEach(([di, dj], bit) => {
            if (!(net[k] & (1 << bit)) || distToSegment(s.x, s.y, x, y, x + di * CELL, y + dj * CELL) > far) return;
            if (gapToLine(s, x, y, x + di * CELL, y + dj * CELL) < CART_ROOM) net[k] &= ~(1 << bit);
          });
        }
    }
    return net;
  }

  /** Straight way over a bridge, long enough to be in line with it before the railings begin. */
  private laneOver(b: Bridge): Lane | null {
    const { world } = this;
    const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    const at = (f: number): Vec2 => [b.x + c * f, b.y + s * f];
    const deck = b.len / 2 + (b.flat ? 0 : BRIDGE_RAMP);
    for (const run of [3.6, 3, 2.5]) {
      const ends: [Vec2, Vec2] = [at(-deck - run), at(deck + run)];
      if (!ends.every(([x, y]) => world.inside(x, y) && !world.softGround(x, y, WHEEL_ROOM))) continue;
      if (!world.solids.open(...ends[0], ...ends[1], BRIDGE_ROOM)) continue;
      const soft = (k: number) => Array.from({ length: Math.ceil(run / 0.5) }, (_, i) => at(k * (deck + i * 0.5))).some(([x, y]) => world.softGround(x, y, 0.75));
      if (!soft(1) && !soft(-1)) return { ends, long: 2 * (deck + run) };
    }
    return null;
  }

  private joinRamp(end: number, p: Vec2): void {
    const { world, w, h } = this;
    const [i0, j0] = [Math.floor((p[0] - world.box[0]) / CELL), Math.floor((p[1] - world.box[1]) / CELL)];
    const own: { to: number; len: number }[] = [];
    for (let j = Math.max(0, j0 - 2); j <= Math.min(h - 1, j0 + 2); j++)
      for (let i = Math.max(0, i0 - 2); i <= Math.min(w - 1, i0 + 2); i++) {
        const k = j * w + i;
        const q = this.middle(k);
        const len = dist(p, q);
        if (len > 4.2 || !this.joined(k) || !this.clear(p, q)) continue;
        own.push({ to: k, len });
        this.ramps.set(k, [...(this.ramps.get(k) ?? []), { to: end, len }]);
      }
    this.ramps.set(end, own);
  }

  /** Whether any line of the net begins or ends here. */
  private joined(k: number): boolean {
    const [i, j] = [k % this.w, Math.floor(k / this.w)];
    return EIGHT.some((s) => this.lineOpen(i, j, s) >= 0);
  }

  /** Number of the place one step further, −1 where the cart cannot go. */
  private lineOpen(i: number, j: number, s: (typeof EIGHT)[number]): number {
    const [u, v] = [i + s.i, j + s.j];
    if (u < 0 || v < 0 || u >= this.w || v >= this.h) return -1;
    const [k, n] = [j * this.w + i, v * this.w + u];
    return this.net[s.back ? n : k] & (1 << s.bit) ? n : -1;
  }

  private findRegions(): [Uint16Array, number[]] {
    const { w, h } = this;
    const n = w * h;
    const region = new Uint16Array(n + 2 * this.lanes.length);
    const sizes = [0];
    const stack: number[] = [];
    for (let start = 0; start < n; start++) {
      if (region[start] || !this.joined(start)) continue;
      const id = sizes.length;
      let size = 0;
      region[start] = id;
      stack.push(start);
      const reach = (k: number) => {
        if (region[k]) return;
        region[k] = id;
        stack.push(k);
      };
      while (stack.length) {
        const k = stack.pop()!;
        size++;
        if (k < n)
          for (const s of EIGHT) {
            const to = this.lineOpen(k % w, Math.floor(k / w), s);
            if (to >= 0) reach(to);
          }
        else reach(n + ((k - n) ^ 1));
        for (const r of this.ramps.get(k) ?? []) reach(r.to);
      }
      sizes.push(size);
    }
    return [region, sizes];
  }

  /** Whether the cart can go straight from one place to another, whichever way it points. */
  private clear(a: Vec2, b: Vec2): boolean {
    const { world } = this;
    const steps = Math.max(1, Math.ceil(dist(a, b) / 0.8));
    for (let i = 0; i <= steps; i++) if (world.softGround(lerp(a[0], b[0], i / steps), lerp(a[1], b[1], i / steps), WHEEL_ROOM - 0.05)) return false;
    return world.solids.open(a[0], a[1], b[0], b[1], CART_ROOM - 0.01) && world.piers.every((p) => gapToLine(pierSolid(p), ...a, ...b) > CART_ROOM);
  }

  /** The same for whoever plans a trip. */
  free = (a: Vec2, b: Vec2): boolean => this.clear(a, b);

  private priceOf(a: Vec2, b: Vec2): number {
    const { box } = this.world;
    const len = dist(a, b);
    const n = Math.max(1, Math.ceil(len));
    let sum = 0;
    for (let k = 0; k < n; k++) {
      const [x, y] = [lerp(a[0], b[0], (k + 0.5) / n), lerp(a[1], b[1], (k + 0.5) / n)];
      const [i, j] = [Math.min(this.w - 1, Math.max(0, Math.floor((x - box[0]) / CELL))), Math.min(this.h - 1, Math.max(0, Math.floor((y - box[1]) / CELL)))];
      sum += this.world.pathDistance(x, y) < 0 ? 1 : Math.max(PRICE[1], PRICE[this.net[j * this.w + i] >> 4]);
    }
    return (sum / n) * len;
  }

  /** Places of the net that can be reached straight from here, with the distance. */
  private entries(p: Vec2): { k: number; len: number }[] {
    const { world, w, h } = this;
    const [i0, j0] = [Math.floor((p[0] - world.box[0]) / CELL), Math.floor((p[1] - world.box[1]) / CELL)];
    const out: { k: number; len: number }[] = [];
    for (let j = Math.max(0, j0 - 1); j <= Math.min(h - 1, j0 + 1); j++)
      for (let i = Math.max(0, i0 - 1); i <= Math.min(w - 1, i0 + 1); i++) {
        const k = j * w + i;
        if (!this.region[k]) continue;
        const q = this.middle(k);
        if (this.clear(p, q)) out.push({ k, len: dist(p, q) });
      }
    return out;
  }

  /** Region a cart stands in, 0 when it could not get away from there. */
  regionOf(p: Vec2): number {
    let found = 0;
    for (const { k } of this.entries(p)) if (this.sizes[this.region[k]] >= REGION && (!found || this.sizes[this.region[k]] > this.sizes[found])) found = this.region[k];
    return found;
  }

  /** The largest region, where most of the driving happens. */
  get main(): number {
    return this.sizes.indexOf(Math.max(...this.sizes));
  }

  /** Whether a cart can be left here and somebody can walk around it. */
  parkable(p: Vec2, region = 0): boolean {
    if (!this.world.inside(...p) || this.world.solids.distance(p[0], p[1], PARK_ROOM) < PARK_ROOM) return false;
    const own = this.regionOf(p);
    return own > 0 && (!region || own === region);
  }

  /** Closest place of a region to any other place, at least `apart` metres away from `off`. */
  nearest(region: number, p: Vec2, off?: Vec2, apart = 0): Vec2 | null {
    return this.world.memo.ask(`near ${region} ${p} ${off} ${apart}`, () => this.findNearest(region, p, off, apart));
  }

  private findNearest(region: number, p: Vec2, off: Vec2 | undefined, apart: number): Vec2 | null {
    let found = -1;
    let d = Infinity;
    for (let k = 0; k < this.w * this.h; k++) {
      if (this.region[k] !== region) continue;
      const [x, y] = this.middle(k);
      const e = (x - p[0]) ** 2 + (y - p[1]) ** 2;
      if (e < d && (!off || long(x - off[0], y - off[1]) >= apart)) [found, d] = [k, e];
    }
    return found < 0 ? null : this.middle(found);
  }

  /** Closest place to a ball where the cart can be left. */
  parkingBy(region: number, p: Vec2): Vec2 | null {
    let found: Vec2 | null = null;
    let d = Infinity;
    for (let k = 0; k < this.w * this.h; k++) {
      if (this.region[k] !== region) continue;
      const q = this.middle(k);
      const e = dist(p, q);
      if (e < 5 || e >= d || this.world.solids.distance(q[0], q[1], PARK_ROOM) < PARK_ROOM) continue;
      [found, d] = [q, e];
    }
    return found;
  }

  /** Way for the cart, along paths where that is not a long detour. Null when nothing leads there. */
  drive(from: Vec2, to: Vec2): Vec2[] | null {
    return this.world.memo.ask(`drive ${from} ${to}`, () => this.findDrive(from, to));
  }

  private findDrive(from: Vec2, to: Vec2): Vec2[] | null {
    const { w, h, net } = this;
    if (this.clear(from, to) && dist(from, to) < 6) return [from, to];
    const n = w * h;
    const goals = new Map(this.entries(to).map((e) => [e.k, e.len]));
    if (!goals.size) return null;
    begin(n + 2 * this.lanes.length);
    const guess = (k: number) => {
      const [x, y] = this.middle(k);
      return Math.max(0, long(x - to[0], y - to[1]));
    };
    for (const { k, len } of this.entries(from)) {
      best[k] = len * PRICE[1];
      prev[k] = -1;
      queue.push(k, best[k] + guess(k));
    }
    let [last, total] = [-1, Infinity];
    for (let k = queue.pop(); k >= 0; k = queue.pop()) {
      if (best[k] + guess(k) >= total) break;
      const end = goals.get(k);
      if (end !== undefined && best[k] + end * PRICE[1] < total) [last, total] = [k, best[k] + end * PRICE[1]];
      const visit = (to: number, price: number) => {
        const g = best[k] + price;
        if (g >= best[to] - 1e-4) return;
        best[to] = g;
        prev[to] = k;
        queue.push(to, g + guess(to));
      };
      if (k < n) {
        const i = k % w;
        const j = (k - i) / w;
        const own = PRICE[net[k] >> 4];
        for (const s of EIGHT) {
          const to = this.lineOpen(i, j, s);
          if (to >= 0) visit(to, ((own + PRICE[net[to] >> 4]) / 2) * CELL * (s.i && s.j ? Math.SQRT2 : 1));
        }
      } else visit(n + ((k - n) ^ 1), this.lanes[(k - n) >> 1].long);
      const ramps = this.ramps.get(k);
      if (ramps) for (const r of ramps) visit(r.to, r.len * PRICE[0]);
    }
    if (last < 0) return null;

    // Between two bridges the way is smoothed, over the bridges it stays straight.
    const cells: number[] = [];
    for (let k = last; k >= 0; k = prev[k]) cells.push(k);
    cells.reverse();
    const lines = this.world.paths.map((p) => p.line);
    const out: Vec2[] = [];
    let leg: Vec2[] = [from];
    const close = () => {
      const line = leg.length > 2 ? smooth(leg, 16, 3, (a, b) => this.clear(a, b), (a, b, along) => this.priceOf(a, b) <= along * 1.02, (a, b) => this.priceOf(a, b)) : leg;
      out.push(...line);
      leg = [];
    };
    cells.forEach((k, i) => {
      const p = this.middle(k);
      if (k < n) {
        // Down the middle of a path rather than along its edge.
        const on = net[k] >> 4 === 0 ? snap(p, lines, 1.6) : null;
        const before = leg[leg.length - 1];
        leg.push(on && (!before || this.clear(before, on)) && this.clear(on, i + 1 < cells.length ? this.middle(cells[i + 1]) : to) ? on : p);
        return;
      }
      leg.push(p);
      if (cells[i + 1] >= n && ((cells[i + 1] - n) ^ 1) === k - n) close();
    });
    leg.push(to);
    close();
    return out.filter((p, i) => !i || dist(p, out[i - 1]) > 1e-3);
  }

  // ---- on foot ------------------------------------------------------------------------

  /**
   * Way on foot, around everything that stands there and around sand and water. Sand is entered only to a ball that lies in it.
   * The way may have two parts with a gap between them where nothing leads from one to the other.
   * @param others things that are not part of the hole: the cart and the flag
   */
  walk(from: Vec2, to: Vec2, others: readonly Solid[] = []): Vec2[][] {
    return this.world.memo.ask(`walk ${from} ${to} ${others.map((s) => s.core)}`, () => this.findWalk(from, to, others));
  }

  private findWalk(from: Vec2, to: Vec2, others: readonly Solid[]): Vec2[][] {
    const { world } = this;
    // Whoever already stands closer to something than usual may stay as close as that.
    const near = new Map<Solid, number>();
    for (const p of [from, to]) for (const s of [...world.solids.around(p[0], p[1], BODY), ...others]) near.set(s, Math.min(near.get(s) ?? BODY, gapTo(s, p[0], p[1]) - 0.01));
    const room = (s: Solid) => near.get(s) ?? BODY;
    const sandy = (p: Vec2) => world.distanceTo("bunker", p[0], p[1]) < 0.25;
    const dry = (x: number, y: number) => world.openWater(x, y) >= SHORE || world.onDeck(x, y, 0.35);
    // A ball at the very edge of a pond is played with one foot in the water, nobody has to swim to get there.
    const wet = !dry(...from) || !dry(...to);
    const open = (a: Vec2, b: Vec2) => {
      for (const s of world.solids.around((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, dist(a, b) / 2 + BODY)) if (gapToLine(s, ...a, ...b) < room(s)) return false;
      return others.every((s) => gapToLine(s, ...a, ...b) >= room(s));
    };
    const search = (dig: boolean): { parts: Vec2[][]; there: boolean } => {
      const price = (x: number, y: number) => (!dry(x, y) ? (wet ? 60 : Infinity) : !sandy([x, y]) ? 1 : dig ? 25 : Infinity);
      const priceOf = (a: Vec2, b: Vec2) => {
        const len = dist(a, b);
        const n = Math.max(1, Math.ceil(len / 0.4));
        let sum = 0;
        for (let i = 0; i < n; i++) sum += price(lerp(a[0], b[0], (i + 0.5) / n), lerp(a[1], b[1], (i + 0.5) / n));
        return (sum / n) * len;
      };
      if (open(from, to) && priceOf(from, to) < dist(from, to) * 1.001 + 1e-6) return { parts: [[from, to]], there: true };

      const step = Math.max(0.5, dist(from, to) / 260);
      const margin = 16 + dist(from, to) * 0.3;
      const [x0, y0] = [Math.min(from[0], to[0]) - margin, Math.min(from[1], to[1]) - margin];
      const w = Math.ceil((Math.abs(from[0] - to[0]) + 2 * margin) / step);
      const h = Math.ceil((Math.abs(from[1] - to[1]) + 2 * margin) / step);
      const at = (k: number): Vec2 => [x0 + (k % w) * step, y0 + Math.floor(k / w) * step];
      if (ground.length < w * h) ground = new Float32Array(w * h);
      ground.fill(-1, 0, w * h);
      if (narrow.length < w * h) narrow = new Uint8Array(w * h);
      const beside = step * 0.71;
      const costAt = (k: number) => {
        if (ground[k] >= 0) return ground[k];
        const [x, y] = at(k);
        const stands = (s: Solid) => gapTo(s, x, y) < room(s);
        const near = (s: Solid) => gapTo(s, x, y) < room(s) + beside;
        const about = world.solids.around(x, y, BODY + beside);
        narrow[k] = others.some(near) || about.some(near) || world.distanceTo("bunker", x, y) < 0.25 + beside || world.openWater(x, y) < SHORE + beside ? 1 : 0;
        return (ground[k] = narrow[k] && (others.some(stands) || about.some(stands)) ? Infinity : price(x, y));
      };
      /** Between two places that are free there may still be a corner of something. */
      const passes = (k: number, n: number) => {
        if (!narrow[k] && !narrow[n]) return true;
        const [a, b] = [at(k), at(n)];
        return open(a, b) && price((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) < Infinity;
      };
      /** From one end as close to the other one as it gets. */
      const seek = (a: Vec2, b: Vec2): { way: Vec2[]; there: boolean } => {
        begin(w * h);
        const guess = (k: number) => long(x0 + (k % w) * step - b[0], y0 + Math.floor(k / w) * step - b[1]);
        const [i0, j0] = [Math.floor((a[0] - x0) / step), Math.floor((a[1] - y0) / step)];
        for (let r = 0, found = false; r < 4 && !found; r++)
          for (let j = j0 - r; j <= j0 + 1 + r; j++)
            for (let i = i0 - r; i <= i0 + 1 + r; i++) {
              const k = j * w + i;
              if (i < 0 || j < 0 || i >= w || j >= h || costAt(k) === Infinity || !open(a, at(k))) continue;
              best[k] = dist(a, at(k));
              prev[k] = -1;
              queue.push(k, best[k] + guess(k));
              found = true;
            }
        let [close, gap, there] = [-1, Infinity, false];
        for (let k = queue.pop(); k >= 0 && !there; k = queue.pop()) {
          const g = guess(k);
          if (g < gap) [close, gap] = [k, g];
          if (g < 1.5 * step && open(at(k), b)) {
            [close, there] = [k, true];
            break;
          }
          const i = k % w;
          const j = (k - i) / w;
          for (const s of EIGHT) {
            const [u, v] = [i + s.i, j + s.j];
            if (u < 0 || v < 0 || u >= w || v >= h) continue;
            const n = v * w + u;
            const c = costAt(n);
            if (c === Infinity) continue;
            const next = best[k] + ((ground[k] + c) / 2) * step * (s.i && s.j ? Math.SQRT2 : 1);
            if (next >= best[n] - 1e-4 || !passes(k, n)) continue;
            best[n] = next;
            prev[n] = k;
            queue.push(n, next + guess(n));
          }
        }
        const cells: Vec2[] = there ? [b] : [];
        for (let k = close; k >= 0; k = prev[k]) cells.push(at(k));
        cells.push(a);
        cells.reverse();
        return { way: cells.length > 2 ? smooth(cells, 40, 2, (p, q) => open(p, q) && priceOf(p, q) < Infinity, (p, q, along) => priceOf(p, q) <= along * 1.002, priceOf) : cells, there };
      };
      const out = seek(from, to);
      return out.there ? { parts: [out.way], there: true } : { parts: [out.way, seek(to, from).way.reverse()], there: false };
    };
    const dig = sandy(from) || sandy(to);
    const first = search(dig);
    if (first.there || dig) return first.parts;
    // Nobody trudges through a bunker that does not lead there either.
    const second = search(true);
    return second.there ? second.parts : first.parts;
  }
}
/** Price of the ground at the places of a walk, looked up when the search gets there. */
let ground = new Float32Array(0);
/** 1 where something is so close that every step has to be looked at. */
let narrow = new Uint8Array(0);

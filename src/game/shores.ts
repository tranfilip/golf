/**
 * Smooth banks. A map knows a pond as a few corners with straight lines between them. Before anything else is made from a
 * course, a curve is laid through these corners and its last kinks are ground off. The same goes for brooks and for the
 * coast, and whatever is mown or raked right beside them follows, so that nothing is left in between. Fairways and greens
 * are cut along such a curve everywhere.
 *
 * The rules, the physics and the picture all start from what comes back here: a ball gets wet exactly where the water
 * is drawn. The files of the courses keep the outlines as they were mapped.
 */
import type { Area, AreaKind, CourseData, CourseLine, Ring } from "./course/types.ts";
import { boxesTouch, distToPath, inArea, lerp, long, ringArea, ringBox, ringCentroid, smoothstep, squareToSegment, type Box, type Vec2 } from "./geom.ts";

/** Metres between two points of a curve while it is being worked on. */
const STEP = 0.8;
/** How soft the bends get: spread in metres of the bell over which every point is averaged with its neighbours. */
const SOFT = { water: 2.1, stream: 2, sand: 2, fairway: 2, green: 1.5 } as const;
/** A small pond must not melt away, so its bends stay tighter: share of the root of its area. */
const SMALL = 0.12;
/** The curve never leaves the straight line between two corners of the map by more than that. */
const BULGE = 1.2;
/** How far off a straight line a point of the result may be left out. */
const FINE = 0.04;
/** Far away from all holes the steps get longer: metres in which they double. */
const COARSER = 60;
/** Metres of dry ground that a curved brook leaves at a tee and at a cup, unless there was less of it on the map, and how far along the brook the detour begins. */
const ROOM = 1.5;
const DETOUR = 6;
/** Two pieces of water that are closer than this belong together. */
const JOINED = 0.6;
/** Metres from the water in which lawns follow its curve, and where they begin to do so. */
const BESIDE = { from: 14, all: 6 } as const;
/**
 * Where a lawn or a beach ends closer than `gap` metres to the water, it goes on right into it. Up to `to` metres the
 * outline gets back to where it was mapped.
 */
const FILLED: Partial<Record<AreaKind, { gap: number; to: number }>> = { fairway: { gap: 1, to: 3.5 }, sand: { gap: 2.5, to: 5 } };
/** How deep into the water such an outline reaches. */
const UNDER = 0.9;
/** Metres before a sharp corner of land between two waters where its rounding begins, and the cosine of the angle from which on it is none. */
const HEAD = 2.6;
const BLUNT = -0.9;

/** Length of the steps at a place, 1 next to the holes. */
type Scale = (x: number, y: number) => number;
type Curve = { p: Vec2[]; closed: boolean };

const pointsOf = (r: Ring): Vec2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[2 * i], r[2 * i + 1]]);
const gapTo = (a: Vec2, b: Vec2) => long(a[0] - b[0], a[1] - b[1]);

/** Points at the same place would make the curve turn on the spot. */
function distinct(p: readonly Vec2[], closed: boolean): Vec2[] {
  const out = p.filter((q, i) => i === 0 || gapTo(q, p[i - 1]) > 0.05);
  while (closed && out.length > 1 && gapTo(out[0], out[out.length - 1]) <= 0.05) out.pop();
  return out;
}

/** Narrowest tip of a spit or of an inlet in metres, and how much of a longer needle is cut off at most. */
const TIP = { wide: 2, cut: 4 } as const;
type Outline = { p: Vec2[]; /** Numbers of the points that stay where they are. */ held: Set<number> };
/** Needles that some maps have are cut blunt, no curve would ever make a round end of them. */
function blunt({ p, held }: Outline): Outline {
  const n = p.length;
  if (n < 5) return { p, held };
  const out: Outline = { p: [], held: new Set() };
  p.forEach((q, i) => {
    const [a, b] = [p[(i + n - 1) % n], p[(i + 1) % n]];
    const [la, lb] = [gapTo(a, q), gapTo(b, q)];
    const cos = ((a[0] - q[0]) * (b[0] - q[0]) + (a[1] - q[1]) * (b[1] - q[1])) / (la * lb || 1);
    if (held.has(i)) out.held.add(out.p.length);
    if (held.has(i) || cos < 0.5) return void out.p.push(q);
    const cut = Math.min(TIP.cut, TIP.wide / 2 / Math.sqrt(Math.max(1e-6, (1 - cos) / 2)));
    const [s, t] = [Math.min(0.5, cut / la), Math.min(0.5, cut / lb)];
    out.p.push([lerp(q[0], a[0], s), lerp(q[1], a[1], s)], [lerp(q[0], b[0], t), lerp(q[1], b[1], t)]);
  });
  return out;
}

/** Curve through all the points, a centripetal Catmull–Rom spline: it makes neither loops nor cusps. */
function through({ p, closed }: Curve, scale: Scale): Vec2[] {
  const n = p.length;
  const out: Vec2[] = [];
  const at = (i: number): Vec2 => {
    if (closed) return p[(i + n) % n];
    if (i < 0) return [2 * p[0][0] - p[1][0], 2 * p[0][1] - p[1][1]];
    return i < n ? p[i] : [2 * p[n - 1][0] - p[n - 2][0], 2 * p[n - 1][1] - p[n - 2][1]];
  };
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const len = gapTo(b, c);
    const parts = Math.max(1, Math.ceil(len / (STEP * scale(...b))));
    const [ka, kb, kc] = [Math.sqrt(gapTo(a, b)) || 1, Math.sqrt(len) || 1, Math.sqrt(gapTo(c, d)) || 1];
    /** How far the curve is away from the straight line at each of the steps. */
    const off: Vec2[] = [];
    let most = 0;
    for (let k = 0; k < parts; k++) {
      const t = (k / parts) * kb;
      const place = [0, 1].map((x) => {
        const a1 = a[x] + ((b[x] - a[x]) * (t + ka)) / ka;
        const a2 = b[x] + ((c[x] - b[x]) * t) / kb;
        const a3 = c[x] + ((d[x] - c[x]) * (t - kb)) / kc;
        const b1 = a1 + ((a2 - a1) * (t + ka)) / (ka + kb);
        const b2 = a2 + ((a3 - a2) * t) / (kb + kc);
        return b1 + ((b2 - b1) * t) / kb - lerp(b[x], c[x], k / parts);
      });
      off.push([place[0], place[1]]);
      most = Math.max(most, long(place[0], place[1]));
    }
    const kept = Math.min(1, (BULGE * scale(...b)) / (most || 1));
    off.forEach(([x, y], k) => out.push([lerp(b[0], c[0], k / parts) + x * kept, lerp(b[1], c[1], k / parts) + y * kept]));
  }
  if (!closed) out.push(p[n - 1]);
  return out;
}

/** Averages every point with its neighbours along the curve. The ends of an open one stay where they are. */
function soften({ p, closed }: Curve, soft: number, scale: Scale): Vec2[] {
  const n = p.length;
  const wrap = (i: number) => (closed ? (i + n) % n : i);
  /** Metres to the next point. */
  const next = p.map((q, i) => (closed || i < n - 1 ? gapTo(q, p[wrap(i + 1)]) : 0));
  const share = p.map((_, i) => (next[i] + (closed || i ? next[wrap(i - 1)] : 0)) / 2);
  const length = next.reduce((s, v) => s + v, 0);
  let along = 0;
  return p.map((q, i): Vec2 => {
    const wide = soft * scale(...q);
    // As far to one side as to the other, or the ends would be pulled inwards.
    const reach = Math.min(3 * wide, closed ? length * 0.45 : Math.min(along, length - along));
    along += next[i];
    let [x, y, all] = [q[0] * share[i], q[1] * share[i], share[i]];
    for (const way of [1, -1]) {
      let s = 0;
      for (let k = i; closed || (way > 0 ? k < n - 1 : k > 0); ) {
        s += next[way > 0 ? k : wrap(k - 1)];
        k = wrap(k + way);
        if (s > reach || k === i) break;
        const w = share[k] * Math.exp((-s * s) / (2 * wide * wide));
        x += p[k][0] * w;
        y += p[k][1] * w;
        all += w;
      }
    }
    return all > 0 ? [x / all, y / all] : q;
  });
}

/** Leaves out all the points that can hardly be told from a straight line (Ramer–Douglas–Peucker). */
function thin(p: readonly Vec2[], closed: boolean, scale: Scale): Vec2[] {
  const n = p.length;
  if (n < 5) return [...p];
  const all = closed ? [...p, p[0]] : p;
  const keep = new Uint8Array(all.length);
  const half = closed ? n >> 1 : all.length - 1;
  keep[0] = keep[half] = keep[all.length - 1] = 1;
  const open: [number, number][] = [[0, half], [half, all.length - 1]];
  for (let run = open.pop(); run; run = open.pop()) {
    const [a, b] = run;
    let [worst, at] = [0, 0];
    for (let i = a + 1; i < b; i++) {
      const d = Math.sqrt(squareToSegment(all[i][0], all[i][1], all[a][0], all[a][1], all[b][0], all[b][1])) / scale(...all[i]);
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst <= FINE) continue;
    keep[at] = 1;
    open.push([a, at], [at, b]);
  }
  return all.filter((_, i) => keep[i] && (!closed || i < n));
}

/**
 * Smooth outline or line. `held` are the numbers of points that do not move: there the curve may have a corner,
 * because a piece of water goes on behind it.
 */
function smooth(p: readonly Vec2[], closed: boolean, soft: number, scale: Scale, held: ReadonlySet<number> = new Set()): Vec2[] {
  if (p.length < (closed ? 3 : 2)) return [...p];
  const bend = (c: Curve) => soften({ p: through(c, scale), closed: c.closed }, soft, scale);
  if (!closed || !held.size) return bend({ p: [...p], closed });
  const stops = [...held].sort((a, b) => a - b);
  return stops.flatMap((from, k) => {
    const to = stops[(k + 1) % stops.length] + (k + 1 === stops.length ? p.length : 0);
    const run = Array.from({ length: to - from + 1 }, (_, i) => p[(from + i) % p.length]);
    // The last point is the first one of the next run.
    return (run.length > 2 ? bend({ p: run, closed: false }) : run).slice(0, -1);
  });
}

/** Banks in the squares of a grid, to find the closest one to a place. */
class Banks {
  private static readonly CELL = 16;
  /** Every edge: two ends, half the width of a brook, and the way out of the water for the edge of an area. */
  private readonly edges: number[] = [];
  private readonly cells = new Map<number, number[]>();

  private static key(i: number, j: number) {
    return (i + 32768) * 65536 + j + 32768;
  }

  private add(ax: number, ay: number, bx: number, by: number, half: number, nx: number, ny: number): void {
    const at = this.edges.push(ax, ay, bx, by, half, nx, ny) - 7;
    const { CELL } = Banks;
    const r = BESIDE.from + half;
    for (let i = Math.floor((Math.min(ax, bx) - r) / CELL); i <= (Math.max(ax, bx) + r) / CELL; i++)
      for (let j = Math.floor((Math.min(ay, by) - r) / CELL); j <= (Math.max(ay, by) + r) / CELL; j++) {
        const list = this.cells.get(Banks.key(i, j));
        if (list) list.push(at);
        else this.cells.set(Banks.key(i, j), [at]);
      }
  }

  area({ r }: Area): void {
    r.forEach((ring, k) => {
      const out = (ringArea(ring) > 0 ? 1 : -1) * (k ? -1 : 1);
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const [dx, dy] = [ring[i] - ring[j], ring[i + 1] - ring[j + 1]];
        const len = long(dx, dy) || 1;
        this.add(ring[j], ring[j + 1], ring[i], ring[i + 1], 0, (dy / len) * out, (-dx / len) * out);
      }
    });
  }

  line({ p, w }: CourseLine): void {
    for (let i = 2; i < p.length; i += 2) this.add(p[i - 2], p[i - 1], p[i], p[i + 1], w / 2, 0, 0);
  }

  /** Metres to the closest bank, negative in the water, and the way out of it. Null when there is none within reach. */
  near(x: number, y: number): { d: number; way: Vec2 } | null {
    const list = this.cells.get(Banks.key(Math.floor(x / Banks.CELL), Math.floor(y / Banks.CELL)));
    if (!list) return null;
    const e = this.edges;
    let best: { d: number; way: Vec2 } | null = null;
    for (const k of list) {
      const [ax, ay, dx, dy] = [e[k], e[k + 1], e[k + 2] - e[k], e[k + 3] - e[k + 1]];
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      const [u, v] = [x - ax - t * dx, y - ay - t * dy];
      const off = long(u, v);
      const half = e[k + 4];
      // Beside the end of an edge its own direction would say the wrong side, the next edge knows better.
      const side = half || u * e[k + 5] + v * e[k + 6] >= 0 ? 1 : -1;
      const d = half ? off - half : side * off;
      if (best && Math.abs(best.d) <= Math.abs(d) + 1e-9) continue;
      best = { d, way: off > 0.05 ? [(u / off) * side, (v / off) * side] : [e[k + 5], e[k + 6]] };
    }
    return best && best.d < BESIDE.from ? best : null;
  }
}

/** Holds the points of a ring that lie on or in some other water. Where the corner of that water touches a side of the ring, it gets a point there. */
function joints(ring: Vec2[], others: readonly Area[]): Outline {
  const p = [...ring];
  for (const { r } of others)
    for (const other of r)
      for (let i = 0; i < other.length; i += 2) {
        const v: Vec2 = [other[i], other[i + 1]];
        for (let k = 0; k < p.length; k++) {
          const [a, b] = [p[k], p[(k + 1) % p.length]];
          if (gapTo(v, a) < JOINED || gapTo(v, b) < JOINED || squareToSegment(v[0], v[1], a[0], a[1], b[0], b[1]) > JOINED * JOINED) continue;
          p.splice(k + 1, 0, v);
          break;
        }
      }
  const on = ([x, y]: Vec2) => others.some(({ r }) => inArea(x, y, r) || r.some((q) => distToPath(x, y, q, true) < JOINED));
  return { p, held: new Set(others.length ? p.flatMap((q, i) => (on(q) ? [i] : [])) : []) };
}

const grown = (b: Box, by: number): Box => [b[0] - by, b[1] - by, b[2] + by, b[3] + by];
const boxOf = (a: Area) => ringBox(a.r[0]);

/** Where the bank of a piece of water begins next to another piece: the place, the number of the ring and which way along it. */
type Exit = { at: Vec2; ring: number; way: 1 | -1 };

/** @param exits gets all the places where the bank of this water runs into another one */
function waterOf(area: Area, waters: readonly Area[], scale: Scale, exits: Exit[]): Area {
  const box = grown(boxOf(area), 1);
  const others = waters.filter((o) => o !== area && boxesTouch(boxOf(o), box));
  const r = area.r.map((ring, k) => {
    const { p, held } = blunt(joints(distinct(pointsOf(ring), true), others));
    for (const i of held) for (const way of [1, -1] as const) if (!held.has((i + way + p.length) % p.length)) exits.push({ at: p[i], ring: k, way });
    const out = thin(smooth(p, true, Math.min(SOFT.water, SMALL * Math.sqrt(Math.abs(ringArea(ring)))), scale, held), true, scale).flat();
    return out.length >= 6 ? out : ring;
  });
  return { ...area, r, c: ringCentroid(area.r[0]) };
}

/** From a corner of a ring some metres along it: the place there and how many of its points lie on the way. */
function along(p: readonly Vec2[], from: number, way: 1 | -1, metres: number): { to: Vec2; passed: number } {
  let left = metres;
  for (let k = 0; k < p.length / 3; k++) {
    const [a, b] = [p[(from + way * k + p.length) % p.length], p[(from + way * (k + 1) + p.length) % p.length]];
    const l = gapTo(a, b);
    if (l >= left) return { to: [lerp(a[0], b[0], left / l), lerp(a[1], b[1], left / l)], passed: k };
    left -= l;
  }
  return { to: p[from], passed: 0 };
}

/** Puts other points in the place of the `passed` ones that come right after the corner `at`, on the way out of it. */
function behind(area: Area, { ring, way }: Exit, at: number, passed: number, fresh: readonly Vec2[]): Area {
  const p = pointsOf(area.r[ring]);
  if (way < 0) p.reverse();
  const from = way > 0 ? at : p.length - 1 - at;
  const all = [...p.slice(from), ...p.slice(0, from)];
  all.splice(1, passed, ...fresh);
  if (way < 0) all.reverse();
  return { ...area, r: area.r.map((r, k) => (k === ring ? all.flat() : r)) };
}

/** Where two waters touch, the land between them would end in a sharp corner. The first one gets a round piece in front of it. */
function headlands(waters: Area[], exits: readonly Exit[][]): void {
  const indexOf = (p: readonly Vec2[], at: Vec2) => p.findIndex((q) => gapTo(q, at) < 0.01);
  exits.forEach((own, i) => {
    for (const e of own)
      for (let j = i + 1; j < waters.length; j++)
        for (const f of exits[j]) {
          if (gapTo(e.at, f.at) > 2 * JOINED) continue;
          const p = pointsOf(waters[i].r[e.ring]);
          const q = pointsOf(waters[j].r[f.ring]);
          const [a, b] = [indexOf(p, e.at), indexOf(q, f.at)];
          if (a < 0 || b < 0) continue;
          const [one, two] = [along(p, a, e.way, HEAD), along(q, b, f.way, HEAD)];
          const [ux, uy, vx, vy] = [one.to[0] - e.at[0], one.to[1] - e.at[1], two.to[0] - f.at[0], two.to[1] - f.at[1]];
          const mid: Vec2 = [(one.to[0] + two.to[0]) / 2, (one.to[1] + two.to[1]) / 2];
          // A bank that simply goes on needs nothing, and in front of a corner of the water there is no land.
          if (ux * vx + uy * vy < BLUNT * long(ux, uy) * long(vx, vy) || [i, j].some((k) => inArea(...mid, waters[k].r))) continue;
          const round = Array.from({ length: 7 }, (_, k): Vec2 => {
            const t = k / 6;
            const [s, c, o] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
            return [s * two.to[0] + c * e.at[0] + o * one.to[0], s * two.to[1] + c * e.at[1] + o * one.to[1]];
          });
          waters[i] = behind(waters[i], e, a, one.passed, round);
          // The side towards the round piece becomes a straight line, both of them share it.
          waters[j] = behind(waters[j], f, b, two.passed, [two.to]);
        }
  });
}

/** A curve that comes closer to a tee or to a cup than the line on the map did makes a little detour around it. */
function around(p: Vec2[], mapped: Ring, half: number, spots: readonly Vec2[]): Vec2[] {
  let out = p;
  for (const s of spots) {
    const want = Math.min(distToPath(...s, mapped, false), half + ROOM);
    // On the map it runs right through there, so be it.
    if (want <= half) continue;
    for (let k = 0; k < 4; k++) {
      const q = nearest(s, out.flat(), false);
      const off = gapTo(q, s);
      if (off >= want - 1e-3 || off < 1e-6) break;
      const [u, v] = [(q[0] - s[0]) / off, (q[1] - s[1]) / off];
      out = out.map(([x, y]) => {
        const push = (want + 0.02 - off) * smoothstep(1 - gapTo([x, y], q) / DETOUR);
        return [x + u * push, y + v * push];
      });
    }
  }
  return out;
}

/** Brooks bend softly as well, and they still reach whatever they flow into. */
function streamsOf(lines: readonly CourseLine[], spots: readonly Vec2[], before: readonly Area[], after: readonly Area[], scale: Scale): Map<CourseLine, CourseLine> {
  const streams = lines.filter((l) => l.k === "stream" && l.p.length >= 4);
  const curves = new Map(streams.map((l) => [l, around(smooth(distinct(pointsOf(l.p), false), false, SOFT.stream, scale), l.p, l.w / 2, spots)]));
  return new Map(streams.map((l) => {
    const p = [...curves.get(l)!];
    for (const [own, last] of [[l.p.slice(0, 2), false], [l.p.slice(-2), true]] as const) {
      const [x, y] = own;
      let to: Vec2 | null = null;
      for (const other of streams) {
        // Another brook that it runs into has moved a little.
        if (other === l || distToPath(x, y, other.p, false) > JOINED) continue;
        const curve = curves.get(other)!;
        to = nearest([x, y], curve.flat(), false);
      }
      before.forEach((a, i) => {
        const r = a.r.map((ring) => distToPath(x, y, ring, true));
        const d = Math.min(...r) * (inArea(x, y, a.r) ? -1 : 1);
        if (d > 3 || d < -4) return;
        const q = nearest([x, y], after[i].r[r.indexOf(Math.min(...r))], true);
        const [u, v] = [q[0] - x, q[1] - y];
        const out = inArea(x, y, after[i].r) ? -1 : 1;
        const len = long(u, v);
        // Far enough into the pond that its round end does not show.
        if (len > 0.05) to = [q[0] + (u / len) * out * 2.5, q[1] + (v / len) * out * 2.5];
      });
      if (to && gapTo(to, [x, y]) > 0.05) last ? p.push(to) : p.unshift(to);
    }
    return [l, { ...l, p: thin(p, false, scale).flat() }];
  }));
}

/** Place on a path or a ring that is closest to a point. */
function nearest([x, y]: Vec2, r: Ring, closed: boolean): Vec2 {
  let best: Vec2 = [r[0], r[1]];
  let least = Infinity;
  for (let i = closed ? 0 : 2; i < r.length; i += 2) {
    const j = i ? i - 2 : r.length - 2;
    const [dx, dy] = [r[i] - r[j], r[i + 1] - r[j + 1]];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - r[j]) * dx + (y - r[j + 1]) * dy) / len2)) : 0;
    const q: Vec2 = [r[j] + dx * t, r[j + 1] + dy * t];
    const d = gapTo(q, [x, y]);
    if (d < least) [best, least] = [q, d];
  }
  return best;
}

/**
 * Lawns and beaches next to the water take over its curve. Fairways and greens are cut along a curve everywhere, their
 * edge is a clean step in the grass and every corner of the map would show. The rest of a beach stays as it was mapped.
 */
function besideOf(area: Area, banks: Banks, scale: Scale): Area {
  const soft = SOFT[area.k as "sand" | "fairway" | "green"];
  const fill = FILLED[area.k];
  const mown = area.k !== "sand";
  let changed = false;
  const r = area.r.map((ring) => {
    const p = distinct(pointsOf(ring), true);
    if (p.length < 3) return ring;
    // The same number of points before and after, so that one can fade into the other.
    const straight = p.flatMap((a, i): Vec2[] => {
      const b = p[(i + 1) % p.length];
      const parts = Math.max(1, Math.ceil(gapTo(a, b) / (STEP * scale(...a))));
      return Array.from({ length: parts }, (_, k) => [lerp(a[0], b[0], k / parts), lerp(a[1], b[1], k / parts)]);
    });
    const near = straight.map((q) => banks.near(...q));
    if (!mown && !near.some((n) => n && n.d < BESIDE.from && n.d > -BESIDE.from)) return ring;
    changed = true;
    const round = smooth(p, true, Math.min(soft, SMALL * Math.sqrt(Math.abs(ringArea(ring)))), scale);
    const moved = straight.map((q, i): Vec2 => {
      const n = near[i];
      if (!n) return mown ? round[i] : q;
      const k = mown ? 1 : 1 - smoothstep((n.d - BESIDE.all) / (BESIDE.from - BESIDE.all));
      const s: Vec2 = [lerp(q[0], round[i][0], k), lerp(q[1], round[i][1], k)];
      const now = fill && banks.near(...s);
      if (!fill || !now || now.d >= fill.to || now.d <= -UNDER) return s;
      const to = now.d <= fill.gap ? -UNDER : lerp(-UNDER, fill.to, (now.d - fill.gap) / (fill.to - fill.gap));
      return [s[0] + now.way[0] * (to - now.d), s[1] + now.way[1] * (to - now.d)];
    });
    return thin(distinct(moved, true), true, scale).flat();
  });
  return changed ? { ...area, r, c: ringCentroid(area.r[0]) } : area;
}

const made = new WeakMap<CourseData, CourseData>();
/** What is different on a course with smooth banks, by the numbers of its areas and lines. */
export type Shores = { areas: { i: number; r: Float64Array[]; c: Vec2 }[]; lines: { i: number; p: Float64Array }[] };
/** Curves for a page that does not want to work them out itself. On a course with many ponds that would hold up its picture for a tenth of a second. */
export function shoresOf(course: CourseData): Shores {
  const { areas, lines } = shored(course);
  return {
    areas: areas.flatMap((a, i) => (a === course.areas[i] ? [] : [{ i, r: a.r.map((ring) => Float64Array.from(ring)), c: a.c! }])),
    lines: lines.flatMap((l, i) => (l === course.lines[i] ? [] : [{ i, p: Float64Array.from(l.p) }])),
  };
}
/** From now on `shored` knows the answer for this course. */
export function takeShores(course: CourseData, shores: Shores): void {
  if (made.has(course)) return;
  const [areas, lines] = [[...course.areas], [...course.lines]];
  for (const { i, r, c } of shores.areas) areas[i] = { ...areas[i], r: r.map((ring) => Array.from(ring)), c };
  for (const { i, p } of shores.lines) lines[i] = { ...lines[i], p: Array.from(p) };
  keep(course, { ...course, areas, lines });
}
function keep(course: CourseData, out: CourseData): CourseData {
  made.set(course, out);
  made.set(out, out);
  return out;
}

/** The course with smooth banks. It is worked out once, and whoever asks for the banks of one that has them already gets the same again. */
export function shored(course: CourseData): CourseData {
  const known = made.get(course);
  if (known) return known;
  const [x0, y0, x1, y1] = grown(ringBox(course.holes.flatMap((h) => h.line.flat())), 150);
  const scale: Scale = (x, y) => 1 + Math.max(x0 - x, x - x1, y0 - y, y - y1, 0) / COARSER;
  const waters = course.areas.filter((a) => a.k === "water");
  const exits: Exit[][] = waters.map(() => []);
  const smoothed = waters.map((a, i) => waterOf(a, waters, scale, exits[i]));
  headlands(smoothed, exits);
  const spots = course.holes.flatMap((h): Vec2[] => [h.line[0], h.pin]);
  const streams = streamsOf(course.lines, spots, waters, smoothed, scale);
  const lines = course.lines.map((l) => streams.get(l) ?? l);
  const banks = new Banks();
  for (const a of smoothed) banks.area(a);
  for (const l of streams.values()) banks.line(l);
  const water = new Map(waters.map((a, i) => [a, smoothed[i]]));
  const areas = course.areas.map((a) => water.get(a) ?? (a.k === "fairway" || a.k === "green" || a.k === "sand" ? besideOf(a, banks, scale) : a));
  return keep(course, { ...course, areas, lines });
}

/**
 * Where the small things stand: furniture, stones, flowers, reeds and animals. Only places, no models.
 * Nothing overlaps: every thing brings the room it takes and is put down only where that room is still free.
 */
import { bridgeSolid, buildingSolid, clumpAt, fenceSolid, houseSolid, pierSolid, plantAt, signTurn, thingAt, viaductSolid, type Thing } from "./footprints.ts";
import { boxesTouch, hash2, inArea, long, noise2, resample, ringBox, smoothstep, stringSeed, type Vec2 } from "./geom.ts";
import { HEADROOM } from "./planting.ts";
import { disc, gapTo, Solids, type Solid } from "./solids.ts";
import { isOpen, Surf } from "./surface.ts";
import type { Pier } from "./jetty.ts";
import { treeSolids } from "./woods.ts";
import type { HoleWorld } from "./world.ts";

export type Spot = { x: number; y: number; turn: number; s: number };
export type Plant = Spot & { kind: "tuft" | "tall" | "flower" | "reed" | "lily" | "fern" | "shroom"; tone: number };
export type Pond = { x: number; y: number; r: number; count: number; seed: number };

export type Decor = {
  teeMarkers: Spot[];
  sign: Spot | null;
  benches: Spot[];
  bins: Spot[];
  posts: (Spot & { metres: number })[];
  rakes: Spot[];
  stakes: { out: Spot[]; wet: Spot[] };
  rocks: (Spot & { kind: 0 | 1 })[];
  /** Barrels and boxes that somebody has left standing: 0 a barrel, 1 a crate, 2 a small pile of both. */
  crates: (Spot & { kind: 0 | 1 | 2 })[];
  lanterns: Spot[];
  piers: Pier[];
  boats: Spot[];
  /** Bridges of railways that cross a river somewhere near the hole. */
  viaducts: Pier[];
  /** Big slabs of stone at the bank, half of them in the water. */
  slabs: Spot[];
  /** What can be seen on the bottom of the water. */
  sunken: (Spot & { kind: 0 | 1 | 2 | 3 })[];
  plants: Plant[];
  /** Clumps of long grass in the rough, `TUFT` numbers for each: x, y, size, turn and tone. */
  tufts: Float32Array;
  ponds: Pond[];
  /** Flower beds that butterflies like, with the radius in which they meet nothing but flowers. */
  beds: [number, number, number][];
};

/** Numbers for each clump of grass. */
export const TUFT = 5;

const spot = (p: Vec2, turn = 0, s = 1): Spot => ({ x: p[0], y: p[1], turn, s });

/** Room for somebody on foot between two things that stand around. */
const GAP = 1.05;
/** Whoever stands at a ball right on the edge of a green, a tee or a bunker has nothing in the way. */
const ELBOWS = 1.6;
/** The cart leaves its path by a hand's breadth now and then. */
const ROADSIDE = 0.8;
/** Furniture stands on slopes up to this. */
const HILLSIDE = 0.35;
/** Nothing stands around a parked cart. */
const PARKING = 2.6;
/** Places on the outline of a thing, for asking the ground below it. */
function* rim({ core, x, y }: Solid): Generator<Vec2> {
  yield [x, y];
  for (let i = 0, j = core.length - 2; core.length > 2 && i < core.length; j = i, i += 2) {
    const n = Math.ceil(long(core[i] - core[j], core[i + 1] - core[j + 1]) / 0.4);
    for (let k = 0; k < n; k++) yield [core[j] + ((core[i] - core[j]) * k) / n, core[j + 1] + ((core[i + 1] - core[j + 1]) * k) / n];
  }
}

/** Keeps account of the room that is taken. */
class Layout {
  /** Everything, down to the last flower. */
  readonly taken = new Solids(2);
  /** Whatever somebody on foot has to walk around. */
  private readonly low = new Solids();
  private readonly parked: Solid[];
  private readonly world: HoleWorld;

  constructor(world: HoleWorld, viaducts: readonly Pier[]) {
    this.world = world;
    const { parking } = world;
    this.parked = [disc(...parking.tee, PARKING, 99), disc(...parking.green, PARKING, 99)];
    const reach = [world.box[0] - 8, world.box[1] - 8, world.box[2] + 8, world.box[3] + 8] as const;
    for (const t of [...world.trees, ...world.far]) {
      if (t.x < reach[0] || t.y < reach[1] || t.x > reach[2] || t.y > reach[3]) continue;
      const parts = treeSolids(t.look, t.x, t.y, t.s);
      this.taken.add(...parts);
      this.low.add(...parts.filter((p) => p.from < HEADROOM));
    }
    const walls = world.course.buildings.filter((b) => boxesTouch(ringBox(b.r), world.view)).map(buildingSolid);
    if (world.house) walls.push(houseSolid(world.house));
    walls.push(...world.marks.flatMap((m) => m.solids), ...world.fences.map(fenceSolid));
    this.taken.add(...walls, ...world.bridges.map(bridgeSolid), ...world.piers.map(pierSolid), ...viaducts.map(viaductSolid));
    this.low.add(...walls);
  }

  /** Metres of a thing to the nearest edge of a path, a tee, a fairway, a green or a bunker. */
  offPlay(s: Solid, gap: number): boolean {
    for (const [x, y] of rim(s)) if (this.world.playDistance(x, y, s.r + gap + 0.01) < s.r + gap) return false;
    return true;
  }

  /** Whether a piece of furniture can stand here without being in anybody's way. */
  free(s: Solid, gap = GAP): boolean {
    const { world } = this;
    if (!world.inside(s.x, s.y) || !this.taken.fits(s) || !this.low.fits(s, gap) || !this.offPlay(s, ROADSIDE)) return false;
    // Nobody puts a bench on the side of a cliff.
    if (world.land && long(...world.slope(s.x, s.y)) > HILLSIDE) return false;
    if (this.parked.some((p) => long(p.x - s.x, p.y - s.y) < p.r + s.reach && gapTo(s, p.x, p.y) < p.r)) return false;
    for (const [x, y] of rim(s)) {
      if (world.firmDistance(x, y) < s.r + 0.6) return false;
      if ((["green", "tee", "bunker"] as const).some((k) => world.distanceTo(k, x, y) < s.r + ELBOWS)) return false;
    }
    return true;
  }

  /** Puts a thing on the first of these places that is free. */
  put(kind: Thing, spots: Iterable<Spot>, gap?: number): Spot | null {
    for (const s of spots) {
      const solid = thingAt(kind, s);
      if (!this.free(solid, gap)) continue;
      this.taken.add(solid);
      this.low.add(solid);
      return s;
    }
    return null;
  }

  /** Metres to the nearest thing that is taller than a flower, at most `reach`. */
  tall(x: number, y: number, reach: number): number {
    let d = reach;
    for (const s of this.taken.around(x, y, reach)) if (s.to > 0.8 && s.from < 2.2) d = Math.min(d, gapTo(s, x, y));
    return d;
  }

  /** Puts something into the water or at its bank, where nobody walks. */
  float(kind: Thing, s: Spot): boolean {
    const solid = thingAt(kind, s);
    if (!this.taken.fits(solid) || !this.offPlay(solid, 0.1)) return false;
    this.taken.add(solid);
    this.low.add(solid);
    return true;
  }

  /** Plants may be smaller than they were meant to be. Returns the size, 0 when there is no room at all. */
  sow(at: (s: number) => Solid, s: number): number {
    for (const size of [s, s * 0.8, s * 0.64]) {
      const solid = at(size);
      if (!this.taken.fits(solid) || !this.offPlay(solid, 0.02)) continue;
      this.taken.add(solid);
      return size;
    }
    return 0;
  }
}

export function planDecor(world: HoleWorld): Decor {
  const { line, pin } = world.hole;
  const seed = stringSeed(world.course.id) % 9973;
  const [tee, next] = line;
  const len = long(next[0] - tee[0], next[1] - tee[1]);
  const u: Vec2 = [(next[0] - tee[0]) / len, (next[1] - tee[1]) / len];
  const yaw = Math.atan2(u[1], u[0]);
  const by = (f: number, s: number): Vec2 => [tee[0] + u[0] * f - u[1] * s, tee[1] + u[1] * f + u[0] * s];
  const crossings = viaducts(world);
  const layout = new Layout(world, crossings);

  // --- around the tee -------------------------------------------------------
  // Between the markers lies the ball, they are the only things that belong on the grass of a tee.
  const pairs = [1.5, 0.8, 0, 2.3].flatMap((f) => [2.5, 2.2, 1.9, 1.6].map((s) => [by(f, s), by(f, -s)]));
  const offPath = (p: Vec2) => world.pathDistance(...p) > 0.25;
  const beside = pairs.filter((q) => q.every(offPath));
  const teeMarkers = (beside.find((q) => q.every((p) => world.distanceTo("tee", ...p) < -0.25)) ?? beside[0] ?? pairs[0].filter(offPath)).map((p) => spot(p));
  layout.taken.add(...teeMarkers.map((s) => thingAt("marker", s)));
  // The golfer stands on the left, so the furniture prefers the right.
  const near = (f: number, s: number) => [1, 1.3, 1.7, 2.2, 2.7].flatMap((k) => [by(f, -s * k), by(f, s * k), by(f + 2, -s * k), by(f - 2, s * k), by(f + 5, -s * k), by(f - 4, -s * k)]);
  const side = (p: Vec2) => Math.sign(-u[1] * (p[0] - tee[0]) + u[0] * (p[1] - tee[1])) || 1;
  // Which way things look depends on the side of the tee they end up on.
  const facing = (list: Vec2[], turn: (side: number) => number) => list.map((p) => spot(p, turn(side(p))));
  const board = layout.put("sign", facing(near(4.5, 5.4), (k) => yaw + Math.PI + 0.5 * k).map(signTurn));
  const sign = board && { ...board, turn: board.turn - Math.PI / 2 };
  const bench = layout.put("bench", facing(near(-0.5, 6.6), (k) => yaw + (k > 0 ? 0 : Math.PI)));
  const nextTo = (p: Vec2, d: number): Vec2[] => [[p[0] - u[0] * d, p[1] - u[1] * d], [p[0] + u[0] * d, p[1] + u[1] * d], ...near(-2.5, 6.2)];
  const place = (s: Spot): Vec2 => [s.x, s.y];
  const bin = layout.put("bin", facing(bench ? nextTo(place(bench), 2.6) : near(-3, 6.4), () => yaw));
  const benches: Spot[] = bench ? [bench] : [];
  const bins: Spot[] = bin ? [bin] : [];

  // --- around the green -----------------------------------------------------
  const from = line[line.length - 2];
  const back = Math.atan2(pin[1] - from[1], pin[0] - from[0]);
  const seats: Spot[] = [];
  for (let r = 13; r < 37; r += 3)
    for (const a of [2.2, -2.2, 1.7, -1.7, 2.7, -2.7]) {
      const p: Vec2 = [pin[0] - Math.cos(back + a) * r, pin[1] - Math.sin(back + a) * r];
      seats.push(spot(p, Math.atan2(pin[1] - p[1], pin[0] - p[0]) + Math.PI / 2));
    }
  const rest = layout.put("bench", seats);
  if (rest) {
    benches.push(rest);
    const b = layout.put("bin", [2.5, -2.5].map((d) => spot([rest.x + Math.cos(rest.turn) * d, rest.y + Math.sin(rest.turn) * d], rest.turn - Math.PI / 2)));
    if (b) bins.push(b);
  }

  // --- along the hole -------------------------------------------------------
  const posts: Decor["posts"] = [];
  for (const metres of [50, 100, 150]) {
    if (world.hole.length < metres + 60) continue;
    // Beside the fairway at the asked distance from the pin.
    const spots = Array.from({ length: 40 }, (_, a) => {
      const t = Math.atan2(from[1] - pin[1], from[0] - pin[0]) + (a % 2 ? 1 : -1) * (a / 40) * 0.8;
      return spot([pin[0] + Math.cos(t) * metres, pin[1] + Math.sin(t) * metres], t);
    });
    const post = layout.put("post", spots.filter((p) => isOpen(world.plannedAt(p.x, p.y)) && world.lineDistance(p.x, p.y) <= 40));
    if (post) posts.push({ ...post, metres });
  }

  const rakes: Spot[] = [];
  for (const s of world.shapes) {
    if (s.area.k !== "bunker" || world.lineDistance(s.cx, s.cy) > 45) continue;
    // Beside the sand, in line with its edge.
    const ring = resample(s.area.r[0], 2.5, true);
    const rake = layout.put("rake", ring.flatMap((p, i) => {
      const q = ring[(i + 1) % ring.length];
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      const l = long(dx, dy) || 1;
      return [1, -1].map((k): Spot => spot([(p[0] + q[0]) / 2 + (dy / l) * k * (ELBOWS + 0.45), (p[1] + q[1]) / 2 - (dx / l) * k * (ELBOWS + 0.45)], Math.atan2(dy, dx) + (hash2(i, Math.round(p[0]), seed) - 0.5) * 0.4));
    }).filter((p) => !inArea(p.x, p.y, s.area.r)));
    if (rake) rakes.push(rake);
  }

  // --- lanterns, barrels and boxes ------------------------------------------
  const lanterns: Spot[] = [];
  const light = (list: Spot[], gap?: number) => {
    const s = layout.put("lantern", list.filter((q) => lanterns.every((o) => long(o.x - q.x, o.y - q.y) > 7)), gap);
    if (s) lanterns.push(s);
  };
  light(near(-3.4, 4.6).map((p) => spot(p, yaw)));
  const stop = world.parking.green;
  const around = (c: Vec2, r: number): Vec2[] => Array.from({ length: 24 }, (_, i) => [c[0] + Math.cos(i * 0.524) * (r + (i > 11 ? 1 : 0)), c[1] + Math.sin(i * 0.524) * (r + (i > 11 ? 1 : 0))]);
  // The arm points at the cart.
  const over = (c: Vec2) => around(c, 3.7).map((p) => spot(p, Math.atan2(c[1] - p[1], c[0] - p[0])));
  light(over(stop));
  light(over(world.parking.tee));
  for (const b of world.bridges.slice(0, 6))
    for (const k of [1, -1]) {
      const list = [1.25, 1.7].map((off): Spot => {
        const [f, w] = [(b.len / 2 + (b.flat ? 0.6 : 1.9)) * k, (b.w / 2 + off) * k];
        return spot([b.x + Math.cos(b.yaw) * f - Math.sin(b.yaw) * w, b.y + Math.sin(b.yaw) * f + Math.cos(b.yaw) * w], b.yaw + (k > 0 ? Math.PI : 0));
      });
      light(list, 0.3);
    }
  // Along the path to the green, one every now and then. On a small island it may cross right in front of the tee, where a lamp would hide the flag.
  const hides = (p: Spot) => world.airy && world.lineDistance(p.x, p.y) < 6 && long(p.x - world.hole.line[0][0], p.y - world.hole.line[0][1]) < 60;
  for (const { line: path } of world.paths) {
    if (lanterns.length >= 12) break;
    if (path.k !== "path") continue;
    const way = resample(path.p, 2, false);
    for (let i = 9; i < way.length - 3 && lanterns.length < 12; i += 17) {
      if (!world.inside(...way[i]) || world.lineDistance(...way[i]) >= 48) continue;
      const list = [i, i + 2, i - 2].flatMap((n) => {
        const [a, b] = [way[n - 1], way[Math.min(n + 1, way.length - 1)]];
        const l = long(b[0] - a[0], b[1] - a[1]) || 1;
        // The lamp hangs beside the path, not above it.
        const d = path.w / 2 + 1.72;
        const at = way[Math.min(n, way.length - 1)];
        return [1, -1].map((k) => spot([at[0] - ((b[1] - a[1]) / l) * d * k, at[1] + ((b[0] - a[0]) / l) * d * k], Math.atan2(b[1] - a[1], b[0] - a[0]) - (Math.PI / 2) * k));
      });
      light(list.filter((p) => !hides(p)));
    }
  }
  const crates: Decor["crates"] = [];
  const store = (list: Vec2[], kind: 0 | 1 | 2) => {
    const s = layout.put(`crate${kind}`, list.map((p) => spot(p, hash2(Math.round(p[0] * 3), Math.round(p[1] * 3), seed) * 6)));
    if (s) crates.push({ ...s, kind });
  };
  store(near(-5, 7), 2);
  store(around(stop, 4.4), 0);
  const { piers } = world;
  const boats: Spot[] = [];
  for (const [i, p] of piers.entries()) {
    const at = (f: number, s: number): Vec2 => [p.x + Math.cos(p.yaw) * f - Math.sin(p.yaw) * s, p.y + Math.sin(p.yaw) * f + Math.cos(p.yaw) * s];
    store([at(-2.2, 2.4), at(-2.2, -2.4), at(-3, 3), at(-3.4, -3)], i % 2 ? 1 : 2);
    light([at(-1.6, -p.w / 2 - 1.3), at(-1.6, p.w / 2 + 1.3), at(-2.4, p.w / 2 + 1.6)].map((q) => spot(q, p.yaw)));
    for (const [f, k] of [[2.4, 1], [2.4, -1], [3.6, 1], [3.6, -1]] as const) {
      const b = spot(at(p.len - f, (p.w / 2 + 1.12) * k), p.yaw + 0.05 * k);
      if (world.frozen || boats.length > i || world.waterAreaDistance(b.x, b.y) > -1.5 || !layout.float("boat", b)) continue;
      boats.push(b);
    }
  }

  const posted = stakes(world, layout);
  const floor = bottom(world, seed, layout);
  const water = ponds(world, seed, layout);
  const grown = meadow(world, seed, layout, () => planted(world, layout, sign && thingAt("sign", signTurn(sign)), bench && thingAt("bench", bench), seed + world.hole.n * 31));
  return {
    teeMarkers, sign, benches, bins, posts, rakes,
    stakes: posted,
    crates, lanterns, piers, boats, viaducts: crossings,
    ...grown,
    ...floor,
    tufts: tufts(world, seed, layout),
    ponds: water,
  };
}

/** The railway is not part of the game, so its bridges are only looked for here. */
function viaducts(world: HoleWorld): Pier[] {
  const out: Pier[] = [];
  for (const l of world.course.lines) {
    if (l.k !== "rail") continue;
    let start: Vec2 | null = null;
    let last: Vec2 | null = null;
    for (const q of resample(l.p, 2, false)) {
      const wet = q[0] > world.view[0] && q[0] < world.view[2] && q[1] > world.view[1] && q[1] < world.view[3] && world.lineDistance(...q) < 200 && world.waterAreaDistance(...q) < 0;
      if (wet && !start) start = last ?? q;
      if (!wet && start) {
        const [dx, dy] = [q[0] - start[0], q[1] - start[1]];
        const len = long(dx, dy);
        // A footbridge that runs close by keeps its planks free of the girders.
        let w = l.w + 1;
        for (const b of world.bridges) {
          const along = ((b.x - start[0]) * dx + (b.y - start[1]) * dy) / len;
          const beside = Math.abs((b.x - start[0]) * dy - (b.y - start[1]) * dx) / len;
          if (along > -b.len / 2 && along < len + b.len / 2) w = Math.max(2.4, Math.min(w, 2 * (beside - b.w / 2 - (b.road ? 1.25 : 0.95))));
        }
        out.push({ x: start[0], y: start[1], z: Math.max(world.height(...start), world.height(...q)) + 0.12, yaw: Math.atan2(dy, dx), len, w });
        start = null;
      }
      last = q;
    }
  }
  return out;
}

/** Slabs of stone along the banks, and stones, weed and shells on the bottom. */
function bottom(world: HoleWorld, seed: number, layout: Layout): Pick<Decor, "slabs" | "sunken"> {
  const slabs: Spot[] = [];
  const sunken: Decor["sunken"] = [];
  // Nothing lies at the bottom of lava, and its banks are made of it.
  if (world.molten) return { slabs, sunken };
  const clear = (x: number, y: number, d: number) =>
    world.bridges.every((b) => long(b.x - x, b.y - y) > b.len / 2 + d) && world.piers.every((p) => long(p.x - x, p.y - y) > d + 1);
  for (const s of world.shapes) {
    if (s.area.k !== "water" || (world.airy && s.area.z !== undefined)) continue;
    for (const [i, p] of resample(s.area.r[0], 5.5, true).entries()) {
      const h = hash2(Math.round(p[0]), Math.round(p[1]), seed + 41);
      if (slabs.length >= 90 || !world.inside(p[0], p[1]) || world.lineDistance(p[0], p[1]) > 76 || noise2(i / 3, s.cx / 9, seed + 42) < 0.02 || h > 0.72 || !clear(p[0], p[1], 2)) continue;
      if (world.distanceTo("green", p[0], p[1]) < 3) continue;
      const size = 0.6 + hash2(i, 3, seed) * 0.75;
      const slab = [1, 0.8, 0.62].map((k): Spot => ({ x: p[0], y: p[1], turn: h * 40, s: size * k })).find((q) => layout.float("slab", q));
      if (slab) slabs.push(slab);
    }
  }
  const STEP = 2.7;
  const [x0, y0, x1, y1] = world.box;
  const drop = (x: number, y: number, turn: number, s: number, kind: 0 | 1 | 2 | 3) => {
    if (sunken.length < 520 && layout.float(`sunken${kind}`, { x, y, turn, s })) sunken.push({ x, y, turn, s, kind });
  };
  for (let i = Math.floor(x0 / STEP); i < x1 / STEP; i++)
    for (let j = Math.floor(y0 / STEP); j < y1 / STEP; j++) {
      const x = (i + hash2(i, j, seed + 43)) * STEP;
      const y = (j + hash2(i, j, seed + 44)) * STEP;
      // Nobody looks down to the bottom of the sea from the top of a cliff.
      if (!world.inside(x, y) || world.plannedAt(x, y) !== Surf.Water || (world.ledge && world.seaDistance(x, y) < 0)) continue;
      const deep = -world.waterDistance(x, y);
      const off = world.lineDistance(x, y);
      if (deep < 0.35 || off > 80) continue;
      const h = hash2(i, j, seed + 45);
      const garden = noise2(x / 12, y / 12, seed + 46);
      const turn = h * 50;
      const s = 0.7 + hash2(i, j, seed + 47) * 0.8;
      if (deep < 1.2) {
        if (h < 0.4) drop(x, y, turn, s * 0.5, 1);
      } else if (garden > 0.12 && h < 0.6) drop(x, y, turn, s, h < 0.42 ? 2 : 3);
      else if (garden < -0.2 && deep > 2.4 && h < 0.3) drop(x, y, turn, s * 1.25, 0);
      else if (h > 0.86) drop(x, y, turn, s, 1);
    }
  return { slabs, sunken };
}

/** Flowers along the foot of the sign and beside the bench, somebody takes care of the tee. */
function planted(world: HoleWorld, layout: Layout, sign: Solid | null, bench: Solid | null, seed: number): Plant[] {
  const list: Plant[] = [];
  if (world.frozen) return list;
  const bed = (around: Solid, count: number, near: number, far: number) => {
    for (let i = 0; i < count; i++) {
      const t = (i / count) * 6.283 + hash2(i, 1, seed) * 0.3;
      const gap = near + (far - near) * hash2(i, 2, seed);
      // Outwards until the thing itself lies behind.
      let r = 0.3;
      while (gapTo(around, around.x + Math.cos(t) * r, around.y + Math.sin(t) * r) < gap) r += 0.05;
      const [x, y] = [around.x + Math.cos(t) * r, around.y + Math.sin(t) * r];
      const k = world.plannedAt(x, y);
      if (!isOpen(k) && k !== Surf.Semi && k !== Surf.Forest) continue;
      const s = layout.sow((size) => plantAt({ kind: "flower", x, y, s: size }), 0.8 + hash2(i, 3, seed) * 0.35);
      if (s) list.push({ kind: "flower", x, y, turn: t * 3, s, tone: (i + seed) % 5 });
    }
  };
  if (sign) bed(sign, 16, 0.46, 0.75);
  if (bench) bed(bench, 7, 0.5, 0.75);
  return list;
}

function stakes(world: HoleWorld, layout: Layout): Decor["stakes"] {
  const out: Spot[] = [];
  const wet: Spot[] = [];
  const apart = (list: Spot[], x: number, y: number, d: number) => !list.some((q) => long(q.x - x, q.y - y) < d);
  /** Something may stand on the very spot, then a step to the side will do. */
  const drive = (list: Spot[], most: number, x: number, y: number, dx: number, dy: number, d: number) => {
    if (list.length >= most || !apart(list, x, y, d)) return;
    const l = long(dx, dy) || 1;
    const s = layout.put("stake", [0, 1, -1, 2, -2, 3, -3].map((k) => spot([x + (dx / l) * k, y + (dy / l) * k])));
    if (s) list.push(s);
  };
  for (const r of world.outline) {
    const ring = resample(r, 15, true);
    ring.forEach(([x, y], i) => {
      const q = ring[(i + 1) % ring.length];
      if (world.inside(x, y) && world.lineDistance(x, y) <= 78) drive(out, 70, x, y, q[0] - x, q[1] - y, 9);
    });
  }
  for (const s of world.shapes) {
    // Ice costs no stroke, so nothing marks it. Nobody needs a stake to see the sea.
    if (s.area.k !== "water" || s.area.z !== undefined || world.frozen) continue;
    for (const p of resample(s.area.r[0], 17, true)) {
      if (!world.inside(p[0], p[1]) || world.lineDistance(p[0], p[1]) > 70) continue;
      const [dx, dy] = [p[0] - s.cx, p[1] - s.cy];
      const l = long(dx, dy) || 1;
      drive(wet, 40, p[0] + (dx / l) * 1.8, p[1] + (dy / l) * 1.8, -dy, dx, 10);
    }
  }
  return { out, wet };
}

/** Grass, flowers and stones. The closer to the hole, the thicker. */
function meadow(world: HoleWorld, seed: number, layout: Layout, garden: () => Plant[]): Pick<Decor, "plants" | "rocks" | "beds"> {
  const wanted: Plant[] = [];
  const rocks: Decor["rocks"] = [];
  const blooms: Vec2[] = [];
  const add = (kind: Plant["kind"], x: number, y: number, s: number, tone: number, turn = hash2(Math.round(x * 9), Math.round(y * 9), 5) * 6.28) => {
    // Only dry grass and reeds look out of the snow, and not many of them.
    if (world.frozen && (kind === "flower" || kind === "fern" || kind === "shroom" || kind === "lily" || (kind === "tuft" && hash2(Math.round(x * 7), Math.round(y * 7), 6) > 0.3))) return;
    wanted.push({ kind, x, y, s, tone, turn });
  };
  const stone = (x: number, y: number, turn: number, s: number, kind: 0 | 1) => {
    if (rocks.length < 180 && layout.put(`stone${kind}`, [{ x, y, turn, s }])) rocks.push({ x, y, turn, s, kind });
  };
  const STEP = 1.7;
  const [x0, y0, x1, y1] = world.box;
  for (let i = Math.floor(x0 / STEP); i < x1 / STEP; i++)
    for (let j = Math.floor(y0 / STEP); j < y1 / STEP; j++) {
      const h = hash2(i, j, seed + 1);
      const x = (i + hash2(i, j, seed + 2)) * STEP;
      const y = (j + hash2(i, j, seed + 3)) * STEP;
      if (!world.inside(x, y)) continue;
      const k = world.plannedAt(x, y);
      if (!isOpen(k) && k !== Surf.Forest && k !== Surf.Wetland && k !== Surf.Field && k !== Surf.Water) continue;
      const off = world.lineDistance(x, y);
      if (k === Surf.Water) {
        // Neither reeds nor lilies grow in the sea or in lava.
        if (world.molten || world.seaDistance(x, y) < 0) continue;
        const area = world.waterAreaDistance(x, y);
        if (area > -0.9 && area < 0 && noise2(x / 9, y / 9, seed + 4) > 0.12 && h < 0.75) add("reed", x, y, 0.8 + h * 0.6, 0);
        else if (area < -1.2 && area > -6 && noise2(x / 11, y / 11, seed + 5) > 0.34 && h < 0.42) add("lily", x, y, 0.7 + h, h < 0.1 ? 1 : 0);
        continue;
      }
      const thick = 1 - smoothstep((off - 24) / 50) * 0.82;
      if (world.pathDistance(x, y) < 0.35) continue;
      const wet = world.firmDistance(x, y);
      if (wet < 0) continue;
      if (wet > 0 && wet < 1.1 && !world.molten && world.seaDistance(x, y) > 9 && noise2(x / 9, y / 9, seed + 4) > 0.12) {
        if (h < 0.7) add("reed", x, y, 0.7 + h * 0.7, 0);
        continue;
      }
      // Nothing blooms in hot ash, only here and there a first tuft of grass has come back.
      if (world.molten && k !== Surf.Forest && world.ashAt(x, y, 2) < 0.6) {
        if (h < 0.05) add("tuft", x, y, 0.6 + hash2(i, j, 13) * 0.6, hash2(i, j, 14));
        else if (h > 0.991 && off > 15) stone(x, y, h * 900, 0.45 + hash2(i, j, 15) * 0.9, hash2(i, j, 16) < 0.5 ? 0 : 1);
        continue;
      }
      const bloom = noise2(x / 13, y / 13, seed + 6);
      if (k === Surf.Forest) {
        if (h < 0.16 * thick) add("fern", x, y, 0.8 + hash2(i, j, 8) * 0.7, 0);
        else if (h > 0.985) add("shroom", x, y, 0.8 + hash2(i, j, 8) * 0.6, 0);
        continue;
      }
      if (bloom > 0.3 && off > 10 && h < 0.62 * thick) {
        // One bed, one colour, with a few strangers among them.
        const tone = Math.floor(hash2(Math.floor(x / 15), Math.floor(y / 15), seed + 7) * 5);
        add("flower", x, y, 0.75 + hash2(i, j, 9) * 0.6, hash2(i, j, 10) < 0.8 ? tone : (tone + 1) % 5);
        if (bloom > 0.62 && !world.frozen) blooms.push([x, y]);
        continue;
      }
      // The grass of the rough and the tall one are a carpet that follows the camera, see scene/blades.ts.
      const carpet = isOpen(k) && !world.frozen;
      const tall = noise2(x / 21, y / 21, seed + 8);
      if (!carpet && tall > 0.36 && off > 17 && h < 0.85 * thick) add("tall", x, y, 0.8 + hash2(i, j, 11) * 0.6, hash2(i, j, 12));
      else if (h > 0.955 && h < 0.99 && off > 7) add("flower", x, y, 0.7 + hash2(i, j, 9) * 0.4, hash2(i, j, 10) < 0.7 ? 0 : 1);
      else if (h < 0.5 * thick) carpet || add("tuft", x, y, 0.75 + hash2(i, j, 13) * 0.85, hash2(i, j, 14));
      else if (h > 0.991 && off > 15) stone(x, y, h * 900, 0.45 + hash2(i, j, 15) * 0.9, hash2(i, j, 16) < 0.5 ? 0 : 1);
      else if (h > 0.93 && wet < 3 && wet > 0) stone(x, y, h * 700, 0.35 + hash2(i, j, 17) * 0.8, 1);
    }
  // Everything solid stands by now, the plants grow in between.
  const plants = garden();
  for (const p of wanted) {
    const s = layout.sow((size) => plantAt({ ...p, s: size }), p.s);
    if (s) plants.push({ ...p, s });
  }
  const beds: Decor["beds"] = [];
  blooms.sort((a, b) => world.lineDistance(...a) - world.lineDistance(...b));
  for (const [x, y] of blooms) {
    if (beds.length >= 14) break;
    if (beds.some((b) => long(b[0] - x, b[1] - y) <= 16)) continue;
    // Butterflies fly as high as a bush, whatever is taller than the flowers ends their round.
    const r = layout.tall(x, y, 4.4) - 0.4;
    if (r > 1.4) beds.push([x, y, r]);
  }
  return { plants, rocks, beds };
}

/** Long grass in groups where there is no rough: in woods, marshes and fields, and what looks out of the snow. With every metre from the fairway it gets more and taller. */
function tufts(world: HoleWorld, seed: number, layout: Layout): Float32Array {
  const out: number[] = [];
  const STEP = 1.15;
  const [x0, y0, x1, y1] = world.box;
  for (let i = Math.floor(x0 / STEP); i < x1 / STEP; i++)
    for (let j = Math.floor(y0 / STEP); j < y1 / STEP; j++) {
      const h = hash2(i, j, seed + 61);
      if (h > 0.62) continue;
      const x = (i + hash2(i, j, seed + 62)) * STEP;
      const y = (j + hash2(i, j, seed + 63)) * STEP;
      const off = world.lineDistance(x, y);
      if (off > 72 || !world.inside(x, y)) continue;
      const k = world.plannedAt(x, y);
      if (!(k === Surf.Rough && world.frozen) && k !== Surf.Field && k !== Surf.Wetland && k !== Surf.Forest) continue;
      const mown = Math.min(world.distanceTo("fairway", x, y) - 3, world.distanceTo("green", x, y) - 3, world.distanceTo("tee", x, y) - 1.5, world.distanceTo("bunker", x, y) - 0.7);
      const wild = smoothstep(mown / 8);
      const group = noise2(x / 5.5, y / 5.5, seed + 64) * 0.6 + noise2(x / 17, y / 17, seed + 65) * 0.5;
      const chance = wild * smoothstep((group + 0.46) / 0.7) * (k === Surf.Forest ? 0.35 : 1) * (1 - 0.6 * smoothstep((off - 45) / 27));
      if (h > (world.frozen ? 0.16 : 0.62) * chance || world.firmDistance(x, y) < 0.9) continue;
      const s = layout.sow((size) => clumpAt(x, y, size), (0.6 + 0.45 * hash2(i, j, seed + 66)) * (0.75 + 0.35 * wild));
      if (s) out.push(x, y, s, hash2(i, j, seed + 67) * 6.283, hash2(i, j, seed + 68));
    }
  return Float32Array.from(out);
}

/** Round pieces of open water where ducks can swim without touching anything. Neither lilies nor reeds grow there. */
function ponds(world: HoleWorld, seed: number, layout: Layout): Pond[] {
  const list: Pond[] = [];
  if (world.frozen || world.molten) return list;
  const STEP = 7;
  const [x0, y0, x1, y1] = world.box;
  const found: { x: number; y: number; r: number; d: number }[] = [];
  for (let x = x0; x < x1; x += STEP)
    for (let y = y0; y < y1; y += STEP) {
      const deep = -world.waterAreaDistance(x, y);
      if (deep < 4 || world.seaDistance(x, y) < 0 || world.lineDistance(x, y) > 90) continue;
      found.push({ x, y, r: Math.min(8.5, deep) - 1.8, d: world.lineDistance(x, y) });
    }
  found.sort((a, b) => a.d - b.d);
  for (const f of found) {
    if (list.length >= 4) break;
    const open = disc(f.x, f.y, f.r + 0.5, 0.7, -0.04);
    if (list.some((p) => long(p.x - f.x, p.y - f.y) < 26) || !layout.taken.fits(open)) continue;
    layout.taken.add(open);
    const h = hash2(Math.round(f.x), Math.round(f.y), seed);
    list.push({ x: f.x, y: f.y, r: f.r, count: 2 + Math.floor(h * 4), seed: Math.floor(h * 1000) });
  }
  return list;
}

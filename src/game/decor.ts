/** Where the small things stand: furniture, stones, flowers, reeds and animals. Only places, no models. */
import { hash2, inArea, noise2, resample, smoothstep, stringSeed, type Vec2 } from "./geom.ts";
import { Surf } from "./surface.ts";
import type { HoleWorld } from "./world.ts";

export type Spot = { x: number; y: number; turn: number; s: number };
export type Plant = Spot & { kind: "tuft" | "tall" | "flower" | "reed" | "lily" | "fern" | "shroom"; tone: number };
/** Jetty from the bank out over the water: its foot on land, the way it points and the top of its deck. */
export type Pier = { x: number; y: number; z: number; yaw: number; len: number; w: number };
export type Pond = { x: number; y: number; r: number; count: number; seed: number };

export type Decor = {
  teeMarkers: Spot[];
  sign: Spot | null;
  washer: Spot | null;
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
  ponds: Pond[];
  /** Flower beds that butterflies like. */
  beds: Vec2[];
};

const spot = (p: Vec2, turn = 0, s = 1): Spot => ({ x: p[0], y: p[1], turn, s });

export function planDecor(world: HoleWorld): Decor {
  const { line, pin } = world.hole;
  const seed = stringSeed(world.course.id) % 9973;
  const [tee, next] = line;
  const len = Math.hypot(next[0] - tee[0], next[1] - tee[1]);
  const u: Vec2 = [(next[0] - tee[0]) / len, (next[1] - tee[1]) / len];
  const yaw = Math.atan2(u[1], u[0]);
  const by = (f: number, s: number): Vec2 => [tee[0] + u[0] * f - u[1] * s, tee[1] + u[1] * f + u[0] * s];
  const far = (p: Vec2, q: Vec2, d: number) => Math.hypot(p[0] - q[0], p[1] - q[1]) > d;
  const free = (p: Vec2, room = 1.6) => {
    const k = world.surfaceAt(p[0], p[1]);
    return (
      k !== Surf.Water && k !== Surf.Bunker && k !== Surf.Green && k !== Surf.Path && k !== Surf.Tee &&
      world.pathDistance(p[0], p[1]) > room * 0.5 && world.waterDistance(p[0], p[1]) > 1 &&
      far(p, world.parking.tee, 3) && far(p, world.parking.green, 3) &&
      !world.treesNear(p[0], p[1]).some((t) => Math.hypot(t.x - p[0], t.y - p[1]) < room + 0.8)
    );
  };

  // --- around the tee -------------------------------------------------------
  // The golfer stands on the left, so the furniture prefers the right.
  const taken: Vec2[] = [];
  const pick = (list: Vec2[], room?: number): Vec2 | null => {
    const p = list.find((q) => free(q, room) && taken.every((o) => far(o, q, 1.9)));
    if (p) taken.push(p);
    return p ?? null;
  };
  const near = (f: number, s: number) => [1, 1.3, 1.7, 2.2].flatMap((k) => [by(f, -s * k), by(f, s * k), by(f + 2, -s * k), by(f - 2, s * k)]);
  const signAt = pick(near(4.5, 5.4));
  const benchAt = pick(near(-0.5, 6.6), 1.9);
  const side = (p: Vec2) => Math.sign(-u[1] * (p[0] - tee[0]) + u[0] * (p[1] - tee[1])) || 1;
  const nextTo = (p: Vec2, d: number): Vec2[] => [[p[0] - u[0] * d, p[1] - u[1] * d], [p[0] + u[0] * d, p[1] + u[1] * d], ...near(-2.5, 6.2)];
  const binAt = pick(benchAt ? nextTo(benchAt, 2.3) : near(-3, 6.4), 1);
  const washerAt = pick(signAt ? nextTo(signAt, 2) : near(2.4, 5.2), 1);

  const benches: Spot[] = benchAt ? [spot(benchAt, yaw + (side(benchAt) > 0 ? 0 : Math.PI), 1)] : [];
  const bins: Spot[] = binAt ? [spot(binAt, yaw)] : [];

  // --- around the green -----------------------------------------------------
  const from = line[line.length - 2];
  const back = Math.atan2(pin[1] - from[1], pin[0] - from[0]);
  for (let r = 13, set = 0; r < 34 && set < 1; r += 3)
    for (const a of [2.2, -2.2, 1.7, -1.7, 2.7, -2.7]) {
      const p: Vec2 = [pin[0] - Math.cos(back + a) * r, pin[1] - Math.sin(back + a) * r];
      if (set || !free(p, 2) || world.distanceTo("green", p[0], p[1]) < 4 || world.distanceTo("bunker", p[0], p[1]) < 2) continue;
      const look = Math.atan2(pin[1] - p[1], pin[0] - p[0]);
      benches.push(spot(p, look + Math.PI / 2));
      const b: Vec2 = [p[0] - Math.sin(look) * 2.1, p[1] + Math.cos(look) * 2.1];
      if (free(b, 1)) bins.push(spot(b, look));
      set = 1;
    }

  // --- along the hole -------------------------------------------------------
  const posts: Decor["posts"] = [];
  for (const metres of [50, 100, 150]) {
    if (world.hole.length < metres + 60) continue;
    let done = false;
    for (let a = 0; a < 40 && !done; a++) {
      // Beside the fairway at the asked distance from the pin.
      const t = Math.atan2(from[1] - pin[1], from[0] - pin[0]) + (a % 2 ? 1 : -1) * (a / 40) * 0.8;
      const p: Vec2 = [pin[0] + Math.cos(t) * metres, pin[1] + Math.sin(t) * metres];
      if (world.surfaceAt(p[0], p[1]) !== Surf.Rough || !free(p) || world.lineDistance(p[0], p[1]) > 40) continue;
      posts.push({ ...spot(p, t), metres });
      done = true;
    }
  }

  const rakes: Spot[] = [];
  for (const s of world.shapes) {
    if (s.area.k !== "bunker" || world.lineDistance(s.cx, s.cy) > 45) continue;
    const r = s.area.r[0];
    const p: Vec2 = [r[0] + (r[0] - s.cx) * 0.16, r[1] + (r[1] - s.cy) * 0.16];
    if (!inArea(p[0], p[1], s.area.r) && free(p, 0.5)) rakes.push(spot(p, hash2(Math.round(p[0]), Math.round(p[1])) * 6));
  }

  // --- lanterns, barrels and boxes ------------------------------------------
  const lanterns: Spot[] = [];
  const light = (list: Vec2[], look: number) => {
    const p = list.find((q) => free(q, 0.7) && taken.every((o) => far(o, q, 1.7)) && lanterns.every((o) => far([o.x, o.y], q, 7)));
    if (!p) return;
    taken.push(p);
    lanterns.push(spot(p, look));
  };
  light(near(-3.4, 4.6), yaw);
  const stop = world.parking.green;
  const around = (c: Vec2, r: number): Vec2[] => Array.from({ length: 12 }, (_, i) => [c[0] + Math.cos(i * 0.524) * r, c[1] + Math.sin(i * 0.524) * r]);
  light(around(stop, 3.6), back);
  light(around(world.parking.tee, 3.6), yaw);
  for (const b of world.bridges.slice(0, 6))
    for (const k of [1, -1]) {
      const [f, w] = [(b.len / 2 + (b.flat ? 0.6 : 1.9)) * k, (b.w / 2 + 1.15) * k];
      light([[b.x + Math.cos(b.yaw) * f - Math.sin(b.yaw) * w, b.y + Math.sin(b.yaw) * f + Math.cos(b.yaw) * w]], b.yaw + (k > 0 ? Math.PI : 0));
    }
  // Along the path to the green, one every now and then.
  for (const { line: path } of world.paths) {
    if (lanterns.length >= 12) break;
    if (path.k !== "path") continue;
    const way = resample(path.p, 2, false);
    for (let i = 9; i < way.length - 3 && lanterns.length < 12; i += 17) {
      const [a, b] = [way[i - 1], way[i + 1]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const d = path.w / 2 + 0.75;
      if (world.inside(...way[i]) && world.lineDistance(...way[i]) < 48)
        light([[way[i][0] - ((b[1] - a[1]) / l) * d, way[i][1] + ((b[0] - a[0]) / l) * d]], Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 2);
    }
  }
  const crates: Decor["crates"] = [];
  const store = (list: Vec2[], kind: 0 | 1 | 2) => {
    const p = list.find((q) => free(q, 1.1) && taken.every((o) => far(o, q, 2)));
    if (!p) return;
    taken.push(p);
    crates.push({ ...spot(p, hash2(Math.round(p[0] * 3), Math.round(p[1] * 3), seed) * 6), kind });
  };
  store(near(-5, 7), 2);
  store(around(stop, 4.4), 0);
  const piers = jetties(world);
  const boats: Spot[] = [];
  for (const [i, p] of piers.entries()) {
    const at = (f: number, s: number): Vec2 => [p.x + Math.cos(p.yaw) * f - Math.sin(p.yaw) * s, p.y + Math.sin(p.yaw) * f + Math.cos(p.yaw) * s];
    store([at(-2.2, 1.9), at(-2.2, -1.9), at(-3, 2.6)], i % 2 ? 1 : 2);
    light([at(-1.2, -p.w / 2 - 0.9), at(-1.2, p.w / 2 + 0.9)], p.yaw);
    const side = p.w / 2 + 1.05;
    for (const k of [1, -1]) {
      const b = at(p.len - 2.4, side * k);
      if (world.waterAreaDistance(...b) > -1.5 || boats.length > i) continue;
      boats.push(spot(b, p.yaw + 0.12 * k));
    }
  }

  const floor = bottom(world, seed, piers);
  const plants = meadow(world, seed, [...taken, ...floor.slabs.flatMap((s): Vec2[] => [[s.x, s.y], [s.x + Math.cos(s.turn) * s.s, s.y + Math.sin(s.turn) * s.s]])], piers);
  plants.plants.push(...planted(world, signAt, benchAt, seed + world.hole.n * 31));
  return {
    teeMarkers: [spot(by(1.5, 2.5)), spot(by(1.5, -2.5))],
    sign: signAt && spot(signAt, yaw + Math.PI + (side(signAt) > 0 ? 0.5 : -0.5)),
    washer: washerAt && spot(washerAt, yaw - Math.PI / 2),
    benches, bins, posts, rakes,
    stakes: stakes(world),
    crates, lanterns, piers, boats, viaducts: viaducts(world),
    ...plants,
    ...floor,
    ponds: ponds(world, seed, piers),
  };
}

/** Wooden jetties where a pond is wide enough, close to the hole but out of the way of the ball. */
function jetties(world: HoleWorld): Pier[] {
  const found: (Pier & { cost: number })[] = [];
  for (const s of world.shapes) {
    if (s.area.k !== "water") continue;
    const ring = resample(s.area.r[0], 3, true);
    let area = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    const inwards = area > 0 ? 1 : -1;
    ring.forEach((p, i) => {
      const off = world.lineDistance(p[0], p[1]);
      if (off < 15 || off > 62 || !world.inside(p[0], p[1])) return;
      const [a, b] = [ring[(i + ring.length - 2) % ring.length], ring[(i + 2) % ring.length]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const n: Vec2 = [(-(b[1] - a[1]) / l) * inwards, ((b[0] - a[0]) / l) * inwards];
      const at = (d: number): Vec2 => [p[0] + n[0] * d, p[1] + n[1] * d];
      const out = Math.min(9, -world.waterAreaDistance(...at(6)) + 2.5);
      if (out < 6 || world.waterAreaDistance(...at(out + 3)) > -3) return;
      const ground = world.surfaceAt(...at(-2));
      if (ground !== Surf.Rough && ground !== Surf.Semi && ground !== Surf.Wetland) return;
      if (world.treesNear(p[0], p[1]).some((t) => Math.hypot(t.x - p[0], t.y - p[1]) < 4)) return;
      if ([0, 3, 6, 9].some((d) => world.deckAt(...at(d)) !== null || world.bridges.some((q) => Math.hypot(q.x - at(d)[0], q.y - at(d)[1]) < q.len / 2 + 6))) return;
      const foot = at(-1.3);
      found.push({ x: foot[0], y: foot[1], z: s.level + 0.52, yaw: Math.atan2(n[1], n[0]), len: out + 1.3, w: 2.1, cost: off });
    });
  }
  found.sort((a, b) => a.cost - b.cost);
  const kept: Pier[] = [];
  for (const { cost, ...p } of found) {
    void cost;
    if (kept.length < 3 && kept.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 55)) kept.push(p);
  }
  return kept;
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
        out.push({ x: start[0], y: start[1], z: Math.max(world.height(...start), world.height(...q)) + 0.12, yaw: Math.atan2(dy, dx), len: Math.hypot(dx, dy), w: l.w + 1 });
        start = null;
      }
      last = q;
    }
  }
  return out;
}

/** Slabs of stone along the banks, and stones, weed and shells on the bottom. */
function bottom(world: HoleWorld, seed: number, piers: Pier[]): Pick<Decor, "slabs" | "sunken"> {
  const slabs: Spot[] = [];
  const sunken: Decor["sunken"] = [];
  const clear = (x: number, y: number, d: number) =>
    world.bridges.every((b) => Math.hypot(b.x - x, b.y - y) > b.len / 2 + d) && piers.every((p) => Math.hypot(p.x - x, p.y - y) > d + 1);
  for (const s of world.shapes) {
    if (s.area.k !== "water") continue;
    for (const [i, p] of resample(s.area.r[0], 5.5, true).entries()) {
      const h = hash2(Math.round(p[0]), Math.round(p[1]), seed + 41);
      if (!world.inside(p[0], p[1]) || world.lineDistance(p[0], p[1]) > 76 || noise2(i / 3, s.cx / 9, seed + 42) < 0.02 || h > 0.72 || !clear(p[0], p[1], 2)) continue;
      if (slabs.some((q) => Math.hypot(q.x - p[0], q.y - p[1]) < 2.4) || world.distanceTo("green", p[0], p[1]) < 3) continue;
      slabs.push({ x: p[0], y: p[1], turn: h * 40, s: 0.6 + hash2(i, 3, seed) * 0.75 });
    }
  }
  const STEP = 2.7;
  const [x0, y0, x1, y1] = world.box;
  for (let i = Math.floor(x0 / STEP); i < x1 / STEP; i++)
    for (let j = Math.floor(y0 / STEP); j < y1 / STEP; j++) {
      const x = (i + hash2(i, j, seed + 43)) * STEP;
      const y = (j + hash2(i, j, seed + 44)) * STEP;
      if (!world.inside(x, y) || world.surfaceAt(x, y) !== Surf.Water) continue;
      const deep = -world.waterDistance(x, y);
      const off = world.lineDistance(x, y);
      if (deep < 0.35 || off > 80) continue;
      const h = hash2(i, j, seed + 45);
      const garden = noise2(x / 12, y / 12, seed + 46);
      const turn = h * 50;
      const s = 0.7 + hash2(i, j, seed + 47) * 0.8;
      if (deep < 1.2) {
        if (h < 0.4) sunken.push({ x, y, turn, s: s * 0.5, kind: 1 });
      } else if (garden > 0.12 && h < 0.6) sunken.push({ x, y, turn, s, kind: h < 0.42 ? 2 : 3 });
      else if (garden < -0.2 && deep > 2.4 && h < 0.3) sunken.push({ x, y, turn, s: s * 1.25, kind: 0 });
      else if (h > 0.86) sunken.push({ x, y, turn, s, kind: 1 });
    }
  return { slabs: slabs.slice(0, 90), sunken: sunken.slice(0, 520) };
}

/** Flowers at the foot of the sign and beside the bench, somebody takes care of the tee. */
function planted(world: HoleWorld, sign: Vec2 | null, bench: Vec2 | null, seed: number): Plant[] {
  const list: Plant[] = [];
  const bed = (c: Vec2, count: number, r0: number, r1: number) => {
    for (let i = 0; i < count; i++) {
      const t = (i / count) * 6.283 + hash2(i, 1, seed) * 0.3;
      const r = r0 + (r1 - r0) * hash2(i, 2, seed);
      const [x, y] = [c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r];
      const k = world.surfaceAt(x, y);
      if (k !== Surf.Rough && k !== Surf.Semi && k !== Surf.Forest) continue;
      list.push({ kind: "flower", x, y, turn: t * 3, s: 0.8 + hash2(i, 3, seed) * 0.35, tone: (i + seed) % 5 });
    }
  };
  if (sign) bed(sign, 22, 0.75, 1.35);
  if (bench) bed(bench, 9, 1.25, 1.6);
  return list;
}

function stakes(world: HoleWorld): Decor["stakes"] {
  const out: Spot[] = [];
  const wet: Spot[] = [];
  const apart = (list: Spot[], x: number, y: number, d: number) => !list.some((q) => Math.hypot(q.x - x, q.y - y) < d);
  for (const r of world.outline)
    for (const [x, y] of resample(r, 15, true)) {
      if (!world.inside(x, y) || world.lineDistance(x, y) > 78) continue;
      const k = world.surfaceAt(x, y);
      if (k !== Surf.Water && k !== Surf.Path && apart(out, x, y, 9)) out.push(spot([x, y]));
    }
  for (const s of world.shapes) {
    if (s.area.k !== "water") continue;
    for (const p of resample(s.area.r[0], 17, true)) {
      if (!world.inside(p[0], p[1]) || world.lineDistance(p[0], p[1]) > 70) continue;
      const [dx, dy] = [p[0] - s.cx, p[1] - s.cy];
      const l = Math.hypot(dx, dy) || 1;
      const [x, y] = [p[0] + (dx / l) * 1.8, p[1] + (dy / l) * 1.8];
      const k = world.surfaceAt(x, y);
      if (k === Surf.Water || k === Surf.Green || k === Surf.Path || k === Surf.Bunker) continue;
      if (apart(wet, x, y, 10)) wet.push(spot([x, y]));
    }
  }
  return { out: out.slice(0, 70), wet: wet.slice(0, 40) };
}

/** Grass, flowers and stones. The closer to the hole, the thicker. */
function meadow(world: HoleWorld, seed: number, furniture: Vec2[], piers: Pier[]): Pick<Decor, "plants" | "rocks" | "beds"> {
  const plants: Plant[] = [];
  const rocks: Decor["rocks"] = [];
  const beds: Vec2[] = [];
  const add = (kind: Plant["kind"], x: number, y: number, s: number, tone: number, turn = hash2(Math.round(x * 9), Math.round(y * 9), 5) * 6.28) =>
    void plants.push({ kind, x, y, s, tone, turn });
  const STEP = 1.7;
  const [x0, y0, x1, y1] = world.box;
  for (let i = Math.floor(x0 / STEP); i < x1 / STEP; i++)
    for (let j = Math.floor(y0 / STEP); j < y1 / STEP; j++) {
      const h = hash2(i, j, seed + 1);
      const x = (i + hash2(i, j, seed + 2)) * STEP;
      const y = (j + hash2(i, j, seed + 3)) * STEP;
      if (!world.inside(x, y)) continue;
      const k = world.surfaceAt(x, y);
      if (k !== Surf.Rough && k !== Surf.Forest && k !== Surf.Wetland && k !== Surf.Field && k !== Surf.Water) continue;
      const off = world.lineDistance(x, y);
      if (k === Surf.Water) {
        const area = world.waterAreaDistance(x, y);
        if (piers.some((q) => Math.hypot(q.x + Math.cos(q.yaw) * q.len * 0.45 - x, q.y + Math.sin(q.yaw) * q.len * 0.45 - y) < q.len * 0.62)) continue;
        if (area > -0.9 && area < 0 && noise2(x / 9, y / 9, seed + 4) > 0.12 && h < 0.75) add("reed", x, y, 0.8 + h * 0.6, 0);
        else if (area < -1.2 && area > -6 && noise2(x / 11, y / 11, seed + 5) > 0.34 && h < 0.42) add("lily", x, y, 0.7 + h, h < 0.1 ? 1 : 0);
        continue;
      }
      const thick = 1 - smoothstep((off - 24) / 50) * 0.82;
      if (world.pathDistance(x, y) < 0.35 || furniture.some((f) => Math.hypot(f[0] - x, f[1] - y) < 1)) continue;
      const wet = world.waterDistance(x, y);
      if (wet > 0 && wet < 1.1 && noise2(x / 9, y / 9, seed + 4) > 0.12) {
        if (h < 0.7) add("reed", x, y, 0.7 + h * 0.7, 0);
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
        if (bloom > 0.62 && beds.every((b) => Math.hypot(b[0] - x, b[1] - y) > 16)) beds.push([x, y]);
        continue;
      }
      const tall = noise2(x / 21, y / 21, seed + 8);
      if (tall > 0.36 && off > 17 && h < 0.85 * thick) add("tall", x, y, 0.8 + hash2(i, j, 11) * 0.6, hash2(i, j, 12));
      else if (h > 0.955 && h < 0.99 && off > 7) add("flower", x, y, 0.7 + hash2(i, j, 9) * 0.4, hash2(i, j, 10) < 0.7 ? 0 : 1);
      else if (h < 0.5 * thick) add("tuft", x, y, 0.75 + hash2(i, j, 13) * 0.85, hash2(i, j, 14));
      else if (h > 0.991 && off > 15) rocks.push({ x, y, turn: h * 900, s: 0.45 + hash2(i, j, 15) * 0.9, kind: hash2(i, j, 16) < 0.5 ? 0 : 1 });
      else if (h > 0.93 && wet < 3 && wet > 0) rocks.push({ x, y, turn: h * 700, s: 0.35 + hash2(i, j, 17) * 0.8, kind: 1 });
    }
  return { plants, rocks: rocks.slice(0, 180), beds: beds.sort((a, b) => world.lineDistance(...a) - world.lineDistance(...b)).slice(0, 14) };
}

/** Round pieces of open water where ducks can swim without touching the bank. */
function ponds(world: HoleWorld, seed: number, piers: Pier[]): Pond[] {
  const list: Pond[] = [];
  const STEP = 7;
  const [x0, y0, x1, y1] = world.box;
  const found: { x: number; y: number; r: number; d: number }[] = [];
  for (let x = x0; x < x1; x += STEP)
    for (let y = y0; y < y1; y += STEP) {
      const deep = -world.waterAreaDistance(x, y);
      if (deep < 4 || world.lineDistance(x, y) > 90) continue;
      found.push({ x, y, r: Math.min(8.5, deep) - 1.8, d: world.lineDistance(x, y) });
    }
  found.sort((a, b) => a.d - b.d);
  for (const f of found) {
    if (list.length >= 4) break;
    if (world.deckAt(f.x, f.y) !== null || list.some((p) => Math.hypot(p.x - f.x, p.y - f.y) < 26)) continue;
    if (piers.some((p) => Math.hypot(p.x + Math.cos(p.yaw) * p.len * 0.6 - f.x, p.y + Math.sin(p.yaw) * p.len * 0.6 - f.y) < f.r + 6)) continue;
    const h = hash2(Math.round(f.x), Math.round(f.y), seed);
    list.push({ x: f.x, y: f.y, r: f.r, count: 2 + Math.floor(h * 4), seed: Math.floor(h * 1000) });
  }
  return list;
}

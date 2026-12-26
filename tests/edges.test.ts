/** The player sees where the sand ends, and the ball has to feel it in the same place: the edges that are drawn against the ground that the physics knows. */
import { describe, expect, it } from "vitest";
import { clubById } from "../src/game/clubs.ts";
import { CREEP, FRAY, SHORE_SCALE, TURF_SCALE } from "../src/game/edges.ts";
import { footingAt } from "../src/game/footing.ts";
import { long, type Vec2 } from "../src/game/geom.ts";
import { pack, unpack } from "../src/game/packing.ts";
import { BallSim } from "../src/game/physics.ts";
import { reachOf } from "../src/game/reach.ts";
import { APRON, FIRST_CUT, isOpen, Surf, SURFACE_KEYS } from "../src/game/surface.ts";
import { planTerrain, type TerrainData } from "../src/game/terrain.ts";
import { HoleWorld } from "../src/game/world.ts";
import { noises } from "../src/scene/grain.ts";
import { sinkOf } from "../src/scene/lie.ts";
import { loadCourse, worldOf } from "./helpers.ts";

/** Metres by which the ground of the ball may lie off the drawn edge. */
const OFF = 0.03;

type Seen = "green" | "bunker" | "tee" | "fringe" | "fairway" | "semi" | "water" | "path" | "open";
/** What the shaders paint at a place. It is worked out here once more, from nothing but the data that goes to the graphics chip, see Ground.tsx. */
function picture({ shore, turf, ribbons }: TerrainData): (x: number, y: number) => Seen {
  const { data, w, x: x0, y: y0 } = shore;
  const share = (t: number) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (3 * (1 - t) ** 3 - 6 * (1 - t) ** 2 + 4) / 6, t ** 3 / 6];
  const lawns = (x: number, y: number): number[] => {
    const [i, j] = [Math.floor(x - x0), Math.floor(y - y0)];
    const [a, b] = [share(x - x0 - i), share(y - y0 - j)];
    return [0, 1, 2, 3].map((k) => {
      let sum = 0;
      for (let q = 0; q < 4; q++) for (let p = 0; p < 4; p++) sum += a[p] * b[q] * turf[((j + q - 1) * w + i + p - 1) * 4 + k];
      return (sum - 128) / TURF_SCALE;
    });
  };
  const bank = (x: number, y: number): number => {
    const [i, j] = [Math.floor(x - x0), Math.floor(y - y0)];
    const [s, t] = [x - x0 - i, y - y0 - j];
    const at = (p: number, q: number) => data[(j + q) * w + i + p];
    return ((at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t) / SHORE_SCALE - 2;
  };
  const grain = noises();
  const cloud = (x: number, y: number): number => {
    const [u, v] = [(x / 6.1) * 256 - 0.5, (y / 6.1) * 256 - 0.5];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const at = (p: number, q: number) => grain[(((j + q) & 255) * 256 + ((i + p) & 255)) * 4] / 255;
    return (at(0, 0) * (1 - u + i) + at(1, 0) * (u - i)) * (1 - v + j) + (at(0, 1) * (1 - u + i) + at(1, 1) * (u - i)) * (v - j) - 0.5;
  };
  // The faces of paths and roads in squares of four metres.
  const cells = new Map<string, number[]>();
  const { position: p, index, edge } = ribbons;
  for (let t = 0; t < index.length; t += 3) {
    // Railways are strips too, and they have no ground of their own.
    if (edge[2 * index[t]] > 8) continue;
    const [xs, ys] = [[0, 1, 2].map((k) => p[index[t + k] * 3]), [0, 1, 2].map((k) => -p[index[t + k] * 3 + 2])];
    for (let i = Math.floor(Math.min(...xs) / 4); i <= Math.max(...xs) / 4; i++)
      for (let j = Math.floor(Math.min(...ys) / 4); j <= Math.max(...ys) / 4; j++) {
        const key = `${i} ${j}`;
        if (cells.has(key)) cells.get(key)!.push(t);
        else cells.set(key, [t]);
      }
  }
  const paved = (x: number, y: number): boolean =>
    (cells.get(`${Math.floor(x / 4)} ${Math.floor(y / 4)}`) ?? []).some((t) => {
      const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
      const [ax, ay, bx, by, cx, cy] = [p[a * 3], -p[a * 3 + 2], p[b * 3], -p[b * 3 + 2], p[c * 3], -p[c * 3 + 2]];
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
      const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
      if (!(u >= 0 && v >= 0 && u + v <= 1)) return false;
      return u * edge[2 * a] + v * edge[2 * b] + (1 - u - v) * edge[2 * c] - FRAY + cloud(x, y) * CREEP * edge[2 * a + 1] > 0;
    });
  return (x, y) => {
    if (paved(x, y)) return "path";
    if (bank(x, y) > 0) return "water";
    const [fairway, green, sand, tee] = lawns(x, y);
    if (green < 0) return "green";
    if (sand < 0) return "bunker";
    if (tee < 0) return "tee";
    if (green < APRON) return "fringe";
    if (fairway < 0) return "fairway";
    return fairway < FIRST_CUT || green < APRON + FIRST_CUT ? "semi" : "open";
  };
}
/** The same words for what the ball lies on. */
function felt(world: HoleWorld, x: number, y: number): Seen {
  const k = world.surfaceAt(x, y);
  if (k === Surf.Ice) return "water";
  return isOpen(k) || k === Surf.Forest || k === Surf.Wetland || k === Surf.Field ? "open" : (SURFACE_KEYS[k] as Seen);
}

type Edge = { at: Vec2; /** The way across it, from `from` to `to`. */ way: Vec2; from: Seen; to: Seen };
/** Places on the edges in the picture, found on lines `gap` metres apart. Corners where three kinds of ground meet are left out, and so are bridges. */
function edgesOf(world: HoleWorld, seen: (x: number, y: number) => Seen, gap: number): Edge[] {
  const [x0, y0, x1, y1] = world.box;
  const out: Edge[] = [];
  const STEP = 0.3;
  const along = (a: Vec2, way: Vec2, far: number) => {
    let last = seen(...a);
    for (let s = STEP; s < far; s += STEP) {
      const now = seen(a[0] + way[0] * s, a[1] + way[1] * s);
      if (now === last) continue;
      let [low, high] = [s - STEP, s];
      while (high - low > 0.0005) {
        const mid = (low + high) / 2;
        if (seen(a[0] + way[0] * mid, a[1] + way[1] * mid) === last) low = mid;
        else high = mid;
      }
      const [from, x, y] = [last, a[0] + way[0] * low, a[1] + way[1] * low];
      last = now;
      if (world.onDeck(x, y, -1)) continue;
      const to = seen(a[0] + way[0] * high, a[1] + way[1] * high);
      let [u, v] = [0, 0];
      for (let k = 0; k < 24; k++) {
        const [c, d] = [Math.cos((k / 24) * 2 * Math.PI), Math.sin((k / 24) * 2 * Math.PI)];
        const side = seen(x + c * OFF, y + d * OFF) === to ? 1 : -1;
        [u, v] = [u + c * side, v + d * side];
      }
      const l = long(u, v) || 1;
      const [nx, ny] = [(u / l) * OFF, (v / l) * OFF];
      if (seen(x + nx, y + ny) === to && seen(x - nx, y - ny) === from) out.push({ at: [x, y], way: [u / l, v / l], from, to });
    }
  };
  for (let y = y0 + 1.3; y < y1 - 1; y += gap) along([x0 + 1, y], [1, 0], x1 - x0 - 2);
  for (let x = x0 + 1.3; x < x1 - 1; x += gap) along([x, y0 + 1], [0, 1], y1 - y0 - 2);
  return out;
}

const HOLES = [["skalni-mesto", 2], ["krkonose-v-zime", 2], ["halda", 2], ["vinice", 2], ["hradni-prikop", 4], ["hodkovicky", 9], ["pariz", 15], ["newcastle", 12]] as const;
const known = new Map<string, Edge[]>();
const found = (id: string, n: number): Edge[] => {
  const key = `${id} ${n}`;
  if (!known.has(key)) known.set(key, edgesOf(worldOf(id, n), picture(planTerrain(worldOf(id, n))), 2.5));
  return known.get(key)!;
};

describe.each(HOLES)("the ground of %s %i", (id, n) => {
  it("changes right where the picture has its edges", () => {
    const world = worldOf(id, n);
    const edges = found(id, n);
    const wrong = edges.flatMap(({ at: [x, y], way: [u, v], from, to }) => {
      const [before, behind] = [felt(world, x - u * OFF, y - v * OFF), felt(world, x + u * OFF, y + v * OFF)];
      return before === from && behind === to ? [] : [`${x.toFixed(2)}, ${y.toFixed(2)}: drawn ${from} | ${to}, felt ${before} | ${behind}`];
    });
    expect(edges.length).toBeGreaterThan(200);
    expect(wrong).toEqual([]);
  }, 30_000);
});

describe("the edges of all these holes", () => {
  it("are of every kind", () => {
    const all = HOLES.flatMap(([id, n]) => found(id, n));
    for (const k of ["bunker", "water", "green", "fringe", "fairway", "semi", "tee", "path", "open"] as const) expect(all.filter((e) => e.from === k || e.to === k).length, k).toBeGreaterThan(40);
  }, 30_000);
});

describe("a ball next to a bunker", () => {
  // A hand's breadth from the edge on both sides, among them the corners in which the map still has sand and the picture has grass.
  const HAND = 0.08;
  it("lies in the grass outside and in the sand inside", () => {
    let corners = 0;
    let places = 0;
    for (const [id, n] of HOLES) {
      const world = worldOf(id, n);
      for (const { at: [x, y], way: [u, v], from, to } of found(id, n)) {
        if (!(from === "open" && to === "bunker") && !(from === "bunker" && to === "open")) continue;
        const s = to === "bunker" ? 1 : -1;
        const sand: Vec2 = [x + u * HAND * s, y + v * HAND * s];
        const grass: Vec2 = [x - u * HAND * s, y - v * HAND * s];
        if (world.pathDistance(x, y) < 1) continue;
        places++;
        if (world.plannedAt(...grass) === Surf.Bunker) corners++;
        const [a, b] = [world.surfaceAt(...grass), world.surfaceAt(...sand)];
        // The line on the screen, the depth in the ground, the sound and the length of the next stroke all come from these.
        expect([SURFACE_KEYS[a], SURFACE_KEYS[b]], `${id} ${n} at ${x}, ${y}`).toEqual([expect.not.stringMatching("bunker"), "bunker"]);
        expect(sinkOf(b)).toBe(0.75);
        expect(sinkOf(a)).not.toBe(0.75);
        expect(footingAt(world, ...sand)).toBe("sand");
        expect(footingAt(world, ...grass)).not.toBe("sand");
        expect(reachOf(clubById("iron7"), a)).toBeGreaterThan(reachOf(clubById("iron7"), b) * 1.2);
      }
    }
    expect(places).toBeGreaterThan(200);
    expect(corners).toBeGreaterThan(10);
  }, 30_000);

  it("comes down in what is drawn there", () => {
    let compared = 0;
    for (const [id, n] of HOLES) {
      const world = worldOf(id, n);
      for (const { at: [x, y], way: [u, v], from, to } of found(id, n)) {
        if (!(from === "open" && to === "bunker") && !(from === "bunker" && to === "open")) continue;
        const s = to === "bunker" ? 1 : -1;
        /** Upward speed after a ball has dropped straight down. */
        const drop = (d: number): number => {
          const sim = new BallSim(world, [x + u * d * s, y + v * d * s], { vx: 0, vy: 0, vz: 6, spin: 0, curve: 0, rolling: false }, { obstacles: false });
          while (!sim.done && !sim.landed) sim.step();
          return sim.vz;
        };
        if (world.pathDistance(x, y) < 1) continue;
        const [grass, sand] = [drop(-HAND), drop(HAND)];
        expect(grass, `${id} ${n} at ${x}, ${y}`).toBeGreaterThan(sand + 0.3);
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(200);
  }, 30_000);
});

describe("the maps of the edges", () => {
  it("are the same for a ball that comes before the picture, and for a page that gets them from the worker", () => {
    const course = loadCourse("hradni-prikop");
    const early = new HoleWorld(course, course.holes[3]);
    const [x0, y0, x1, y1] = early.box;
    const spots = Array.from({ length: 6000 }, (_, i): Vec2 => [x0 + ((i * 0.7548776662) % 1) * (x1 - x0), y0 + ((i * 0.569840291) % 1) * (y1 - y0)]);
    const before = spots.map((p) => early.surfaceAt(...p));
    planTerrain(early);
    expect(spots.map((p) => early.surfaceAt(...p))).toEqual(before);
    const { world } = unpack(course, 3, structuredClone(pack(course, 3)));
    expect(spots.map((p) => world.surfaceAt(...p))).toEqual(before);
  }, 30_000);
});

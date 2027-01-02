import { afterAll, describe, expect, it } from "vitest";
import index from "../src/game/course/index.json" with { type: "json" };
import { planDecor, type Decor } from "../src/game/decor.ts";
import { dist, type Vec2 } from "../src/game/geom.ts";
import { gapTo } from "../src/game/solids.ts";
import { Surf } from "../src/game/surface.ts";
import { cartSolid, endTrip, onCart, planArrival, planDeparture, planTrip, playTrip, stance, type CartState, type GolferState, type Trip } from "../src/game/trip.ts";
import { CALM } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { aimPose, BESIDE, between, followPose, Glide, newPose, tripPose } from "../src/scene/pose.ts";
import { Sight } from "../src/scene/sight.ts";
import { loadCourse, playHole } from "./helpers.ts";
import { collisions, everything, trespassers } from "./overlap.ts";
import { sampleOf } from "./sample.ts";

const WET = new Set<number>([Surf.Water]);
const golferAt = (): GolferState => ({ x: 0, y: 0, face: 0, act: "idle", t: 0, club: "driver", speed: 0, mood: 0, back: 0 });
const cartAt = (): CartState => ({ x: 0, y: 0, yaw: 0, speed: 0, steer: 0, roll: 0 });

/** Radius of somebody on foot, without the swing of the arms. */
const BODY = 0.32;
/** How deep somebody stands in the nearest thing, not above zero when there is none. */
const inside = (world: HoleWorld, [x, y]: Vec2, top: number) => {
  let deep = 0;
  let what = "";
  for (const s of world.solids.around(x, y, BODY)) {
    const d = BODY - gapTo(s, x, y);
    if (s.from < top && d > deep) [deep, what] = [d, `something ${s.to.toFixed(1)} m high at ${s.x.toFixed(1)}, ${s.y.toFixed(1)}`];
  }
  return { deep, what };
};

/** The camera follows a trip the way Director.tsx lets it. It must not get into anything, and never below the ground. */
class Film {
  private readonly glide = new Glide();
  private readonly sight: Sight;
  private readonly world: HoleWorld;
  private readonly pose = newPose();
  private readonly aim = newPose();
  private readonly eye = { x: 0, y: 0, z: 0 };
  private readonly size = { width: 390, height: 844 };

  constructor(world: HoleWorld) {
    this.world = world;
    this.sight = new Sight(world);
    if (world.hole.n % 2) this.size = { width: 1280, height: 720 };
  }

  look(part: Trip["parts"][number], golfer: GolferState, cart: CartState, cut: boolean, dt: number): void {
    const { world, pose, size, eye } = this;
    const z = world.topAt(golfer.x, golfer.y);
    const aspect = size.width / size.height;
    if (part.shot === "ball" && golfer.act !== "ride") {
      // From the view of a walk to the one for aiming, the whole range of it.
      const yaw = golfer.face + Math.PI / 2;
      aimPose(this.aim, { x: golfer.x, y: golfer.y, z }, yaw, 120, size, 0, false);
      between(pose, followPose(pose, golfer.x, golfer.y, z, yaw, aspect), this.aim, Math.min(1, golfer.t / 12));
    } else tripPose(pose, golfer, cart, z, aspect, cart.yaw + BESIDE);
    const p = cut ? this.glide.cut(pose) : this.glide.to(pose, golfer.act === "ride" ? 4.6 : 3, 2, dt);
    this.sight.stand(eye, p, dt, cut);
    const at = `camera at ${eye.x.toFixed(1)}, ${eye.y.toFixed(1)}, ${eye.z.toFixed(1)} while the golfer does ${golfer.act}`;
    expect(eye.z - world.height(eye.x, eye.y), at).toBeGreaterThan(0.85);
    expect(this.sight.room(eye, 1), at).toBeGreaterThan(0.2);
  }
}

/** Plays a trip in small steps and checks that nobody jumps, swims, drives over a green or through anything that stands there. */
export function follow(world: HoleWorld, trip: Trip, golfer: GolferState, cart: CartState): void {
  playTrip(trip, 0, golfer, cart);
  // A ball may lie right next to a trunk, there the player has to lean on it.
  const ends = [inside(world, [golfer.x, golfer.y], 1.8).deep];
  const start: Vec2 = [golfer.x, golfer.y];
  const there = golferAt();
  endTrip(trip, there, cartAt());
  const final: Vec2 = [there.x, there.y];
  ends.push(inside(world, final, 1.8).deep);
  const close = Math.max(...ends);
  const sandy = [start, final].some((p) => world.distanceTo("bunker", ...p) < 0.5);
  const film = new Film(world);
  film.look(trip.parts[0], golfer, cart, true, 0);
  const last = { g: [golfer.x, golfer.y] as Vec2, c: [cart.x, cart.y] as Vec2, part: 0 };
  for (let t = 0.05; t <= trip.total + 0.05; t += 0.05) {
    const index = playTrip(trip, Math.min(t, trip.total), golfer, cart);
    const part = trip.parts[index];
    const g: Vec2 = [golfer.x, golfer.y];
    const c: Vec2 = [cart.x, cart.y];
    film.look(part, golfer, cart, index !== last.part && !!part.cut, 0.05);
    if (index === last.part || !part.cut) {
      expect(dist(g, last.g), `golfer at ${t.toFixed(2)} s, ${golfer.act}`).toBeLessThan(1.3);
      expect(dist(c, last.c), `cart at ${t.toFixed(2)} s`).toBeLessThan(1.3);
    }
    if (golfer.act === "walk" && world.inside(...g)) expect(WET.has(world.surfaceAt(...g)) && world.deckAt(...g) === null && world.waterDistance(...g) < -0.2, `golfer in the water at ${g}`).toBe(false);
    if (golfer.act === "walk") {
      const { deep, what } = inside(world, g, 1.8);
      expect(deep, `golfer at ${g} in ${what}`).toBeLessThan(0.02 + (dist(g, start) < 1 || dist(g, final) < 1 ? close : 0));
      expect(!sandy && world.distanceTo("bunker", ...g) < 0, `golfer in the sand at ${g}`).toBe(false);
      // Around the cart, not through it.
      expect(gapTo(cartSolid(cart), ...g), `golfer in the cart at ${g}`).toBeGreaterThan(0.2);
    }
    if (cart.speed > 0.01) {
      const hit = world.solids.clash(cartSolid(cart));
      expect(hit && `${hit.to.toFixed(1)} m high at ${hit.x.toFixed(1)}, ${hit.y.toFixed(1)}`, `cart at ${c} hits something`).toBeUndefined();
      const wheels = [[0.84, 0.6], [0.84, -0.6], [-0.78, 0.6], [-0.78, -0.6]].map(([f, l]) => onCart(cart, [f, l]));
      for (const p of wheels) if (world.inside(...p) && !world.onDeck(...p)) for (const k of ["bunker", "water", "green", "tee"] as const) expect(world.distanceTo(k, ...p) < 0, `wheel in a ${k} at ${p}`).toBe(false);
    }
    if (cart.speed > 0.5 && world.inside(...c)) {
      const k = world.surfaceAt(...c);
      expect(WET.has(k) && world.deckAt(...c) === null, `cart in the water at ${c}`).toBe(false);
      expect(k, `cart on the green at ${c}`).not.toBe(Surf.Green);
    }
    Object.assign(last, { g, c, part: index });
  }
}

/** Can a decent player get round without a disaster? */
function play(world: HoleWorld): void {
  const { course, hole } = world;
  expect(world.surfaceAt(...hole.line[0])).toBe(Surf.Tee);
  expect(world.surfaceAt(...hole.pin)).toBe(Surf.Green);
  expect(world.isOut(...hole.line[0])).toBe(false);
  expect(world.isOut(...hole.pin)).toBe(false);
  const rounds = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, k) => playHole(world, (from + k + 1) * 31 + hole.n));
  const mean = () => runs.reduce((s, r) => s + r.strokes, 0) / runs.length;
  // A hole on which six rounds end far below the limit needs no more of them.
  const runs = rounds(0, 6);
  if (mean() >= hole.par + 0.8) runs.push(...rounds(6, 12));
  // One round lost in a forest spoils a small sample, so a high average is checked on a larger one.
  if (mean() >= hole.par + 2) runs.push(...rounds(12, 72));
  if (mean() >= hole.par + 2.1) runs.push(...rounds(72, 300));
  const avg = mean();
  if (process.env.VERBOSE) console.log(`${course.id} ${hole.n} par ${hole.par}: ${avg.toFixed(1)}  ${runs[0].log.join(" | ")}`);
  expect(avg, runs[0].log.join("\n")).toBeLessThan(hole.par + 2.2);
}

/** Golfer and cart on all their trips. */
function walkAround(world: HoleWorld): void {
  const { course, hole } = world;
  const [tee, next] = [hole.line[0], hole.line[1]];
  const yaw = Math.atan2(next[1] - tee[1], next[0] - tee[0]);

  // Arrival, a drive of 150 m, a walk to the cup and off to the next tee.
  const golfer = golferAt();
  const cart = cartAt();
  follow(world, planArrival(world, null, tee, yaw, "driver"), golfer, cart);
  expect(dist([golfer.x, golfer.y], [stance(tee, yaw, "driver").x, stance(tee, yaw, "driver").y])).toBeLessThan(0.05);
  const reach = Math.min(150, dist(tee, next) * 0.8);
  const ball = world.relief([tee[0] + Math.cos(yaw) * reach, tee[1] + Math.sin(yaw) * reach]);
  if (world.surfaceAt(...ball) !== Surf.Water) {
    const trip = planTrip({ world, golfer, cart, ball, yaw, club: "iron7", mood: 1 });
    follow(world, trip, golfer, cart);
    // Skipping leads to the very same place.
    const [g, c] = [golferAt(), cartAt()];
    endTrip(trip, g, c);
    expect([g.x, g.y, c.x, c.y].map((v) => v.toFixed(2))).toEqual([golfer.x, golfer.y, cart.x, cart.y].map((v) => v.toFixed(2)));
    expect(trip.total).toBeLessThan(40);
  }
  // A ball may come to rest on a bridge or a jetty. It is played from the bank, nobody swings a club between railings.
  const decks: Vec2[] = [
    ...world.bridges.filter((b) => !b.flat && !b.road).map((b): Vec2 => [b.x, b.y]),
    ...world.piers.map((p): Vec2 => [p.x + Math.cos(p.yaw) * p.len * 0.6, p.y + Math.sin(p.yaw) * p.len * 0.6]),
  ];
  for (const p of decks.filter((q) => world.inside(...q) && !world.isOut(...q)).slice(0, 2)) {
    expect(world.surfaceAt(...p), `deck at ${p}`).toBe(Surf.Path);
    expect(world.topAt(...p)).toBeGreaterThan(world.height(...p));
    const dry = world.relief(p);
    expect(dist(dry, p)).toBeGreaterThan(1);
    expect(world.openWater(...dry)).toBeGreaterThan(1.3);
    expect(world.relief(dry)).toEqual(dry);
    follow(world, planTrip({ world, golfer, cart, ball: dry, yaw, club: "iron7", mood: 0 }), golfer, cart);
  }
  const putt: Vec2 = [hole.pin[0] - 2, hole.pin[1]];
  follow(world, planTrip({ world, golfer, cart, ball: putt, yaw: 0, club: "putter", mood: 0 }), golfer, cart);
  follow(world, planDeparture(world, golfer, cart, course.holes[hole.n % course.holes.length].line[0]), golfer, cart);
}

/** The things that stand around. */
function lookAround(world: HoleWorld, decor: Decor): void {
  // Most of them lie under the snow in winter, and there is little ground on islands in the air. Grass is not among them, that grows out of the ground by itself.
  expect(decor.plants.length).toBeGreaterThan(world.frozen || world.airy ? 150 : 600);
  for (const s of [decor.sign, ...decor.benches, ...decor.bins, ...decor.rakes])
    if (s) expect([Surf.Green, Surf.Water, Surf.Tee, Surf.Bunker] as number[]).not.toContain(world.surfaceAt(s.x, s.y));
}

/** Files that the courses are dealt out to. They run side by side, as many at once as the computer has processors for. */
const FILES = 6;

/** The holes of every course that `sampleOf` picks, or all of them. The files holes-1 to holes-6 take a sixth of the courses each. */
export function testHoles(file: number): void {
  describe.each(index.filter((_, i) => i % FILES === file - 1))("$name", ({ id }) => {
    const course = loadCourse(id);
    describe.each(sampleOf(course).map((h, i) => [h.n, h, i] as const))("hole %i", (_, hole, i) => {
      let ready: { world: HoleWorld; decor: Decor } | null = null;
      const place = () => {
        if (ready) return ready;
        const world = new HoleWorld(course, hole);
        const decor = planDecor(world);
        // Every player has to find the same things on a hole. One hole tells that for the whole course.
        if (!i) expect(planDecor(world).plants).toEqual(decor.plants);
        world.furnish(decor);
        return (ready = { world, decor });
      };
      // All worlds of a file would be too much to keep in memory.
      afterAll(() => void (ready = null));
      it("has nothing standing in anything else, nor on ground that is played or driven on", () => {
        const { world, decor } = place();
        const items = everything(world, decor);
        expect(collisions(items)).toEqual([]);
        expect(trespassers(world, items)).toEqual([]);
        lookAround(world, decor);
      }, 30_000);
      it("can be played", () => play(place().world), 30_000);
      it("can be walked and driven around without touching anything", () => {
        const { world } = place();
        world.wind = CALM;
        walkAround(world);
      }, 30_000);
    });
  });
}

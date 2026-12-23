import { describe, expect, it } from "vitest";
import index from "../src/game/course/index.json" with { type: "json" };
import { planDecor } from "../src/game/decor.ts";
import { dist, type Vec2 } from "../src/game/geom.ts";
import { Surf } from "../src/game/surface.ts";
import { endTrip, planArrival, planDeparture, planTrip, playTrip, stance, type CartState, type GolferState, type Trip } from "../src/game/trip.ts";
import { CALM } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { loadCourse, playHole } from "./helpers.ts";

const WET = new Set<number>([Surf.Water]);
const golferAt = (): GolferState => ({ x: 0, y: 0, face: 0, act: "idle", t: 0, club: "driver", speed: 0, mood: 0, back: 0 });
const cartAt = (): CartState => ({ x: 0, y: 0, yaw: 0, speed: 0, steer: 0, roll: 0 });

/** Plays a trip in small steps and checks that nobody jumps, swims or drives over a green. */
function follow(world: HoleWorld, trip: Trip, golfer: GolferState, cart: CartState): void {
  playTrip(trip, 0, golfer, cart);
  const last = { g: [golfer.x, golfer.y] as Vec2, c: [cart.x, cart.y] as Vec2, part: 0 };
  for (let t = 0.05; t <= trip.total + 0.05; t += 0.05) {
    const { part, index } = playTrip(trip, Math.min(t, trip.total), golfer, cart);
    const g: Vec2 = [golfer.x, golfer.y];
    const c: Vec2 = [cart.x, cart.y];
    if (index === last.part || !part.cut) {
      expect(dist(g, last.g), `golfer at ${t.toFixed(2)} s, ${golfer.act}`).toBeLessThan(1.3);
      expect(dist(c, last.c), `cart at ${t.toFixed(2)} s`).toBeLessThan(1.3);
    }
    if (golfer.act === "walk" && world.inside(...g)) expect(WET.has(world.surfaceAt(...g)) && world.deckAt(...g) === null && world.waterDistance(...g) < -0.2, `golfer in the water at ${g}`).toBe(false);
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
  const runs = rounds(0, 12);
  // One round lost in a forest spoils a small sample, so a high average is checked on a larger one.
  if (mean() >= hole.par + 2) runs.push(...rounds(12, 72));
  const avg = mean();
  if (process.env.VERBOSE) console.log(`${course.id} ${hole.n} par ${hole.par}: ${avg.toFixed(1)}  ${runs[0].log.join(" | ")}`);
  expect(avg, runs[0].log.join("\n")).toBeLessThan(hole.par + 2.2);
}

/** Golfer, cart and the things that stand around. */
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
  const ball: Vec2 = [tee[0] + Math.cos(yaw) * reach, tee[1] + Math.sin(yaw) * reach];
  if (world.surfaceAt(...ball) !== Surf.Water) {
    const trip = planTrip({ world, golfer, cart, ball, yaw, club: "iron7", mood: 1 });
    follow(world, trip, golfer, cart);
    // Skipping leads to the very same place.
    const [g, c] = [golferAt(), cartAt()];
    endTrip(trip, g, c);
    expect([g.x, g.y, c.x, c.y].map((v) => v.toFixed(2))).toEqual([golfer.x, golfer.y, cart.x, cart.y].map((v) => v.toFixed(2)));
    expect(trip.total).toBeLessThan(40);
  }
  // A ball may come to rest on a bridge or a jetty, and is played from there.
  const decks: Vec2[] = [
    ...world.bridges.filter((b) => !b.flat && !b.road).map((b): Vec2 => [b.x, b.y]),
    ...world.piers.map((p): Vec2 => [p.x + Math.cos(p.yaw) * p.len * 0.6, p.y + Math.sin(p.yaw) * p.len * 0.6]),
  ];
  for (const p of decks.filter((q) => world.inside(...q) && !world.isOut(...q)).slice(0, 2)) {
    expect(world.surfaceAt(...p), `deck at ${p}`).toBe(Surf.Path);
    expect(world.topAt(...p)).toBeGreaterThan(world.height(...p));
    follow(world, planTrip({ world, golfer, cart, ball: p, yaw, club: "iron7", mood: 0 }), golfer, cart);
  }
  const putt: Vec2 = [hole.pin[0] - 2, hole.pin[1]];
  follow(world, planTrip({ world, golfer, cart, ball: putt, yaw: 0, club: "putter", mood: 0 }), golfer, cart);
  follow(world, planDeparture(world, golfer, cart, course.holes[hole.n % course.holes.length].line[0]), golfer, cart);

  const decor = planDecor(world);
  expect(decor.plants.length).toBeGreaterThan(1500);
  for (const s of [decor.sign, decor.washer, ...decor.benches, ...decor.bins, ...decor.rakes])
    if (s) expect([Surf.Green, Surf.Water, Surf.Tee, Surf.Bunker] as number[]).not.toContain(world.surfaceAt(s.x, s.y));
  expect(planDecor(world).plants).toEqual(decor.plants);
}

/** Every hole of every course. The files holes-1 to holes-4 take a quarter each and run side by side. */
export function testHoles(part: number, parts = 4): void {
  describe.each(index.filter((_, i) => i % parts === part - 1))("$name", ({ id }) => {
    const course = loadCourse(id);
    it.each(course.holes.map((h) => [h.n, h] as const))("hole %i can be played and walked", (_, hole) => {
      const world = new HoleWorld(course, hole);
      play(world);
      world.wind = CALM;
      walkAround(world);
    });
  });
}

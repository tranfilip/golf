import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planDecor } from "../src/game/decor.ts";
import { dist, type Vec2 } from "../src/game/geom.ts";
import { RECORDINGS } from "../src/game/recordings.ts";
import { Surf } from "../src/game/surface.ts";
import { synth, type SoundName } from "../src/game/synth.ts";
import { endTrip, planArrival, planDeparture, planTrip, playTrip, stance, type CartState, type GolferState, type Trip } from "../src/game/trip.ts";
import { HoleWorld } from "../src/game/world.ts";
import { loadCourse } from "./helpers.ts";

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
    if (golfer.act === "walk" && world.inside(...g)) expect(WET.has(world.surfaceAt(...g)) && world.deckAt(...g) === null, `golfer in the water at ${g}`).toBe(false);
    if (cart.speed > 0.5 && world.inside(...c)) {
      const k = world.surfaceAt(...c);
      expect(WET.has(k) && world.deckAt(...c) === null, `cart in the water at ${c}`).toBe(false);
      expect(k, `cart on the green at ${c}`).not.toBe(Surf.Green);
    }
    Object.assign(last, { g, c, part: index });
  }
}

describe.each(["hodkovicky", "hostivar", "ypsilon"])("around the holes of %s", (id) => {
  const course = loadCourse(id);
  it.each(course.holes.map((h) => [h.n, h] as const))("hole %i", (_, hole) => {
    const world = new HoleWorld(course, hole);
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
    const putt: Vec2 = [hole.pin[0] - 2, hole.pin[1]];
    follow(world, planTrip({ world, golfer, cart, ball: putt, yaw: 0, club: "putter", mood: 0 }), golfer, cart);
    follow(world, planDeparture(world, golfer, cart, course.holes[hole.n % course.holes.length].line[0]), golfer, cart);

    const decor = planDecor(world);
    expect(decor.plants.length).toBeGreaterThan(1500);
    for (const s of [decor.sign, decor.washer, ...decor.benches, ...decor.bins, ...decor.rakes])
      if (s) expect([Surf.Green, Surf.Water, Surf.Tee, Surf.Bunker] as number[]).not.toContain(world.surfaceAt(s.x, s.y));
    expect(planDecor(world).plants).toEqual(decor.plants);
  });
});

describe("sounds", () => {
  const names: SoundName[] = ["swing", "driver", "iron", "wedge", "putter", "sand", "rim", "rattle", "bottom", "pole", "turf", "bunker", "path", "leaves", "splash", "step", "motor", "birds", "tick", "good", "poor", "triumph", "applause"];
  const energy = (d: Float32Array, from: number, to: number) => d.subarray(from, to).reduce((s, v) => s + v * v, 0);

  it.each(names)("%s can be computed", (name) => {
    const d = synth(name, 44100);
    let top = 0;
    for (const v of d) {
      if (!Number.isFinite(v)) throw new Error("not a number");
      top = Math.max(top, Math.abs(v));
    }
    expect(top).toBeGreaterThan(0.3);
    expect(top).toBeLessThanOrEqual(1);
    expect(synth(name, 44100)).toEqual(d);
  });

  it("has a knock at the very beginning of every stroke and no two clubs alike", () => {
    const clubs = (["driver", "iron", "wedge", "putter"] as const).map((n) => synth(n, 44100));
    for (const d of clubs) {
      let at = 0;
      d.forEach((v, i) => void (Math.abs(v) > Math.abs(d[at]) && (at = i)));
      expect(at / 44100).toBeLessThan(0.002);
    }
    const tail = clubs.map((d) => energy(d, 4410, d.length) / energy(d, 0, d.length));
    expect(new Set(tail.map((t) => t.toFixed(4))).size).toBe(4);
  });

  it("finds every recording on the disk and every file in the list", () => {
    const listed = [...new Set(Object.values(RECORDINGS).flat())];
    for (const f of listed) expect(existsSync(new URL(`../public/sounds/${f}`, import.meta.url)), f).toBe(true);
    expect(readdirSync(new URL("../public/sounds", import.meta.url)).sort()).toEqual([...listed].sort());
  });

  it("starts every recorded knock at once, so it meets the picture", () => {
    for (const f of Object.values(RECORDINGS).flat().filter((n) => n.endsWith(".wav"))) {
      const b = readFileSync(new URL(`../public/sounds/${f}`, import.meta.url));
      const data = new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + b.length));
      let peak = 0;
      data.forEach((v, i) => (peak = Math.abs(v) > Math.abs(data[peak]) ? i : peak));
      expect((peak / b.readUInt32LE(24)) * 1000, f).toBeLessThan(5);
      expect(Math.abs(data[peak]) / 32768, f).toBeGreaterThan(0.85);
      expect(Math.abs(data[data.length - 1]) / 32768, f).toBeLessThan(0.01);
    }
  });
});

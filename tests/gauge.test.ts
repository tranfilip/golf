/** The power gauge keeps its word: 100 % is the length shown next to the club, and the flag is where the ball stops at the hole. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { CLUBS, clubById, clubChoice, isPutter, type ClubId } from "../src/game/clubs.ts";
import type { CourseData } from "../src/game/course/types.ts";
import { dist, lineLength, pointOnLine, type Vec2 } from "../src/game/geom.ts";
import { BallSim } from "../src/game/physics.ts";
import { pinPower, reachOf } from "../src/game/reach.ts";
import { rollLuck, strike } from "../src/game/rules.ts";
import { powerAt, rhythmOf } from "../src/game/stroke.ts";
import { POWER_MAX } from "../src/game/strokeconfig.ts";
import { Surf, type SurfId } from "../src/game/surface.ts";
import { CALM, groundIn, type WeatherKind } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { loadCourse } from "./helpers.ts";
import { ALL } from "./sample.ts";

const NORTH = Math.PI / 2;
const BAG = CLUBS.filter((c) => !isPutter(c));

/** A real hole without its slopes and trees. Nothing but the ground is left of it. */
class Level extends HoleWorld {
  override height() { return 0; }
  override topAt() { return 0; }
  override slope(): Vec2 { return [0, 0]; }
  override topSlope(): Vec2 { return [0, 0]; }
  override treesNear() { return []; }
}

const field = [-60, -60, 60, -60, 60, 500, -60, 500];
/** Fairway all the way, a green of 30 by 30 metres around the hole. */
const plain = (pin: number): CourseData => ({
  format: 1, id: "plain", name: "", city: "", country: "CZ", region: "", layout: "osm", estimated: [], origin: [0, 0], attribution: "", source: "", relief: 0,
  outline: [field],
  areas: [{ k: "fairway", r: [field] }, { k: "green", r: [[-15, pin - 15, 15, pin - 15, 15, pin + 15, -15, pin + 15]] }],
  lines: [], trees: [], buildings: [],
  holes: [{ n: 1, par: 4, line: [[0, 0], [0, pin]], pin: [0, pin], length: pin }],
});
/** The game lays a path for the cart along every hole. Here it is out of the way. */
class Plain extends Level {
  override surfaceAt(x: number, y: number): SurfId {
    const k = super.surfaceAt(x, y);
    return k === Surf.Path ? Surf.Fairway : k;
  }
}
const at = (pin: number, kind: WeatherKind = "clear") => {
  const course = plain(pin);
  return Object.assign(new Plain(course, course.holes[0]), { wind: CALM, ground: groundIn(kind) });
};

const play = (world: HoleWorld, from: Vec2, lie: SurfId, club: ClubId, yaw: number, power: number, luck?: ReturnType<typeof rollLuck>): Vec2 => {
  const sim = new BallSim(world, from, strike(world, from, lie, club, yaw, power, 0, luck));
  while (!sim.done) sim.step();
  return [sim.x, sim.y];
};

describe("100 % on the gauge", () => {
  // The hole is so far away that the ball comes down on the fairway.
  const dry = at(450);
  it.each(BAG.map((c) => [c.id, c] as const))("of the %s is the length shown next to it, 50 %% half of it, 120 %% a fifth more", (id, club) => {
    const shown = reachOf(club, Surf.Fairway);
    for (const power of [1, 0.5, 0.75, 1.1, POWER_MAX]) {
      const [, y] = play(dry, [0, 0], Surf.Fairway, id, NORTH, power);
      expect(Math.abs(y / (shown * power) - 1), `at ${power}`).toBeLessThan(0.01);
    }
  });
  it("is the same every time", () => {
    for (let i = 0; i < 10; i++) expect(play(dry, [0, 0], Surf.Fairway, "iron7", NORTH, 1, rollLuck())).toEqual(play(dry, [0, 0], Surf.Fairway, "iron7", NORTH, 1));
  });
  it("counts with the lie and the rain", () => {
    for (const kind of ["clear", "rain", "snow"] as const) {
      // The length next to a club is that on even ground. What a puddle takes from it shows only on the way to a hole.
      const world = Object.assign(at(450, kind), { ground: { ...groundIn(kind), puddles: false } });
      for (const lie of [Surf.Fairway, Surf.Semi, Surf.Rough, Surf.Bunker, Surf.Path] as const)
        for (const club of clubChoice(lie).map(clubById).filter((c) => !isPutter(c))) {
          const shown = reachOf(club, lie, world.ground);
          expect(shown).toBeLessThanOrEqual(reachOf(club, Surf.Fairway));
          for (const power of [1, 0.5]) {
            // A path sends the ball off to the side, but as far as from anywhere else.
            const got = dist(play(world, [0, 0], lie, club.id, NORTH, power, { side: 1, kick: 1 }), [0, 0]);
            expect(Math.abs(got / (shown * power) - 1), `${club.id} from ${lie}, ${kind}, ${power}`).toBeLessThan(0.01);
          }
        }
    }
    expect(reachOf(clubById("driver"), Surf.Fairway, groundIn("rain"))).toBeLessThan(reachOf(clubById("driver"), Surf.Fairway) - 2);
  });
});

describe("the flag on the gauge", () => {
  it.each([25, 40, 60, 85, 110, 135, 160, 185, 210])("stops the ball within a metre of a hole %i m away, with every club that suits", (far) => {
    for (const kind of ["clear", "rain"] as const) {
      const world = at(far, kind);
      for (const lie of [Surf.Fairway, Surf.Rough, Surf.Bunker] as const)
        for (const club of clubChoice(lie).map(clubById).filter((c) => !isPutter(c))) {
          const reach = reachOf(club, lie, world.ground);
          if (far < reach * 0.4 || far > reach * 1.15) continue;
          const power = pinPower(world, [0, 0], lie, club);
          const what = `${club.id} from ${lie}, ${kind}`;
          expect(power, what).toBeLessThanOrEqual(POWER_MAX);
          expect(dist(play(world, [0, 0], lie, club.id, NORTH, power), [0, far]), what).toBeLessThan(1);
        }
    }
  });
  it("is left out where the club does not get there", () => {
    expect(pinPower(at(300), [0, 0], Surf.Fairway, clubById("driver"))).toBe(Infinity);
    expect(pinPower(at(110), [0, 0], Surf.Bunker, clubById("iron7"))).toBe(Infinity);
    expect(pinPower(at(110), [0, 0], Surf.Fairway, clubById("iron7"))).toBeLessThan(1);
  });
  it("does so on real holes, unless sand or a path right in front of the green lets no ball stop there", () => {
    const course = loadCourse("hodkovicky");
    let [good, all] = [0, 0];
    const holes = course.holes.filter((h) => ALL || h.n % 3 === 0);
    for (const hole of holes) {
      const world = Object.assign(new Level(course, hole), { wind: CALM });
      const { pin, line } = hole;
      for (const back of [50, 90, 130]) {
        const ball = pointOnLine(line, lineLength(line) - back);
        const lie = world.surfaceAt(...ball);
        if (lie === Surf.Water || lie === Surf.Green) continue;
        for (const club of clubChoice(lie).map(clubById)) {
          const share = dist(ball, pin) / reachOf(club, lie);
          if (isPutter(club) || share < 0.6 || share > 1) continue;
          const power = pinPower(world, ball, lie, club);
          if (power === Infinity) continue;
          all++;
          if (dist(play(world, ball, lie, club.id, Math.atan2(pin[1] - ball[1], pin[0] - ball[0]), power), pin) < 1) good++;
        }
      }
    }
    expect(all).toBeGreaterThan(holes.length * 3.3);
    expect(good / all).toBeGreaterThan(0.9);
  }, 30_000);
});

describe("the moment of a tap", () => {
  afterEach(() => void vi.restoreAllMocks());
  it("is the time of its event, not the time when the game gets to it", async () => {
    const { momentOf, holdClock } = await import("../src/game/live.ts");
    const clock = vi.spyOn(performance, "now").mockReturnValue(5000);
    expect(momentOf(4960)).toBeCloseTo(4.96, 9);
    // Some old browsers count from 1970, others know nothing at all.
    for (const odd of [Date.now(), 0, NaN]) expect(momentOf(odd)).toBeCloseTo(5, 9);
    const r = rhythmOf("driver", Surf.Tee, 0);
    // The needle of the driver covers 5 % of the gauge in the 40 ms the game was late.
    expect(powerAt(momentOf(5000) - 4.4, r) - powerAt(momentOf(4960) - 4.4, r)).toBeGreaterThan(0.05);
    holdClock(true);
    clock.mockReturnValue(9000);
    expect(momentOf(8990)).toBeCloseTo(5, 9);
    holdClock(false);
    expect(momentOf(8990)).toBeCloseTo(4.99, 9);
  });
});

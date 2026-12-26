import { describe, expect, it } from "vitest";
import { CLUBS, type ClubId } from "../src/game/clubs.ts";
import { dist, rng, type Vec2 } from "../src/game/geom.ts";
import { BallSim, foresee } from "../src/game/physics.ts";
import { GIMME, isGimme, newRound, roundWind, strike, tapIn } from "../src/game/rules.ts";
import { crossingOf, drift, overswing, PERFECT, powerAt, rhythmOf, swayAt, WIDE, zoneOf } from "../src/game/stroke.ts";
import { LOCK_HOLD, PERFECT_WIDTH, POWER_MAX } from "../src/game/strokeconfig.ts";
import { Surf, type SurfId } from "../src/game/surface.ts";
import { windFor } from "../src/game/weather.ts";
import cs from "../src/i18n/cs.json" with { type: "json" };
import en from "../src/i18n/en.json" with { type: "json" };
import { AVERAGE, EXPERT, NOVICE, loadCourse, playHole, playStroke, worldOf } from "./helpers.ts";

const LUCK = 0.3;
const NORTH = Math.PI / 2;

describe("rhythm", () => {
  it.each<[number, ClubId[]]>([
    [0.85, ["driver"]], [0.95, ["wood3", "wood5"]], [1.05, ["hybrid"]], [1.15, ["iron4", "iron5", "iron6"]],
    [1.3, ["iron7", "iron8", "iron9"]], [1.5, ["pw", "gw", "sw", "lw"]], [1.9, ["putter"]],
  ])("takes %f s one way from the fairway with %j", (seconds, clubs) => {
    for (const club of clubs) for (const lie of [Surf.Fairway, Surf.Tee]) expect(crossingOf(club, lie)).toBeCloseTo(seconds);
  });
  it("gets quicker in the rough, on a path and most of all in sand", () => {
    const share = (club: ClubId, lie: SurfId) => crossingOf(club, lie) / crossingOf(club, Surf.Fairway);
    expect(share("iron7", Surf.Rough)).toBeCloseTo(0.8);
    expect(share("iron7", Surf.Path)).toBeCloseTo(0.75);
    expect(share("iron7", Surf.Bunker)).toBeCloseTo(0.65);
    expect(share("sw", Surf.Bunker)).toBeCloseTo(0.85);
    expect(share("sw", Surf.Rough)).toBeCloseTo(0.8);
  });
  it("tells a driver in the rough from a wedge on the fairway at first sight", () =>
    expect(crossingOf("pw", Surf.Fairway)).toBeGreaterThan(crossingOf("driver", Surf.Rough) * 2));
  it("swings from the middle to both sides, one way in the given time", () => {
    const r = rhythmOf("driver", Surf.Tee, LUCK);
    expect(swayAt(0, r)).toBeCloseTo(0);
    expect(swayAt(r.cross / 2, r)).toBeCloseTo(r.side);
    expect(swayAt(r.cross * 1.5, r)).toBeCloseTo(-r.side);
    expect(rhythmOf("driver", Surf.Tee, 0.9).side).toBe(-r.side);
  });
  it("fills the gauge to the end of the overswing in the same time and empties it again", () => {
    const r = rhythmOf("driver", Surf.Tee, LUCK);
    expect(powerAt(0, r)).toBe(0);
    expect(powerAt(r.cross, r)).toBeCloseTo(POWER_MAX);
    expect(powerAt(r.cross * 1.5, r)).toBeCloseTo(POWER_MAX / 2);
  });
  it("adds trouble above 100 %", () => {
    expect([overswing(0.9), overswing(1)]).toEqual([0, 0]);
    expect(overswing(POWER_MAX)).toBeCloseTo(1);
  });
});

describe("a stopped line", () => {
  it("stays on the screen for a second at least", () => expect(LOCK_HOLD).toBeGreaterThanOrEqual(1));
  it("is perfect only in a strip of about 3 % of the bar, the ends are wide", () => {
    // The bar goes from −1 to 1.
    expect((2 * PERFECT) / 2).toBe(PERFECT_WIDTH);
    expect(PERFECT_WIDTH).toBeCloseTo(0.03);
    expect([0, PERFECT, -PERFECT].map(zoneOf)).toEqual(["perfect", "perfect", "perfect"]);
    expect([0.04, WIDE, 0.9, 1].map(zoneOf)).toEqual(["hook", "hook", "wildLeft", "wildLeft"]);
    expect([-0.04, -WIDE, -0.9, -1].map(zoneOf)).toEqual(["slice", "slice", "wildRight", "wildRight"]);
  });
  it("bends the shot evenly with the distance from the line, without a step anywhere", () => {
    expect([drift(PERFECT), drift(-PERFECT), drift(1), drift(-1)]).toEqual([0, 0, 1, -1]);
    const step = 0.01;
    const rise = step / (1 - PERFECT);
    for (let s = PERFECT; s < 1 - step; s += step) {
      expect(drift(s + step) - drift(s)).toBeCloseTo(rise);
      expect(drift(-s)).toBeCloseTo(-drift(s));
    }
  });
});

describe("a stroke off the line", () => {
  const course = loadCourse("hodkovicky");
  const world = worldOf(course.id, 1);
  const hit = (sway: number, side = 0) => strike(world, [0, 0], Surf.Rough, "iron5", NORTH, 1, sway, { side, kick: 0 });
  it("starts exactly where it was aimed when it is perfect, whatever the luck", () => {
    for (const s of [0, PERFECT, -PERFECT]) for (const luck of [-1, 0, 1]) expect(hit(s, luck)).toEqual(hit(0));
    expect(hit(PERFECT + 0.001, 1)).not.toEqual(hit(0));
  });
  it("is ruined in the wide band", () => {
    const land = (sway: number) => {
      const sim = new BallSim(world, world.hole.line[0], strike(world, world.hole.line[0], Surf.Tee, "driver", 0, 1, sway), { obstacles: false });
      while (!sim.done) sim.step();
      return Math.abs(sim.y - world.hole.line[0][1]);
    };
    // This tee stands in the rough, there the ball does not run far. More about the flight is in flight.test.ts.
    expect(land(WIDE)).toBeGreaterThan(25);
    expect(land(1)).toBeGreaterThan(land(WIDE) + 20);
  });
});

describe("a tap-in", () => {
  const course = loadCourse("hodkovicky");
  it("is given up to two metres from the hole", () => {
    const world = worldOf(course.id, 1);
    const [x, y] = world.hole.pin;
    expect(isGimme(world, [x + GIMME - 0.01, y])).toBe(true);
    expect(isGimme(world, [x, y - GIMME - 0.01])).toBe(false);
  });
  it.each(course.holes.map((h) => [h.n, h] as const))("drops from all sides of hole %i", (_, hole) => {
    const world = worldOf(course.id, hole.n);
    for (let i = 0; i < 24; i++) {
      const [a, d] = [i * 0.77, 0.25 + ((i * 7) % 24) * (1.74 / 23)];
      const ball: Vec2 = [hole.pin[0] + Math.cos(a) * d, hole.pin[1] + Math.sin(a) * d];
      const l = tapIn(world, ball);
      expect(l && foresee(world, ball, l).holed, `from ${d.toFixed(2)} m`).toBe(true);
    }
  });
});

describe("wind", () => {
  it("changes with every hole and stays the same when a round is opened again", () => {
    const round = newRound("hodkovicky", 1234);
    const winds = Array.from({ length: 18 }, (_, n) => roundWind({ ...round, scores: Array(n).fill(4) }));
    expect(new Set(winds.map((w) => w.speed.toFixed(3))).size).toBe(18);
    expect(new Set(winds.map((w) => w.to.toFixed(3))).size).toBe(18);
    expect(roundWind(JSON.parse(JSON.stringify(round)))).toEqual(winds[0]);
  });
  it("is anything from a calm to a strong wind", () => {
    const speeds = Array.from({ length: 400 }, (_, i) => windFor(i, 3).speed);
    expect(Math.min(...speeds)).toBeLessThan(1);
    expect(Math.max(...speeds)).toBeGreaterThan(6.5);
    expect(Math.max(...speeds)).toBeLessThanOrEqual(8);
  });
});

describe("texts", () => {
  it("exist in both languages and name every club", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(cs).sort());
    for (const c of CLUBS) expect(cs, c.id).toHaveProperty([`club.${c.id}`]);
  });
});

describe("difficulty", () => {
  it("tells players apart: the average one plays around par, the best ones below, beginners far above", () => {
    const course = loadCourse("hodkovicky");
    const total = { expert: 0, average: 0, novice: 0 };
    let birdies = 0;
    // One round has 3 birdies, give or take 1.3. It takes this many rounds until chance has no say in the average.
    const rounds = 18;
    for (const hole of course.holes) {
      const world = worldOf(course.id, hole.n);
      for (let i = 0; i < rounds; i++) {
        const average = playHole(world, i, AVERAGE).strokes;
        if (average < hole.par) birdies++;
        total.average += (average - hole.par) / rounds;
        total.expert += (playHole(world, i, EXPERT).strokes - hole.par) / rounds;
        total.novice += (playHole(world, i, NOVICE).strokes - hole.par) / rounds;
      }
    }
    // The real ground of this course by the river is almost level, which makes it an easy one.
    expect(total.average).toBeGreaterThan(-2.5);
    expect(total.average).toBeLessThan(8);
    expect(total.expert).toBeLessThan(total.average - 3);
    expect(total.novice).toBeGreaterThan(total.average + 2.5);
    // A birdie is a reward, not the rule.
    expect(birdies / rounds).toBeLessThan(course.holes.length / 2.5);
  }, 30_000);

  it("allows a hole in one, but only a rare one", () => {
    const course = loadCourse("hostivar");
    const random = rng(5);
    // The gauge keeps its word to the metre, so an even steadier hand would find the hole more often.
    const sharp = { timing: 0.012, reading: 0.1 };
    let shots = 0;
    let aces = 0;
    let close = 0;
    for (const hole of course.holes.filter((h) => h.par === 3)) {
      const world = worldOf(course.id, hole.n);
      const [tee] = hole.line;
      const lie = world.surfaceAt(...tee);
      for (let i = 0; i < 120; i++) {
        world.wind = windFor(i, hole.n);
        const s = playStroke(world, tee, lie, sharp, random);
        const sim = new BallSim(world, tee, strike(world, tee, lie, s.club, s.yaw, s.power, s.sway, s.luck));
        while (!sim.done) sim.step();
        shots++;
        if (sim.captured) aces++;
        if (dist([sim.x, sim.y], hole.pin) < 5) close++;
      }
    }
    expect(aces).toBeGreaterThan(0);
    expect(aces / shots).toBeLessThan(0.03);
    expect(close / shots).toBeGreaterThan(0.4);
  }, 30_000);
});

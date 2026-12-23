import { describe, expect, it } from "vitest";
import { CLUBS, type ClubId } from "../src/game/clubs.ts";
import { dist, rng, type Vec2 } from "../src/game/geom.ts";
import { BallSim, foresee } from "../src/game/physics.ts";
import { GIMME, isGimme, newRound, roundWind, strike, tapIn } from "../src/game/rules.ts";
import { LOCK_HOLD, lengthOf, overswing, POWER_MAX, powerAt, rhythmOf, swayAt, ZONE, zoneOf } from "../src/game/stroke.ts";
import { Surf, type SurfId } from "../src/game/surface.ts";
import { windFor } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import cs from "../src/i18n/cs.json" with { type: "json" };
import en from "../src/i18n/en.json" with { type: "json" };
import { AVERAGE, EXPERT, NOVICE, loadCourse, playHole, playStroke } from "./helpers.ts";

const LUCK = 0.3;

describe("rhythm", () => {
  const order = (ids: ClubId[], lie: SurfId = Surf.Fairway) => ids.map((id) => rhythmOf(id, lie, LUCK));
  const slower = (list: number[]) => expect(list).toEqual([...list].sort((a, b) => a - b));

  it("is quickest with woods and slowest with the putter", () => {
    const r = order(["driver", "hybrid", "iron6", "pw", "putter"]);
    slower(r.map((x) => x.sway));
    slower(r.map((x) => x.rise));
    expect(r[4].sway).toBeGreaterThan(r[0].sway * 1.5);
  });
  it("gets quicker in the rough and quicker still in sand", () => {
    const r = [Surf.Bunker, Surf.Rough, Surf.Fairway].map((lie) => rhythmOf("iron7", lie, LUCK));
    slower(r.map((x) => x.sway));
    slower(r.map((x) => x.rise));
    expect(rhythmOf("sw", Surf.Bunker, LUCK).sway).toBeGreaterThan(rhythmOf("pw", Surf.Bunker, LUCK).sway);
  });
  it("lets the line be read: a driver takes 1.5 to 2 s from one side to the other", () => {
    for (const luck of [0, 0.3, 0.5, 0.99]) {
      const { sway } = rhythmOf("driver", Surf.Fairway, luck);
      expect(sway / 2).toBeGreaterThanOrEqual(1.5);
      expect(sway / 2).toBeLessThanOrEqual(2);
    }
  });
  it("swings from the middle to both sides", () => {
    const r = rhythmOf("driver", Surf.Tee, LUCK);
    expect(swayAt(0, r)).toBeCloseTo(0);
    expect(swayAt(r.sway / 4, r)).toBeCloseTo(r.side);
    expect(swayAt((r.sway * 3) / 4, r)).toBeCloseTo(-r.side);
    expect(rhythmOf("driver", Surf.Tee, 0.9).side).toBe(-r.side);
  });
  it("fills the gauge to the end of the overswing and empties it again", () => {
    const r = rhythmOf("driver", Surf.Tee, LUCK);
    expect(powerAt(0, r)).toBe(0);
    expect(powerAt(r.rise, r)).toBeCloseTo(POWER_MAX);
    expect(powerAt(r.rise * 1.5, r)).toBeCloseTo(POWER_MAX / 2);
  });
  it("adds length and trouble above 100 %", () => {
    expect([lengthOf(0.6), lengthOf(1)]).toEqual([0.6, 1]);
    expect(lengthOf(POWER_MAX)).toBeGreaterThan(1.05);
    expect(lengthOf(POWER_MAX)).toBeLessThan(POWER_MAX);
    expect([overswing(0.9), overswing(1)]).toEqual([0, 0]);
    expect(overswing(POWER_MAX)).toBeCloseTo(1);
  });
});

describe("a stopped line", () => {
  it("stays on the screen for a second at least", () => expect(LOCK_HOLD).toBeGreaterThanOrEqual(1));
  it("falls into one of five zones, the same on both sides", () => {
    expect([0, ZONE.fair, -ZONE.fair].map(zoneOf)).toEqual(["straight", "straight", "straight"]);
    expect([0.3, ZONE.wild, 0.9, 1].map(zoneOf)).toEqual(["hook", "hook", "wildLeft", "wildLeft"]);
    expect([-0.3, -ZONE.wild, -0.9, -1].map(zoneOf)).toEqual(["slice", "slice", "wildRight", "wildRight"]);
  });
});

describe("a tap-in", () => {
  const course = loadCourse("hodkovicky");
  it("is given up to two metres from the hole", () => {
    const world = new HoleWorld(course, course.holes[0]);
    const [x, y] = world.hole.pin;
    expect(isGimme(world, [x + GIMME - 0.01, y])).toBe(true);
    expect(isGimme(world, [x, y - GIMME - 0.01])).toBe(false);
  });
  it.each(course.holes.map((h) => [h.n, h] as const))("drops from all sides of hole %i", (_, hole) => {
    const world = new HoleWorld(course, hole);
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
    const rounds = 6;
    for (const hole of course.holes) {
      const world = new HoleWorld(course, hole);
      for (let i = 0; i < rounds; i++) {
        const average = playHole(world, i, AVERAGE).strokes;
        if (average < hole.par) birdies++;
        total.average += (average - hole.par) / rounds;
        total.expert += (playHole(world, i, EXPERT).strokes - hole.par) / rounds;
        total.novice += (playHole(world, i, NOVICE).strokes - hole.par) / rounds;
      }
    }
    expect(total.average).toBeGreaterThan(-1);
    expect(total.average).toBeLessThan(8);
    expect(total.expert).toBeLessThan(total.average - 3);
    expect(total.novice).toBeGreaterThan(total.average + 5);
    // A birdie is a reward, not the rule.
    expect(birdies / rounds).toBeLessThan(course.holes.length / 3);
  });

  it("allows a hole in one, but only a rare one", () => {
    const course = loadCourse("hostivar");
    const random = rng(5);
    const sharp = { timing: 0.004, reading: 0.05 };
    let shots = 0;
    let aces = 0;
    let close = 0;
    for (const hole of course.holes.filter((h) => h.par === 3)) {
      const world = new HoleWorld(course, hole);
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
  });
});

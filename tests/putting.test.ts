import { describe, expect, it } from "vitest";
import type { CourseData } from "../src/game/course/types.ts";
import { PUTT_MAX } from "../src/game/clubs.ts";
import { dist, type Vec2 } from "../src/game/geom.ts";
import { BallSim, CUP_RADIUS } from "../src/game/physics.ts";
import { cupPutt, PUTT_PAST } from "../src/game/reach.ts";
import { cupPower, moveAim, NO_LUCK, onGreen, puttAim, strike } from "../src/game/rules.ts";
import { POWER_MAX } from "../src/game/strokeconfig.ts";
import { Surf } from "../src/game/surface.ts";
import { groundIn } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { loadCourse } from "./helpers.ts";

const NORTH = Math.PI / 2;
const LENGTHS = [2, 5, 10, 20];

/** A green of 60 by 60 metres with the hole in the middle. */
const course: CourseData = {
  format: 1, id: "green", name: "", city: "", country: "CZ", region: "", layout: "osm", estimated: [], origin: [0, 0], attribution: "", source: "", relief: 0,
  outline: [[-80, -80, 80, -80, 80, 280, -80, 280]],
  areas: [{ k: "tee", r: [[-4, 196, 4, 196, 4, 204, -4, 204]] }, { k: "green", r: [[-30, -30, 30, -30, 30, 30, -30, 30]] }],
  lines: [], trees: [], buildings: [],
  holes: [{ n: 1, par: 3, line: [[0, 200], [0, 0]], pin: [0, 0], length: 200 }],
};

/** The game gives every green a gentle fall of its own. Here it is a plane, level unless told otherwise. */
class Plane extends HoleWorld {
  fall: Vec2 = [0, 0];
  override height(x: number, y: number) {
    return this.fall ? this.fall[0] * x + this.fall[1] * y : 0;
  }
}
const plane = (fall: Vec2 = [0, 0]) => Object.assign(new Plane(course, course.holes[0]), { fall });
const flat = plane();

type Putt = { power?: number; yaw?: number; world?: HoleWorld };
function putt(from: Vec2, { power = 1, yaw = NORTH, world = flat }: Putt = {}): BallSim {
  const sim = new BallSim(world, from, strike(world, from, Surf.Green, "putter", yaw, power, 0, NO_LUCK));
  while (!sim.done) sim.step();
  return sim;
}
const speedOf = (from: Vec2, world: HoleWorld) => {
  const l = strike(world, from, Surf.Green, "putter", NORTH, 1);
  return Math.hypot(l.vx, l.vy);
};
/** From the south as far from the hole, but played to the east. There is nothing in the way of the ball. */
const aside = (d: number, power: number, world = flat) => putt([0, -d], { power, yaw: 0, world }).x;

describe("a putt on a level green", () => {
  it.each(LENGTHS)("hit with 100 %% from %i m drops into the hole without jumping over it", (d) => {
    const sim = putt([0, -d]);
    expect(sim.captured).toBe(true);
    expect(sim.events.at(-1)?.type).toBe("holed");
    // It falls in at the first try, it does not have to come back from the pole or from behind.
    expect(sim.events.map((e) => e.type)).not.toContain("lip");
  });
  it.each(LENGTHS)("comes from %i m to the hole at a speed that lets it drop", (d) => {
    const sim = new BallSim(flat, [0, -d], strike(flat, [0, -d], Surf.Green, "putter", 0, 1));
    while (sim.x < d - CUP_RADIUS) sim.step();
    expect(sim.speed).toBeGreaterThan(0.3);
    expect(sim.speed).toBeLessThan(1);
  });
  it.each(LENGTHS)("would stop a little behind a hole %i m away, less power takes it evenly less far", (d) => {
    for (const power of [0.25, 0.5, 0.8, 1, 1.1, POWER_MAX]) expect(Math.abs(aside(d, power) - power * (d + PUTT_PAST)), `at ${power}`).toBeLessThan(0.05);
  });
});

describe("slope", () => {
  it.each([[0, 0.03], [0, -0.03], [0, 0.015], [0, -0.015]] as Vec2[])("along the way is in the gauge: 100 %% drops on a fall of %f, %f", (...fall) => {
    for (const d of LENGTHS) expect(putt([0, -d], { world: plane(fall) }).captured, `from ${d} m`).toBe(true);
  });
  it("across the way is not, the ball turns and the player has to read it", () => {
    const across = plane([0.02, 0]);
    expect(speedOf([0, -10], across)).toBeCloseTo(speedOf([0, -10], flat), 6);
    const sim = putt([0, -10], { world: across });
    expect(sim.captured).toBe(false);
    expect(sim.x).toBeLessThan(-0.5);
  });
  it("that no putt can stop on still gets the ball to the hole", () => {
    expect(cupPower(plane([0, -0.12]), [0, -10])).toBe(1);
    expect(cupPower(plane([0, 0.12]), [0, -10])).toBe(1);
  });
});

describe("rain and longer grass", () => {
  it.each(["rain", "snow"] as const)("are in the gauge: 100 %% on a green in the %s still drops", (kind) => {
    const wet = plane();
    wet.ground = groundIn(kind);
    for (const d of LENGTHS) {
      expect(putt([0, -d], { world: wet }).captured).toBe(true);
      expect(speedOf([0, -d], wet)).toBeGreaterThan(speedOf([0, -d], flat));
    }
  });
  it("are in the gauge of a putt from off the green, up to where a putt gets at all", () => {
    // About 30 m from the hole the green ends, behind the apron and the first cut there is rough.
    const way = Array.from({ length: 60 }, (_, i) => ({ y: -25 - i * 0.25, k: flat.surfaceAt(0, -25 - i * 0.25) }));
    const starts = way.filter((p, i) => i && p.k !== way[i - 1].k);
    expect(starts.map((p) => p.k)).toEqual([Surf.Fringe, Surf.Semi, Surf.Rough]);
    for (const { y } of starts.slice(1)) {
      expect(cupPower(flat, [0, y])).toBe(1);
      expect(putt([0, y]).captured).toBe(true);
    }
    expect(cupPower(flat, [0, -60])).toBe(Infinity);
    const { metres } = cupPutt(flat, [0, -60]);
    expect(Math.abs(putt([0, -60]).y + 60 - metres)).toBeLessThan(0.01);
  });
});

describe("the point a putt is aimed at", () => {
  it("is the hole until the player moves it", () => {
    expect(puttAim([0, -7], [0, 0])).toBe(7);
    expect(puttAim([0, -200], [0, 0])).toBe(PUTT_MAX);
    const course = loadCourse("hodkovicky");
    for (const hole of course.holes) {
      const world = new HoleWorld(course, hole);
      const [x, y] = hole.pin;
      const from: Vec2 = [x - 3, y];
      expect(onGreen(world, from, 0, dist(from, hole.pin)), `hole ${hole.n}`).toBe(3);
    }
  });
  it("moves both ways and comes back to where it was", () => {
    const farther = moveAim(flat, [0, -10], NORTH, 10, 0.1);
    expect(farther).toBeGreaterThan(10.5);
    expect(moveAim(flat, [0, -10], NORTH, farther, -0.1)).toBeCloseTo(10, 6);
  });
  it("stays on the green and off the ball", () => {
    const far = moveAim(flat, [0, -10], NORTH, 10, 3);
    expect(far).toBeGreaterThan(35);
    expect([Surf.Green, Surf.Fringe]).toContain(flat.surfaceAt(0, far - 10));
    expect(moveAim(flat, [0, -10], NORTH, 10, -9)).toBeCloseTo(0.3, 6);
    // A ball that lies even closer to the hole is not sent past it.
    expect(moveAim(flat, [0, -0.2], NORTH, 0.2, 0)).toBeCloseTo(0.2, 6);
  });
});

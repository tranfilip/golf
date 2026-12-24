import { describe, expect, it } from "vitest";
import type { CourseData } from "../src/game/course/types.ts";
import { PUTT_MAX } from "../src/game/clubs.ts";
import { dist, type Vec2 } from "../src/game/geom.ts";
import { BallSim, CUP_RADIUS } from "../src/game/physics.ts";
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

type Putt = { power?: number; aim?: number; yaw?: number; world?: HoleWorld };
function putt(from: Vec2, { power = 1, aim, yaw = NORTH, world = flat }: Putt = {}): BallSim {
  const sim = new BallSim(world, from, strike(world, from, Surf.Green, "putter", yaw, power, 0, NO_LUCK, aim));
  while (!sim.done) sim.step();
  return sim;
}
/** From here a putt to the north has nothing in its way, the hole is far to the side. */
const beside = (d: number): Vec2 => [8, -d];

describe("a putt on a level green", () => {
  it.each(LENGTHS)("hit with 100 %% from %i m drops into the hole without jumping over it", (d) => {
    const sim = putt([0, -d]);
    expect(sim.captured).toBe(true);
    expect(sim.events.at(-1)?.type).toBe("holed");
    // It falls in at the first try, it does not have to come back from the pole or from behind.
    expect(sim.events.map((e) => e.type)).not.toContain("lip");
  });
  it.each(LENGTHS)("hit with 100 %% at a point %i m away stops there", (d) => {
    expect(Math.abs(putt(beside(d), { aim: d }).y)).toBeLessThan(0.05);
  });
  it.each(LENGTHS)("comes from %i m to the hole at a speed that lets it drop", (d) => {
    const from = beside(d);
    const sim = new BallSim(flat, from, strike(flat, from, Surf.Green, "putter", NORTH, 1, 0, NO_LUCK, d));
    while (sim.y < -CUP_RADIUS) sim.step();
    expect(sim.speed).toBeGreaterThan(0.3);
    expect(sim.speed).toBeLessThan(0.9);
  });
  it.each(LENGTHS)("rolls as far as the gauge says when aimed %i m away", (d) => {
    for (const power of [0.25, 0.5, 0.8, 1.1, POWER_MAX]) {
      const rolled = putt(beside(d), { aim: d, power }).y + d;
      expect(Math.abs(rolled - power * d), `at ${power}`).toBeLessThan(0.05);
    }
  });
  it.each(LENGTHS)("gets exactly to the hole from %i m at its mark on the gauge, wherever it is aimed", (d) => {
    for (const aim of [d * 0.9, d, d * 1.5]) {
      const from = beside(d);
      const power = cupPower([0, -d], [0, 0], aim);
      expect(Math.abs(putt(from, { aim, power }).y), `aimed at ${aim}`).toBeLessThan(0.05);
    }
    expect(putt([0, -d], { power: cupPower([0, -d], [0, 0], d) }).captured).toBe(true);
  });
});

describe("slope", () => {
  it("changes the way of the ball but not the gauge", () => {
    const from = beside(10);
    const level = putt(from, { aim: 10 });
    const uphill = plane([0, 0.02]);
    const downhill = plane([0, -0.02]);
    const across = plane([0.02, 0]);
    expect(putt(from, { aim: 10, world: uphill }).y).toBeLessThan(level.y - 1);
    expect(putt(from, { aim: 10, world: downhill }).y).toBeGreaterThan(level.y + 1);
    expect(putt(from, { aim: 10, world: across }).x).toBeLessThan(level.x - 0.5);
    const speed = (world: HoleWorld) => strike(world, from, Surf.Green, "putter", NORTH, 1, 0, NO_LUCK, 10).vy;
    for (const world of [uphill, downhill, across]) expect(speed(world)).toBe(speed(flat));
  });
});

describe("rain and longer grass", () => {
  it.each(["rain", "snow"] as const)("are in the gauge: 100 %% on a green in the %s still ends at the point", (kind) => {
    const wet = plane();
    wet.ground = groundIn(kind);
    for (const d of LENGTHS) for (const power of [0.5, 1, POWER_MAX]) expect(Math.abs(putt(beside(d), { aim: d, power, world: wet }).y + d - power * d)).toBeLessThan(0.05);
  });
  it("are in the gauge of a putt from off the green, up to where a putt gets at all", () => {
    // The green ends 30 m from the hole, before it there is rough.
    const from: Vec2 = [8, -33];
    expect(flat.surfaceAt(...from)).toBe(Surf.Rough);
    expect(onGreen(flat, from, NORTH, 20)).toBe(20);
    expect(Math.abs(putt(from, { aim: 20 }).y + 13)).toBeLessThan(0.2);
    const far: Vec2 = [8, -60];
    const most = onGreen(flat, far, NORTH, PUTT_MAX);
    expect(most).toBeLessThan(15);
    expect(Math.abs(putt(far, { aim: most }).y + 60 - most)).toBeLessThan(0.2);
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

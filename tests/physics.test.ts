import { describe, expect, it } from "vitest";
import type { CourseData } from "../src/game/course/types.ts";
import { CLUBS, clubById, suggestClub } from "../src/game/clubs.ts";
import { BallSim, foresee, launch, preview, CUP_DEPTH, CUP_RADIUS } from "../src/game/physics.ts";
import { formatToPar, scoreKey, settle } from "../src/game/rules.ts";
import { Surf } from "../src/game/surface.ts";
import { HoleWorld } from "../src/game/world.ts";

const square = (x: number, y: number, r: number) => [x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r];

/** Flat test range: tee at the origin, fairway to the north, green at 300 m, pond on the left. */
const range: CourseData = {
  format: 1, id: "range", name: "", city: "", layout: "osm", origin: [0, 0], attribution: "", source: "", relief: 0,
  outline: [[-60, -30, 60, -30, 60, 340, -60, 340]],
  areas: [
    { k: "tee", r: [square(0, 0, 4)] },
    { k: "fairway", r: [[-20, 20, 20, 20, 20, 280, -20, 280]] },
    { k: "green", r: [square(0, 300, 14)] },
    { k: "bunker", r: [square(40, 120, 10)] },
    { k: "water", r: [square(-42, 150, 16)] },
  ],
  lines: [], trees: [], buildings: [],
  holes: [{ n: 1, par: 4, line: [[0, 0], [0, 300]], pin: [0, 300], length: 300 }],
};
const world = new HoleWorld(range, range.holes[0]);
const NORTH = Math.PI / 2;
const run = (from: [number, number], l: ReturnType<typeof launch>) => {
  const sim = new BallSim(world, from, l);
  while (!sim.done) sim.step();
  return sim;
};

describe("clubs", () => {
  it("carry the distance they promise", () => {
    for (const c of CLUBS.slice(0, -1)) {
      const p = preview(world, [0, 0], launch(c, NORTH, 1));
      expect(Math.abs(p.carry - c.carry), c.id).toBeLessThan(4);
    }
  });
  it("scale with power", () => {
    const club = clubById("iron5");
    const p = preview(world, [0, 0], launch(club, NORTH, 0.5));
    expect(Math.abs(p.carry - club.carry / 2)).toBeLessThan(4);
  });
  it("run out more with less loft", () => {
    const roll = (id: "driver" | "iron7" | "sw") => {
      const s = run([0, 40], launch(clubById(id), NORTH, 1));
      return s.y - s.landed![1];
    };
    expect(roll("driver")).toBeGreaterThan(roll("iron7"));
    expect(roll("iron7")).toBeGreaterThan(roll("sw"));
    expect(roll("driver")).toBeGreaterThan(12);
    expect(roll("driver")).toBeLessThan(32);
  });
  it("are suggested by distance and lie", () => {
    expect(suggestClub(300, Surf.Tee)).toBe("driver");
    expect(suggestClub(300, Surf.Fairway)).toBe("iron3");
    expect(suggestClub(100, Surf.Fairway)).toBe("iron9");
    expect(suggestClub(30, Surf.Fairway)).toBe("sw");
    expect(suggestClub(8, Surf.Green)).toBe("putter");
  });
});

describe("ground", () => {
  it("stops the ball sooner in sand than in rough, and sooner in rough than on the green", () => {
    const roll = (from: [number, number]) => {
      const s = run(from, { vx: 0, vy: 3, vz: 0, spin: 0, rolling: true });
      return s.y - from[1];
    };
    const sand = roll([40, 115]);
    const rough = roll([40, 200]);
    const green = roll([3, 291]);
    expect(sand).toBeLessThan(rough);
    expect(rough).toBeLessThan(green);
  });
  it("keeps a putt close to the asked length on a level green", () => {
    const s = run([6, 292], launch(clubById("putter"), NORTH, 5));
    expect(Math.abs(s.y - 297)).toBeLessThan(1.6);
  });
});

describe("cup", () => {
  it("takes a slow ball and lets a fast one jump over", () => {
    const slow = run([0, 298], { vx: 0, vy: 1.9, vz: 0, spin: 0, rolling: true });
    expect(slow.events.at(-1)?.type).toBe("holed");
    const fast = run([0, 298], { vx: 0, vy: 5, vz: 0, spin: 0, rolling: true });
    expect(fast.events.at(-1)?.type).toBe("rest");
  });
  it("drops, knocks on the bottom and comes to rest inside", () => {
    const sim = run([0.04, 298], { vx: 0, vy: 1.9, vz: 0, spin: 0, rolling: true });
    const types = sim.events.map((e) => e.type);
    expect(types).toContain("drop");
    expect(types.indexOf("bottom")).toBeGreaterThan(types.indexOf("drop"));
    // It bounces, each time more softly.
    const knocks = sim.events.flatMap((e) => (e.type === "bottom" ? [e.speed] : []));
    expect(knocks.length).toBeGreaterThan(1);
    expect(knocks).toEqual([...knocks].sort((a, b) => b - a));
    expect(Math.hypot(sim.x, sim.y - 300)).toBeLessThan(CUP_RADIUS);
    expect(sim.z - world.height(sim.x, sim.y)).toBeCloseTo(-CUP_DEPTH, 1);
  });
  it("throws a ball off its line when it only catches the rim", () => {
    const lipped = [0.1, 0.11, 0.12, 0.13, 0.14].map((dx) => run([dx, 298], { vx: 0, vy: 2.3, vz: 0, spin: 0, rolling: true })).filter((s) => s.events.some((e) => e.type === "lip") && s.events.at(-1)?.type === "rest");
    expect(lipped.length).toBeGreaterThan(0);
    expect(Math.max(...lipped.map((s) => Math.abs(s.x)))).toBeGreaterThan(0.25);
  });
  it("does what was foreseen", () => {
    for (const vy of [1.6, 1.9, 2.3, 3.4]) {
      const l = { vx: 0.02, vy, vz: 0, spin: 0, rolling: true };
      const fate = foresee(world, [0, 298], l);
      expect(fate.cupAt !== null).toBe(run([0, 298], l).events.some((e) => e.type === "drop" || e.type === "lip" || e.type === "pole"));
    }
  });
  it("is missed when the ball passes next to it", () => {
    const wide = run([CUP_RADIUS + 0.15, 298], { vx: 0, vy: 2, vz: 0, spin: 0, rolling: true });
    expect(wide.events.at(-1)?.type).toBe("rest");
  });
});

describe("penalties", () => {
  it("charge a stroke for water and drop on dry land outside the pond", () => {
    const from: [number, number] = [-42, 60];
    const sim = run(from, launch(clubById("iron9"), NORTH, 0.85));
    const r = settle(world, sim, from);
    expect(r.outcome).toBe("water");
    expect(r.strokes).toBe(2);
    expect(world.surfaceAt(...r.ball)).not.toBe(Surf.Water);
    expect(world.waterDistance(...r.ball)).toBeGreaterThan(1.5);
    expect(r.ball[1]).toBeLessThan(135);
  });
  it("charge a stroke and replay the shot when out of bounds", () => {
    const sim = run([0, 0], launch(clubById("iron5"), 0, 1));
    const r = settle(world, sim, [0, 0]);
    expect(r).toEqual({ outcome: "out", strokes: 2, ball: [0, 0] });
  });
});

describe("scores", () => {
  it("have the right names", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 9].map((s) => scoreKey(s, 4))).toEqual([
      "ace", "eagle", "birdie", "par", "bogey", "double", "triple", "over",
    ]);
    expect(scoreKey(2, 5)).toBe("albatross");
    expect([-2, 0, 3].map(formatToPar)).toEqual(["−2", "E", "+3"]);
  });
});

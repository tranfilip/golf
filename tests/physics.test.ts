import { describe, expect, it } from "vitest";
import type { CourseData } from "../src/game/course/types.ts";
import { CLUBS, clubById, clubChoice, liePower, type ClubId } from "../src/game/clubs.ts";
import { BallSim, foresee, launch, preview, BALL_RADIUS, CUP_DEPTH, CUP_RADIUS, type Launch } from "../src/game/physics.ts";
import { reachOf, suggestClub } from "../src/game/reach.ts";
import { formatToPar, isFeat, scoreKey, settle, strike } from "../src/game/rules.ts";
import { Surf, type SurfId } from "../src/game/surface.ts";
import { CALM } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";

const square = (x: number, y: number, r: number) => [x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r];

/** Flat test range: tee at the origin, fairway to the north, green at 300 m, pond on the left. */
const range: CourseData = {
  format: 1, id: "range", name: "", city: "", country: "CZ", region: "", layout: "osm", estimated: [], origin: [0, 0], attribution: "", source: "", relief: 0,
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
const roll = (vy: number, vx = 0): Launch => ({ vx, vy, vz: 0, spin: 0, curve: 0, rolling: true });
const run = (from: [number, number], l: Launch, wind = CALM, obstacles = true) => {
  const sim = new BallSim(world, from, l, { wind, obstacles });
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
  it("run out as far as they promise, the shorter the club the less", () => {
    const runs = CLUBS.slice(0, -1).map((c) => {
      const s = run([0, 40], launch(c, NORTH, 1));
      return s.y - s.landed![1];
    });
    CLUBS.slice(0, -1).forEach((c, i) => expect(Math.abs(runs[i] - c.run), c.id).toBeLessThan(5));
    const of = (id: ClubId) => runs[CLUBS.findIndex((c) => c.id === id)];
    expect(of("driver")).toBeGreaterThan(of("hybrid"));
    expect(of("hybrid")).toBeGreaterThan(of("iron7"));
    expect(of("iron7")).toBeGreaterThan(of("pw"));
  });
  it("fly higher the shorter they are", () => {
    const steep = CLUBS.slice(0, -1).map((c) => c.loft);
    expect(steep).toEqual([...steep].sort((a, b) => a - b));
    const reach = CLUBS.slice(0, -1).map((c) => c.carry);
    expect(reach).toEqual([...reach].sort((a, b) => b - a));
  });
  it("pull the ball back on a green when they spin it enough", () => {
    const back = (id: ClubId) => {
      const s = run([6, 300 - clubById(id).carry], launch(clubById(id), NORTH, 1));
      return s.y - s.landed![1];
    };
    expect(back("lw")).toBeLessThan(0);
    expect(back("iron5")).toBeGreaterThan(3);
  });
  it("are suggested by distance and lie", () => {
    expect(suggestClub(300, Surf.Tee)).toBe("driver");
    // Without a tee the driver is no longer the longest one.
    expect(suggestClub(300, Surf.Fairway)).toBe("wood3");
    expect(suggestClub(300, Surf.Rough)).toBe("wood3");
    expect(suggestClub(100, Surf.Fairway)).toBe("iron9");
    expect(suggestClub(30, Surf.Fairway)).toBe("lw");
    expect(suggestClub(8, Surf.Green)).toBe("putter");
    for (const lie of [Surf.Tee, Surf.Fairway, Surf.Rough, Surf.Bunker])
      for (let d = 5; d < 260; d += 5) {
        const club = clubById(suggestClub(d, lie));
        expect(clubChoice(lie)).toContain(club.id);
        // Either it gets there, or nothing longer would.
        const best = Math.max(...clubChoice(lie).map((id) => reachOf(clubById(id), lie)));
        expect(reachOf(club, lie) >= d || reachOf(club, lie) === best, `${club.id} for ${d}`).toBe(true);
      }
  });
  it("lose length in the rough and most of it in sand, except for the sand wedge", () => {
    const share = (id: ClubId, lie: SurfId) => liePower(clubById(id), lie);
    expect(share("iron7", Surf.Fairway)).toBe(1);
    expect(share("iron7", Surf.Rough)).toBeLessThan(0.9);
    expect(share("iron7", Surf.Bunker)).toBeLessThan(0.65);
    expect(share("sw", Surf.Bunker)).toBeGreaterThan(0.85);
  });
});

describe("ground", () => {
  it("stops the ball sooner in sand than in rough, and sooner in rough than on the green", () => {
    const length = (from: [number, number]) => {
      const s = run(from, roll(3));
      return s.y - from[1];
    };
    const sand = length([40, 115]);
    const rough = length([40, 200]);
    const green = length([3, 291]);
    expect(sand).toBeLessThan(rough);
    expect(rough).toBeLessThan(green);
  });
  it("keeps a putt close to the asked length on a level green", () => {
    const s = run([6, 292], launch(clubById("putter"), NORTH, 5));
    expect(Math.abs(s.y - 297)).toBeLessThan(1.6);
  });
});

describe("cup", () => {
  it("takes a slow ball, a fast one in the middle bounces back off the pole", () => {
    expect(run([0, 298], roll(1.9)).events.at(-1)?.type).toBe("holed");
    const fast = run([0, 298], roll(5));
    expect(fast.events.map((e) => e.type)).toContain("pole");
    expect(fast.events.at(-1)?.type).toBe("rest");
    expect(fast.y).toBeLessThan(300);
  });
  it("is jumped over by a fast ball that passes the pole", () => {
    const s = run([0.1, 298], roll(5.5));
    expect(s.events.map((e) => e.type)).not.toContain("pole");
    expect(s.captured).toBe(false);
    expect(s.y).toBeGreaterThan(301);
  });
  it("drops, knocks on the bottom and comes to rest inside", () => {
    const sim = run([0.04, 298], roll(1.9));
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
    const lipped = [0.09, 0.1, 0.11, 0.12, 0.13]
      .map((dx) => run([dx, 298], roll(2.5)))
      .filter((s) => s.events.some((e) => e.type === "lip") && s.events.at(-1)?.type === "rest");
    expect(lipped.length).toBeGreaterThan(0);
    expect(Math.max(...lipped.map((s) => Math.abs(s.x)))).toBeGreaterThan(0.25);
  });
  it("does what was foreseen", () => {
    for (const vy of [1.6, 1.9, 2.3, 3.4]) {
      const l = roll(vy, 0.02);
      const fate = foresee(world, [0, 298], l);
      expect(fate.cupAt !== null).toBe(run([0, 298], l).events.some((e) => e.type === "drop" || e.type === "lip" || e.type === "pole"));
    }
  });
  it("is missed when the ball passes next to it", () => {
    const wide = run([CUP_RADIUS + 0.15, 298], roll(2));
    expect(wide.events.at(-1)?.type).toBe("rest");
  });
});

describe("pole", () => {
  /** Puts the ball in the air right in front of the pole. */
  const throwAt = (dx: number, height: number, vy: number, vz: number) => {
    const sim = new BallSim(world, [dx, 299], { vx: 0, vy, vz, spin: 0, curve: 0, rolling: false }, { wind: CALM });
    sim.z += height;
    let closest = Infinity;
    while (!sim.done) {
      sim.step();
      if (!sim.captured) closest = Math.min(closest, Math.hypot(sim.x, sim.y - 300));
    }
    return { sim, closest };
  };

  it("is never flown or rolled through", () => {
    let hits = 0;
    for (const dx of [-0.06, -0.03, -0.01, 0, 0.02, 0.05])
      for (const vy of [2, 6, 15, 30, 60])
        for (const height of [0, 0.4, 1.5, 3]) {
          const { sim, closest } = throwAt(dx, height, vy, 0);
          if (!sim.events.some((e) => e.type === "pole")) continue;
          hits++;
          expect(closest, `${dx} ${vy} ${height}`).toBeGreaterThan(BALL_RADIUS + 0.02);
        }
    expect(hits).toBeGreaterThan(60);
  });
  it("sends a fast ball back and lets a slow one fall into the cup", () => {
    const fast = throwAt(0, 1.5, 30, 0).sim;
    expect(fast.captured).toBe(false);
    expect(fast.y).toBeLessThan(299.5);
    const slow = run([0, 299], roll(2.2));
    expect(slow.events.map((e) => e.type)).toContain("pole");
    expect(slow.captured).toBe(true);
    // The first is hit high up. The second meets the foot and is heard on the bottom of the cup afterwards.
    expect(fast.events.find((e) => e.type === "pole")).toMatchObject({ foot: false });
    expect(slow.events.find((e) => e.type === "pole")).toMatchObject({ foot: true });
    const types = slow.events.map((e) => e.type);
    expect(types.indexOf("bottom")).toBeGreaterThan(types.indexOf("pole"));
  });
  it("is flown over by a high ball", () => {
    const { sim } = throwAt(0, 6, 20, 0);
    expect(sim.events.map((e) => e.type)).not.toContain("pole");
    expect(sim.y).toBeGreaterThan(303);
  });
  it("lets a ball from the air drop straight in", () => {
    const { sim } = throwAt(0.09, 4, 1.1, 0);
    expect(sim.events[0].type).toBe("drop");
    expect(sim.events.at(-1)?.type).toBe("holed");
  });
});

describe("a stroke", () => {
  const drive = (sway: number, power = 1) => run([0, 0], strike(world, [0, 0], Surf.Tee, "driver", NORTH, power, sway));

  it("goes straight when the line is stopped in the middle", () => {
    expect(Math.abs(drive(0).x)).toBeLessThan(0.5);
  });
  it("bends to the side the line was stopped at, more and more", () => {
    // Left is west, that is a negative x. The range is only 60 m wide to each side.
    // Its trees are left out, they stand elsewhere on either side.
    const side = (sway: number) => run([0, 0], strike(world, [0, 0], Surf.Tee, "driver", NORTH, 1, sway), CALM, false).landed![0];
    const [little, more] = [-side(0.2), -side(0.4)];
    expect(little).toBeGreaterThan(3);
    expect(more).toBeGreaterThan(little * 1.7);
    expect(side(-0.4)).toBeCloseTo(more, 0);
  });
  it("flies in a curve, not only in another direction", () => {
    const l = strike(world, [0, 0], Surf.Tee, "driver", NORTH, 1, 0.5);
    const p = preview(world, [0, 0], l);
    const straight = Math.atan2(-l.vx, l.vy) * 180 / Math.PI;
    const end = Math.atan2(-p.land[0], p.land[1]) * 180 / Math.PI;
    expect(end).toBeGreaterThan(straight * 1.8);
  });
  it("gains length from an overswing and pays for it with accuracy", () => {
    const full = drive(0.2).landed!;
    const wild = drive(0.2, 1.2).landed!;
    expect(drive(0, 1.2).landed![1]).toBeGreaterThan(drive(0).landed![1] + 12);
    expect(Math.abs(wild[0])).toBeGreaterThan(Math.abs(full[0]) * 1.9);
  });
  it("with the putter misses when the line is stopped off the middle", () => {
    // This green rises a little towards the hole.
    const putt = (sway: number) => run([0, 297], strike(world, [0, 297], Surf.Green, "putter", NORTH, 1.1, sway, undefined, 3.35));
    expect(putt(0).captured).toBe(true);
    expect(putt(0.4).captured).toBe(false);
    expect(putt(-0.4).captured).toBe(false);
  });
  it("jumps off to the side from a path", () => {
    const from = (kick: number) => run([0, 0], strike(world, [0, 0], Surf.Path, "iron7", NORTH, 1, 0, { side: 0, kick }));
    expect(Math.abs(from(1).x - from(0).x)).toBeGreaterThan(6);
  });
});

describe("wind", () => {
  const blow = (id: ClubId, to: number, reach = 1) => run([0, 40], launch(clubById(id), NORTH, reach), { speed: 5, to }).landed!;
  const calm = (id: ClubId) => run([0, 40], launch(clubById(id), NORTH, 1)).landed!;

  it("carries the ball to the side, high and long shots the most", () => {
    const [driver, wedge] = [blow("driver", 0)[0], blow("lw", 0)[0]];
    expect(driver).toBeGreaterThan(6);
    expect(wedge).toBeGreaterThan(1);
    expect(driver).toBeGreaterThan(wedge * 2);
    // As share of the length a high wedge suffers more than the low driver.
    expect(wedge / clubById("lw").carry).toBeGreaterThan(driver / clubById("driver").carry);
  });
  it("takes length away from the front and adds some from behind", () => {
    expect(blow("iron5", -NORTH)[1]).toBeLessThan(calm("iron5")[1] - 5);
    expect(blow("iron5", NORTH)[1]).toBeGreaterThan(calm("iron5")[1] + 4);
  });
  it("leaves putts alone and is not shown by the guide", () => {
    const putt = launch(clubById("putter"), NORTH, 5);
    expect(run([6, 292], putt, { speed: 8, to: 0 }).x).toBe(run([6, 292], putt).x);
    const windy = new HoleWorld(range, range.holes[0]);
    windy.wind = { speed: 8, to: 0 };
    const l = launch(clubById("driver"), NORTH, 1);
    expect(preview(windy, [0, 0], l).land).toEqual(preview(world, [0, 0], l).land);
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
    expect([1, 2, 3, 4].map((s) => isFeat(scoreKey(s, 4)))).toEqual([true, true, false, false]);
    expect([-2, 0, 3].map(formatToPar)).toEqual(["−2", "E", "+3"]);
  });
});

describe("bridges and jetties", () => {
  const pond: CourseData = {
    ...range,
    areas: range.areas.map((a) => (a.k === "water" ? { ...a, r: [[-60, 130, 20, 130, 20, 170, -60, 170]] } : a)),
    lines: [{ k: "path", w: 2.4, p: [-10, 100, -10, 200] }],
  };
  const wet = new HoleWorld(pond, range.holes[0]);
  const go = (from: [number, number], l: Launch) => {
    const sim = new BallSim(wet, from, l, { wind: CALM });
    while (!sim.done) sim.step();
    return sim;
  };
  const drop: Launch = { vx: 0, vy: 0, vz: 6, spin: 0, curve: 0, rolling: false };

  it("carry a ball over the water", () => {
    expect(wet.bridges).toHaveLength(1);
    const deck = wet.bridges[0].z + 0.05;
    expect(wet.surfaceAt(-10, 150)).toBe(Surf.Path);
    expect(wet.topAt(-10, 150)).toBeCloseTo(deck);
    const s = go([-10, 150], drop);
    expect(settle(wet, s, [0, 0]).outcome).toBe("rest");
    expect(s.z).toBeCloseTo(deck);
  });
  it("lead a rolling ball from bank to bank", () => {
    const s = go([-10, 120], roll(17));
    expect(s.y).toBeGreaterThan(171);
    expect(settle(wet, s, [0, 0]).outcome).toBe("rest");
  });
  it("let a ball fall over the edge", () => {
    const s = go([-10, 150], roll(0, 5));
    expect(settle(wet, s, [0, 0]).outcome).toBe("water");
    expect(s.time).toBeGreaterThan(0.4);
  });
  it("stop a ball that runs against the side of the deck", () => {
    const deck = wet.bridges[0];
    const y = deck.y - deck.len / 2 + 0.3;
    const s = go([-14, y], roll(0, 6));
    expect(s.x).toBeLessThan(-10 - deck.w / 2);
  });
});

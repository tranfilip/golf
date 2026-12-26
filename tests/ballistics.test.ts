/** The way a ball takes through the air at 100 % over level ground in still air: how high, how far, how steep and how long. */
import { describe, expect, it } from "vitest";
import { CLUBS, clubById, type Club, type ClubId } from "../src/game/clubs.ts";
import { BallSim, fullLength, launch, levelField, overBank, STEP, type Launch } from "../src/game/physics.ts";
import { advise, NO_LUCK, strike } from "../src/game/rules.ts";
import { SURFACES } from "../src/game/surface.ts";
import { loadCourse, worldOf } from "./helpers.ts";

const FIELD = levelField(SURFACES);
const DEG = 180 / Math.PI;

function fly(l: Launch) {
  const sim = new BallSim(FIELD, [0, 0], l, { obstacles: false });
  const way = [{ x: 0, z: 0, vx: l.vx, vz: l.vz }];
  while (!sim.landed) {
    sim.step();
    if (!sim.landed) way.push({ x: sim.x, z: sim.z, vx: sim.vx, vz: sim.vz });
  }
  const [carry] = sim.landed;
  const top = way.reduce((a, b) => (b.z > a.z ? b : a));
  const last = way.at(-1)!;
  while (!sim.done) sim.step();
  return { way, carry, end: sim.x, apex: top.z, at: top.x / carry, up: Math.atan2(l.vz, l.vx) * DEG, down: Math.atan2(-last.vz, last.vx) * DEG, seconds: way.length * STEP };
}
const full = (c: Club, power = 1) => fly(launch(c, 0, power));
const BAG = CLUBS.slice(0, -1);

/** What golf balls really do: degrees between the ground and the way of the ball where it comes down, metres to its highest point and seconds in the air. */
const REAL: Record<Exclude<ClubId, "putter">, { down: [number, number]; apex: [number, number]; seconds: [number, number] }> = {
  driver: { down: [35, 40], apex: [20, 28], seconds: [5, 6.5] },
  wood3: { down: [40, 45], apex: [22, 30], seconds: [5, 6.5] },
  wood5: { down: [40, 45], apex: [22, 30], seconds: [5, 6.5] },
  hybrid: { down: [40, 45], apex: [22, 32], seconds: [5, 6.5] },
  iron4: { down: [45, 50], apex: [24, 32], seconds: [5, 6.5] },
  iron5: { down: [45, 50], apex: [24, 32], seconds: [5, 6.5] },
  iron6: { down: [45, 50], apex: [24, 32], seconds: [5, 6.5] },
  iron7: { down: [48, 52], apex: [24, 32], seconds: [5, 6.5] },
  iron8: { down: [48, 52], apex: [24, 32], seconds: [5, 6.5] },
  iron9: { down: [48, 52], apex: [22, 30], seconds: [4.5, 6] },
  pw: { down: [50, 55], apex: [22, 28], seconds: [4.5, 5.5] },
  gw: { down: [50, 55], apex: [18, 25], seconds: [4, 5.5] },
  sw: { down: [50, 55], apex: [14, 22], seconds: [3.5, 5] },
  // It flies no farther than 43 m, so it cannot get as high as the others without coming down steeper than a real ball.
  lw: { down: [50, 55], apex: [11, 18], seconds: [3, 4.5] },
};
const each = (ids: readonly ClubId[]) => ids.map((id) => [id, clubById(id)] as const);

describe.each(each(["driver", "iron7", "pw"]))("a full shot with the %s", (id, club) => {
  const f = full(club);
  const real = REAL[id as "driver"];
  it("is highest at 55 to 65 % of its way", () => {
    expect(f.at).toBeGreaterThan(0.55);
    expect(f.at).toBeLessThan(0.65);
  });
  it("comes down as steeply as a real one, and steeper than it has gone up", () => {
    expect(f.down).toBeGreaterThan(real.down[0]);
    expect(f.down).toBeLessThan(real.down[1]);
    expect(f.down).toBeGreaterThan(f.up + 10);
  });
  it("flies as far as the club promises and stops at its full length", () => {
    expect(Math.abs(f.carry - club.carry)).toBeLessThan(1);
    expect(Math.abs(f.end - fullLength(club))).toBeLessThan(0.1);
  });
});

describe("a full shot with any club", () => {
  it.each(each(BAG.map((c) => c.id)))("has the shape and the time of a real one: %s", (id, club) => {
    const f = full(club);
    const real = REAL[id as "driver"];
    for (const key of ["down", "apex", "seconds"] as const) {
      expect(f[key], key).toBeGreaterThan(real[key][0]);
      expect(f[key], key).toBeLessThan(real[key][1]);
    }
    expect(f.at).toBeGreaterThan(0.54);
    expect(f.at).toBeLessThan(0.65);
    expect(Math.abs(f.carry - club.carry)).toBeLessThan(1);
    expect(Math.abs(f.end - fullLength(club))).toBeLessThan(0.1);
  });
  it("comes down the steeper the shorter the club is, and flies the lower for its length the longer it is", () => {
    const flights = BAG.map((c) => full(c));
    const down = flights.map((f) => f.down);
    expect(down).toEqual([...down].sort((a, b) => a - b));
    const tall = flights.map((f) => f.apex / f.carry);
    expect(tall).toEqual([...tall].sort((a, b) => a - b));
    // The driver stays below a pitching wedge although it flies more than twice as far.
    expect(flights[0].apex).toBeLessThan(full(clubById("pw")).apex);
    expect(flights[0].carry).toBeGreaterThan(full(clubById("pw")).carry * 2);
  });
  it("does not float at the end: it falls faster and steeper with every step and picks up speed until it is down", () => {
    for (const club of BAG) {
      const { way } = full(club);
      const steep = way.map((p) => Math.atan2(p.vz, p.vx));
      const top = steep.findIndex((a) => a < 0);
      for (let i = top; i < way.length; i++) {
        expect(steep[i], club.id).toBeLessThan(steep[i - 1]);
        expect(way[i].vz, club.id).toBeLessThan(way[i - 1].vz);
      }
      const speed = way.map((p) => Math.hypot(p.vx, p.vz));
      const slowest = speed.indexOf(Math.min(...speed));
      expect(slowest / way.length, club.id).toBeLessThan(0.8);
      for (let i = slowest + 1; i < way.length; i++) expect(speed[i], club.id).toBeGreaterThan(speed[i - 1]);
      // It never falls faster than it would without any air.
      expect(-way.at(-1)!.vz).toBeLessThan(Math.sqrt(2 * 9.81 * full(club).apex));
    }
  });
  it("keeps to it when the stroke is too hard: no higher than a third more, and never as steep as a stone", () => {
    for (const club of BAG) {
      const [usual, hard] = [full(club), full(club, 1.2)];
      expect(hard.apex, club.id).toBeLessThan(usual.apex * 1.35);
      expect(hard.down, club.id).toBeLessThan(55);
      expect(hard.at, club.id).toBeLessThan(0.68);
      expect(hard.end, club.id).toBeCloseTo(fullLength(club) * 1.2, 1);
    }
  });
});

describe("the backspin", () => {
  const l = launch(clubById("driver"), 0, 1);
  /** What pushes the ball up at each moment besides the drag, in metres a second squared: lifted ball against one that only falls at the very same speed. */
  const lift = (() => {
    const sim = new BallSim(FIELD, [0, 0], l, { obstacles: false });
    const out: number[] = [];
    while (!sim.landed) {
      const at: Launch = { vx: sim.vx, vy: 0, vz: sim.vz, spin: 0, curve: 0, rolling: false };
      const bare = new BallSim(FIELD, [0, 0], at, { obstacles: false });
      bare.z = 50;
      sim.step();
      bare.step();
      if (!sim.landed) out.push(Math.hypot(sim.vx - bare.vx, sim.vz - bare.vz) / STEP);
    }
    return out;
  })();

  it("lifts the ball more than its weight at first and fades from then on to the very end", () => {
    expect(lift[0]).toBeGreaterThan(9.81);
    expect(lift.at(-1)).toBeLessThan(lift[0] / 3);
    const part = (n: number) => lift[Math.round(((lift.length - 1) * n) / 4)];
    for (let n = 1; n <= 4; n++) expect(part(n), `after ${n} quarters`).toBeLessThan(part(n - 1));
  });
  it("carries the ball far beyond where it would fall without it", () => {
    expect(fly(l).carry).toBeGreaterThan(fly({ ...l, backspin: 0 }).carry * 1.4);
  });
  it("is missing in shots saved by an older version, those still fly as they were meant to", () => {
    // A drive as it used to be written down: a lot faster and without a word about any lift.
    const old: Launch = { vx: 80.4 * Math.cos(18 / DEG), vy: 0, vz: 80.4 * Math.sin(18 / DEG), spin: 0, curve: 0, rolling: false };
    expect(Math.abs(fly(old).carry - 191.5)).toBeLessThan(1);
  });
});

describe("a stroke with a bank in front of the ball", () => {
  const up = (l: Launch) => Math.atan2(l.vz, Math.hypot(l.vx, l.vy)) * DEG;
  const speed = (l: Launch) => Math.hypot(l.vx, l.vy, l.vz);
  /** Level ground with a bank of this height, 8 m before the ball and 2 m long. */
  const bank = (height: number) => ({ topAt: (x: number) => height * Math.min(1, Math.max(0, (x - 8) / 2)) });
  const over = (club: Club, height: number, l = launch(club, 0, 1)) => overBank(bank(height), [0, 0], club, l, fullLength(club));

  it("is the usual one where the ground is level, falls away or hardly rises", () => {
    for (const club of BAG) {
      const l = launch(club, 0.3, 1);
      for (const height of [0, -5, 0.8]) expect(over(club, height, l), `${club.id} ${height} m`).toBe(l);
    }
  });
  it("goes as much higher as it takes, just as hard and the same way", () => {
    const club = clubById("driver");
    const l = launch(club, 0, 1);
    const [low, high] = [over(club, 2), over(club, 2.4)];
    expect(up(low)).toBeGreaterThan(up(l));
    expect(up(high)).toBeGreaterThan(up(low));
    expect(up(high)).toBeLessThan(club.loft);
    for (const s of [low, high]) {
      expect(speed(s)).toBeCloseTo(speed(l), 9);
      expect(s.vy).toBeCloseTo(0, 9);
      expect(s.backspin).toBe(l.backspin);
    }
  });
  it("never goes higher than the face of the club leans back", () => {
    for (const club of BAG) expect(up(over(club, 40)), club.id).toBeCloseTo(club.loft, 9);
  });
  it("leaves a putt on the ground", () => {
    const putt: Launch = { vx: 3, vy: 0, vz: 0, spin: 0, curve: 0, rolling: true };
    expect(over(clubById("putter"), 5, putt)).toBe(putt);
  });
  // The tee looks at a bank a few steps away. A drive at the usual angle just clears it on the line, 2 degrees to the right it does not.
  it("gets the drive off the 12th tee at Kinsale", () => {
    const tee = loadCourse("kinsale").holes.find((h) => h.n === 12)!.line[0];
    const world = worldOf("kinsale", 12);
    const lie = world.surfaceAt(...tee);
    const { club, yaw: line } = advise(world, tee, lie);
    const yaw = line - 2 / DEG;
    const flight = (l: Launch) => {
      const sim = new BallSim(world, tee, l, { obstacles: false });
      while (!sim.landed) sim.step();
      return Math.hypot(sim.landed[0] - tee[0], sim.landed[1] - tee[1]);
    };
    expect(flight(launch(clubById(club), yaw, 1))).toBeLessThan(20);
    expect(flight(strike(world, tee, lie, club, yaw, 1, 0, NO_LUCK))).toBeGreaterThan(clubById(club).carry * 0.8);
  });
});

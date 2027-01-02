import { describe, expect, it } from "vitest";
import json from "../src/game/course/index.json" with { type: "json" };
import type { CourseSummary, Theme } from "../src/game/course/types.ts";
import { clubById, type ClubId } from "../src/game/clubs.ts";
import { dist, distToSegment, pointOnLine, projectOnLine, type Vec2 } from "../src/game/geom.ts";
import { landmarksOf } from "../src/game/landmarks.ts";
import { BallSim, preview, STEP, type BallEvent } from "../src/game/physics.ts";
import { playsLike, reachOf } from "../src/game/reach.ts";
import { advise, newRound, playOut, settle, strike, targetPower } from "../src/game/rules.ts";
import { Surf } from "../src/game/surface.ts";
import { rulesOf, THEMES, weatherOver, windOver } from "../src/game/themes.ts";
import { VENT } from "../src/game/vents.ts";
import { PRESETS } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import cs from "../src/i18n/cs.json" with { type: "json" };
import en from "../src/i18n/en.json" with { type: "json" };
import { AVERAGE, loadCourse, NOVICE, playHole, worldOf } from "./helpers.ts";

const originals = (json as CourseSummary[]).filter((c) => c.series === "originals");
const course = (theme: Theme) => originals.map((c) => loadCourse(c.id)).find((c) => c.theme === theme)!;
const holeOf = (theme: Theme, n: number) => worldOf(course(theme).id, n);

const CALM = { speed: 0, to: 0 };
/** What pulls a ball down, in m/s². */
const G = 9.81;
/** Lets a ball run until it lies still. */
function run(sim: BallSim): BallEvent[] {
  while (!sim.done) sim.step();
  return sim.events;
}
/** A ball that rolls at some speed, without any wind. */
const push = (world: HoleWorld, from: Vec2, yaw: number, speed: number, obstacles = true) =>
  new BallSim(world, from, { vx: Math.cos(yaw) * speed, vy: Math.sin(yaw) * speed, vz: 0, spin: 0, curve: 0, rolling: true }, { obstacles, wind: CALM });

describe("Golfingers Originals", () => {
  it("are eight courses of nine holes, each with a trick of its own", () => {
    expect(originals).toHaveLength(8);
    expect(new Set(originals.map((c) => loadCourse(c.id).theme)).size).toBe(8);
    for (const c of originals) {
      expect(c.pars).toHaveLength(9);
      expect(c.par).toBeGreaterThanOrEqual(34);
      expect(c.par).toBeLessThanOrEqual(36);
      for (const par of [3, 4, 5]) expect(c.pars, `${c.name}, par ${par}`).toContain(par);
      const { theme } = loadCourse(c.id);
      // One sentence before the first stroke says what it is about.
      for (const texts of [cs, en] as Record<string, string>[]) expect(texts[`hint.${theme}`].length).toBeLessThan(70);
    }
  });

  it("have lengths that suit their pars", () => {
    for (const c of originals)
      for (const h of loadCourse(c.id).holes) {
        const [least, most] = { 3: [90, 185], 4: [230, 400], 5: [390, 520] }[h.par as 3 | 4 | 5];
        expect(h.length, `${c.name} ${h.n}`).toBeGreaterThan(least);
        expect(h.length, `${c.name} ${h.n}`).toBeLessThan(most);
      }
  });

  it("rocks and walls throw the ball back, vines only hold it", () => {
    for (const [theme, kind] of [["rocks", "rock"], ["castle", "wall"], ["castle", "tower"], ["vines", "vines"]] as const) {
      const world = holeOf(theme, kind === "vines" ? 5 : 4);
      const marks = world.marks.filter((m) => m.at.k === kind && world.inside(m.at.x, m.at.y));
      let hits = 0;
      for (const { at } of marks) {
        // Across the row or the wall, from a few metres away.
        const yaw = at.turn + Math.PI / 2;
        const from: Vec2 = [at.x - Math.cos(yaw) * (at.w / 2 + 3), at.y - Math.sin(yaw) * (at.w / 2 + 3)];
        if (!world.inside(...from) || world.openWater(...from) < 1 || world.barrier(from[0], from[1], world.topAt(...from) + 0.1, 0.5)) continue;
        const sim = push(world, from, yaw, 14);
        const events = run(sim);
        const along = (sim.x - at.x) * Math.cos(yaw) + (sim.y - at.y) * Math.sin(yaw);
        if (kind === "vines") {
          const free = push(world, from, yaw, 14, false);
          run(free);
          if (dist([sim.x, sim.y], from) < dist([free.x, free.y], from) - 1) hits++;
        } else if (events.some((e) => e.type === "rock")) {
          hits++;
          expect(along, `${kind} at ${at.x}, ${at.y}`).toBeLessThan(0.1);
        }
        if (hits === 12) break;
      }
      expect(hits, kind).toBeGreaterThan(3);
    }
  });

  it("nobody drowns in a frozen pond, the ball slides on", () => {
    let ponds = 0;
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const world = holeOf("winter", n);
      const [x0, y0, x1, y1] = world.box;
      for (let x = x0; x < x1 && ponds < 12; x += 7)
        for (let y = y0; y < y1; y += 7) {
          if (world.surfaceAt(x, y) !== Surf.Ice || world.waterDistance(x, y) > -14) continue;
          const sim = push(world, [x, y], 0.4, 3.5, false);
          run(sim);
          ponds++;
          expect(sim.events.some((e) => e.type === "splash")).toBe(false);
          expect(dist([sim.x, sim.y], [x, y])).toBeGreaterThan(11);
          break;
        }
    }
    expect(ponds).toBeGreaterThan(3);
  });

  it("greens in winter are faster and slopes between the vines let the ball run on", () => {
    const { ground: ice } = holeOf("winter", 1);
    const { ground: dry } = holeOf("vines", 1);
    const { ground: usual } = holeOf("ponds", 1);
    expect(ice[Surf.Green].roll).toBeLessThan(usual[Surf.Green].roll * 0.75);
    expect(dry[Surf.Fairway].roll).toBeLessThan(usual[Surf.Fairway].roll * 0.6);
    // Every hole there ends well below its tee.
    for (const h of course("vines").holes) {
      const world = holeOf("vines", h.n);
      expect(world.height(...h.line[0]) - world.height(...h.pin), `hole ${h.n}`).toBeGreaterThan(6);
    }
  });

  it("almost all greens of the ponds are islands with a bridge", () => {
    let islands = 0;
    for (const h of course("ponds").holes) {
      const world = holeOf("ponds", h.n);
      let around = 0;
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        for (let r = 8; r < 45; r++)
          if (world.waterAreaDistance(h.pin[0] + Math.cos(a) * r, h.pin[1] + Math.sin(a) * r) < 0) {
            around++;
            break;
          }
      }
      if (around < 48) continue;
      islands++;
      expect(world.bridges.length, `hole ${h.n}`).toBeGreaterThan(0);
    }
    expect(islands).toBeGreaterThanOrEqual(7);
  });

  it("it blows on the top of the heap and hardly at its foot", () => {
    for (const h of course("heap").holes) {
      const world = holeOf("heap", h.n);
      const [tee, green] = [world.height(...h.line[0]), world.height(...h.pin)];
      expect(tee - green, `hole ${h.n}`).toBeGreaterThan(12);
      expect(world.gust(tee)).toBeGreaterThan(1.1);
      expect(world.gust(green)).toBeLessThan(world.gust(tee) * 0.75);
    }
    const rules = rulesOf(course("heap"));
    expect(windOver(rules, CALM).speed).toBeGreaterThan(4);
    expect(windOver(rules, { speed: 8, to: 1 })).toEqual({ speed: 8, to: 1 });
    expect(windOver(null, CALM)).toBe(CALM);
  });

  it("some greens lie behind the moat and the walls of the castle, one of them in its yard", () => {
    const { holes } = course("castle");
    const walls = landmarksOf(course("castle")).filter((m) => m.k === "wall");
    const [cx, cy] = [walls.reduce((s, m) => s + m.x, 0) / walls.length, walls.reduce((s, m) => s + m.y, 0) / walls.length];
    const yard = Math.min(...walls.map((m) => Math.hypot(m.x - cx, m.y - cy)));
    expect(holes.filter((h) => dist(h.pin, [cx, cy]) < yard)).toHaveLength(1);
  });

  it("hot air over a vent holds up a ball, less with every metre upwards and outwards, and never for ever", () => {
    const vented = course("volcano").holes.filter((h) => holeOf("volcano", h.n).vents.length);
    expect(vented.length).toBeGreaterThanOrEqual(3);
    expect(vented.length).toBeLessThanOrEqual(4);
    for (const h of vented) {
      const world = holeOf("volcano", h.n);
      for (const v of world.vents) {
        const at = (off: number, up: number) => world.lift(v.x + off, v.y, v.z + up);
        for (const [near, far] of [[at(0, 2), at(0, 20)], [at(0, 20), at(0, 45)], [at(0, 5), at(6, 5)], [at(6, 5), at(12, 5)]]) expect(near).toBeGreaterThan(far);
        expect(at(VENT.reach, 5) + at(0, VENT.high)).toBeCloseTo(0, 9);
        // Less than what pulls it down, so no ball hangs in the air.
        expect(at(0, 0)).toBeLessThan(G);
        expect(at(0, 0)).toBeGreaterThan(G * 0.8);
      }
    }
    // No other course has anything like it.
    expect(holeOf("heap", 1).lift(0, 0, 10)).toBe(0);
  });

  it("a shot over the vents carries farther, and it does so every time", () => {
    const fly = (world: HoleWorld, lifted: boolean) => {
      const { line: [tee], pin } = world.hole;
      const field = lifted ? world : Object.assign(Object.create(world) as HoleWorld, { lift: () => 0 });
      const club = clubById(world.hole.par === 3 ? "iron5" : "wood3");
      const sim = new BallSim(field, tee, strike(world, tee, Surf.Tee, club.id, Math.atan2(pin[1] - tee[1], pin[0] - tee[0]), 1, 0), { wind: CALM });
      let high = 0;
      while (!sim.done && !sim.events.length) {
        sim.step();
        high = Math.max(high, sim.z);
      }
      return { carry: dist([sim.x, sim.y], tee), high };
    };
    for (const [n, more] of [[4, 10], [8, 5]]) {
      const world = holeOf("volcano", n);
      const [with_, without] = [fly(world, true), fly(world, false)];
      expect(with_.carry, `hole ${n}`).toBeGreaterThan(without.carry + more);
      expect(with_.high, `hole ${n}`).toBeGreaterThan(without.high + 1);
      expect(fly(world, true)).toEqual(with_);
    }
  });

  it("dots, advice and a shot that is played to its end know the hot air", () => {
    const world = holeOf("volcano", 8);
    const { line: [tee], pin } = world.hole;
    const a = advise(world, tee, Surf.Tee);
    // It plays shorter than it is, although the green lies as high as the tee.
    expect(playsLike(world, tee, pin)).toBeLessThan(dist(tee, pin) - 8);
    expect(reachOf(clubById(a.club), Surf.Tee, world.ground)).toBeLessThan(dist(tee, pin));
    const power = targetPower(world, tee, Surf.Tee, clubById(a.club), dist(tee, pin));
    const launched = strike(world, tee, Surf.Tee, a.club, a.yaw, power, 0);
    const real = new BallSim(world, tee, launched, { wind: CALM });
    run(real);
    expect(dist([real.x, real.y], pin)).toBeLessThan(6);
    // The dots end where the ball comes down.
    const dots = preview(world, tee, launched);
    const ball = new BallSim(world, tee, launched, { obstacles: false, wind: CALM });
    while (!ball.landed) ball.step();
    expect(dist(dots.land, ball.landed)).toBeLessThan(0.01);
    const still = Object.assign(Object.create(world) as HoleWorld, { lift: () => 0 });
    expect(dots.carry).toBeGreaterThan(preview(still, tee, launched).carry + 5);
    // So does a shot that is played to its end after the game has been left in the middle of it.
    const { sim } = playOut(world, newRound("sopka", 1), { launch: launched, wind: CALM, weather: "clear" });
    expect([sim.x, sim.y, sim.z]).toEqual([real.x, real.y, real.z]);
  });

  it("lava costs a stroke like water, and the next ball lies on its bank", () => {
    for (const n of [3, 4, 5, 8]) {
      const world = holeOf("volcano", n);
      const [x0, y0, x1, y1] = world.box;
      let tried = 0;
      for (let x = x0 + 3; x < x1 && tried < 6; x += 9)
        for (let y = y0 + 3; y < y1 && tried < 6; y += 9) {
          if (!world.lavaAt(x, y) || world.surfaceAt(x, y) !== Surf.Water || world.waterDistance(x, y) > -5 || world.deckAt(x, y) !== null) continue;
          tried++;
          const from = world.hole.line[0];
          const sim = push(world, [x, y], 0.4, 3, false);
          expect(run(sim).at(-1)?.type).toBe("splash");
          const end = settle(world, sim, from);
          expect([end.outcome, end.strokes]).toEqual(["water", 2]);
          expect(world.surfaceAt(...end.ball)).not.toBe(Surf.Water);
          expect(world.openWater(...end.ball)).toBeGreaterThan(1);
        }
      expect(tried, `hole ${n}`).toBeGreaterThan(2);
    }
  });

  it("the sea around the volcano is water, and nowhere else is there any lava", () => {
    const world = holeOf("volcano", 1);
    const [x0, y0, x1, y1] = world.box;
    let sea = 0;
    for (let x = x0; x < x1; x += 8) for (let y = y0; y < y1; y += 8) if (world.surfaceAt(x, y) === Surf.Water) (sea++, expect(world.lavaAt(x, y)).toBe(false));
    expect(sea).toBeGreaterThan(50);
    expect(holeOf("ponds", 2).molten).toBe(false);
  });

  it("every hole of the volcano can be finished, and no ball gets stuck or dances on a vent", () => {
    for (const { n, par } of course("volcano").holes) {
      const world = new HoleWorld(course("volcano"), course("volcano").holes[n - 1]);
      for (let seed = 1; seed <= 8; seed++) for (const skill of [AVERAGE, NOVICE]) expect(playHole(world, seed * 23, skill).strokes, `hole ${n}, round ${seed}`).toBeLessThan(par + 9);
      world.wind = CALM;
      // Straight down onto the mouths and all around them, and everywhere along the hole.
      const spots: Vec2[] = world.vents.flatMap((v) => Array.from({ length: 24 }, (_, i): Vec2 => [v.x + Math.cos(i) * i * 0.7, v.y + Math.sin(i) * i * 0.7]));
      const [x0, y0, x1, y1] = world.box;
      for (let x = x0 + 5; x < x1; x += 23) for (let y = y0 + 5; y < y1; y += 23) if (!world.isOut(x, y)) spots.push([x, y]);
      for (const [i, at] of spots.entries()) {
        if (!world.inside(...at) || world.barrier(at[0], at[1], world.topAt(...at) + 0.1, 0.5)) continue;
        const sim = new BallSim(world, at, { vx: 3 * Math.cos(i), vy: 3 * Math.sin(i), vz: 14, spin: 0, curve: 0, rolling: false }, { wind: CALM });
        let steps = 0;
        while (!sim.done && steps < 40 / STEP) (sim.step(), steps++);
        expect(sim.done, `ball from ${at} on hole ${n}`).toBe(true);
        const end = settle(world, sim, at);
        // Wherever it lies, the next stroke gets it on its way.
        expect(world.inside(...end.ball), `ball from ${at} on hole ${n}`).toBe(true);
      }
    }
  }, 60_000);

  it("the bold way over the lake of the fifth saves a stroke, the safe one never crosses lava", () => {
    const world = holeOf("volcano", 5);
    const { line, pin } = world.hole;
    const hit = (from: Vec2, to: Vec2, club: ClubId, power: number) => {
      const sim = new BallSim(world, from, strike(world, from, world.surfaceAt(...from), club, Math.atan2(to[1] - from[1], to[0] - from[0]), power, 0), { wind: CALM });
      run(sim);
      return settle(world, sim, from);
    };
    const powers = Array.from({ length: 21 }, (_, i) => 0.85 + i * 0.01);
    const tongue = powers.map((p) => hit(line[0], [95, 342], "wood3", p)).filter((r) => r.outcome === "rest" && dist(r.ball, [95, 342]) < 18);
    expect(tongue.length).toBeGreaterThan(3);
    const two = tongue.some(({ ball }) => powers.some((p) => world.surfaceAt(...hit(ball, pin, "wood3", p).ball) === Surf.Green));
    expect(two).toBe(true);
    for (let i = 1; i < line.length; i++) for (let t = 0; t <= 1; t += 0.02) expect(world.lavaAt(line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t) && world.surfaceAt(line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t) === Surf.Water).toBe(false);
  });

  it("the walls of the gorge throw the ball back onto the fairway", () => {
    const world = holeOf("volcano", 7);
    const { line } = world.hole;
    let back = 0;
    for (const d of [80, 100, 120, 140]) {
      const at = pointOnLine(line, d);
      const on = pointOnLine(line, d + 4);
      const yaw = Math.atan2(on[1] - at[1], on[0] - at[0]);
      // A low shot that is aimed at one of them.
      for (const side of [0.5, -0.5, 0.3, -0.3]) {
        const sim = new BallSim(world, at, { vx: Math.cos(yaw + side) * 40, vy: Math.sin(yaw + side) * 40, vz: 12, spin: 0, curve: 0, rolling: false }, { wind: CALM });
        if (run(sim).some((e) => e.type === "rock") && projectOnLine([sim.x, sim.y], line) > d + 30 && world.lineDistance(sim.x, sim.y) < 14) back++;
      }
    }
    expect(back).toBeGreaterThan(8);
  });

  it("the volcano begins at the coast, climbs to the crater and ends with a fall to the sea", () => {
    const rise = course("volcano").holes.map((h) => [holeOf("volcano", h.n).height(...h.line[0]), holeOf("volcano", h.n).height(...h.pin)]);
    expect(rise[0][0]).toBeLessThan(10);
    for (let i = 1; i < 8; i++) expect(rise[i][0], `tee ${i + 1}`).toBeGreaterThan(rise[i - 1][0]);
    expect(rise[8][0] - rise[8][1]).toBeGreaterThan(45);
    expect(rise[8][1]).toBeLessThan(10);
  });

  it("a ball that leaves an island falls into the clouds, which costs a stroke, and the next one lies on solid ground where it went over the edge", () => {
    for (const { n } of course("sky").holes) {
      const world = holeOf("sky", n);
      const { line } = world.hole;
      let tried = 0;
      for (let d = 20; d < world.hole.length && tried < 8; d += 7) {
        const from = pointOnLine(line, d);
        if (world.beyond(...from) || world.openWater(...from) < 4) continue;
        // Off to one side and to the other, until the island is left.
        const on = pointOnLine(line, d + 3);
        const yaw = Math.atan2(on[1] - from[1], on[0] - from[0]) + (d % 2 ? 1 : -1) * 1.5;
        const speed = 14 + (d % 3) * 11;
        const sim = new BallSim(world, from, { vx: Math.cos(yaw) * speed, vy: Math.sin(yaw) * speed, vz: 16, spin: 0, curve: 0, rolling: false }, { wind: CALM, obstacles: false });
        const events = run(sim);
        if (!world.beyond(sim.x, sim.y)) continue;
        tried++;
        expect(events.at(-1)?.type).toBe("splash");
        // It is seen to fall all the way down.
        expect(sim.z).toBeLessThan(world.clouds + 2);
        const end = settle(world, sim, from);
        expect([end.outcome, end.strokes], `hole ${n}, ball from ${from}`).toEqual(["water", 2]);
        expect(world.beyond(...end.ball), `hole ${n}, ball from ${from}`).toBe(false);
        expect(world.surfaceAt(...end.ball)).not.toBe(Surf.Water);
        expect(world.openWater(...end.ball)).toBeGreaterThan(1);
        // On the way the ball took, not back at the tee or on another island far off.
        expect(distToSegment(...end.ball, ...from, sim.x, sim.y)).toBeLessThan(8);
      }
      expect(tried, `hole ${n}`).toBeGreaterThan(n === 1 ? 0 : 1);
    }
  }, 30_000);

  it("there are bouncy clouds on three or four holes, and none of them ever keeps a ball", () => {
    const some = course("sky").holes.filter((h) => holeOf("sky", h.n).cushions.length);
    expect(some.length).toBeGreaterThanOrEqual(3);
    expect(some.length).toBeLessThanOrEqual(4);
    let thrown = 0;
    for (const { n } of some) {
      const world = holeOf("sky", n);
      for (const c of world.cushions) {
        // They hang over the open clouds, never above an island.
        expect(world.beyond(c.x, c.y)).toBe(true);
        for (let i = 0; i < 60; i++) {
          // From straight above and from all sides, slow and fast, on its middle and on its rim.
          const [turn, off, fall, speed] = [i * 2.4, (i % 6) / 6.5, 8 + (i % 5) * 7, (i % 4) * 9];
          const [f, l] = [Math.cos(turn) * off * c.l, Math.sin(turn) * off * c.w];
          const at: Vec2 = [c.x + f * c.c - l * c.s, c.y + f * c.s + l * c.c];
          const go = () => {
            const sim = new BallSim(world, at, { vx: Math.cos(i) * speed, vy: Math.sin(i) * speed, vz: -fall, spin: 0, curve: 0, rolling: false }, { wind: CALM });
            // Right above the cloud.
            sim.z = c.z + c.h * Math.sqrt(1 - off * off) + 0.05;
            let steps = 0;
            while (!sim.done && steps++ < 60 / STEP) sim.step();
            return sim;
          };
          const sim = go();
          expect(sim.done, `cloud of hole ${n}, ball ${i}`).toBe(true);
          const spring = sim.events.find((e) => e.type === "spring");
          // A fast ball may leave the cloud past its rim before it has come down on it.
          if (!spring && speed > 20) continue;
          expect(spring, `cloud of hole ${n}, ball ${i}`).toBeTruthy();
          thrown++;
          // Far away from the cloud in the end, and every time at the same place.
          expect(dist([sim.x, sim.y], [c.x, c.y]), `cloud of hole ${n}, ball ${i}`).toBeGreaterThan(Math.min(c.l, c.w));
          expect(sim.z).not.toBeCloseTo(c.z + c.h, 0);
          const again = go();
          expect([again.x, again.y, again.z]).toEqual([sim.x, sim.y, sim.z]);
        }
      }
    }
    expect(thrown).toBeGreaterThan(120);
    expect(holeOf("heap", 1).cushions).toHaveLength(0);
  }, 30_000);

  it("a cloud throws the ball high up and on the same way", () => {
    for (const n of [4, 5, 6]) {
      const world = holeOf("sky", n);
      const [c] = world.cushions;
      for (let i = 0; i < 8; i++) {
        const yaw = (i * Math.PI) / 4;
        const sim = new BallSim(world, [c.x - Math.cos(yaw) * 2, c.y - Math.sin(yaw) * 2], { vx: Math.cos(yaw) * 14, vy: Math.sin(yaw) * 14, vz: -20, spin: 0, curve: 0, rolling: false }, { wind: CALM, obstacles: false });
        sim.z = c.z + c.h + 1;
        while (!sim.done && !sim.events.some((e) => e.type === "spring")) sim.step();
        const from = sim.z;
        expect(Math.atan2(sim.vy, sim.vx)).toBeCloseTo(Math.atan2(Math.sin(yaw), Math.cos(yaw)), 1);
        let high = from;
        while (!sim.done && sim.vz > 0) (sim.step(), (high = Math.max(high, sim.z)));
        expect(high - from, `hole ${n}`).toBeGreaterThan(8);
      }
    }
  }, 30_000);

  it("dots, advice and a shot that is played to its end know the bouncy clouds", () => {
    let over = 0;
    for (const n of [4, 5, 6]) {
      const world = holeOf("sky", n);
      const [c] = world.cushions;
      const without = Object.assign(Object.create(world) as HoleWorld, { cushions: [], cushionAt: () => -1 });
      // From all around it, wherever there is ground to stand on.
      for (let turn = 0; turn < 6.28; turn += 0.16)
        for (const away of [70, 95, 120, 150, 180, 210]) {
          const from: Vec2 = [c.x + Math.cos(turn) * away, c.y + Math.sin(turn) * away];
          if (!world.inside(...from) || world.beyond(...from) || world.openWater(...from) < 2) continue;
          const lie = world.surfaceAt(...from);
          if (lie === Surf.Water || lie === Surf.Bunker) continue;
          const yaw = Math.atan2(c.y - from[1], c.x - from[0]);
          for (const club of ["iron9", "iron7", "iron5", "wood3"] as ClubId[])
            for (const power of [0.8, 0.9, 1]) {
              const launched = strike(world, from, lie, club, yaw, power, 0);
              const real = new BallSim(world, from, launched, { obstacles: false, wind: CALM });
              while (!real.done && !real.events.length) real.step();
              if (real.events[0]?.type !== "spring") continue;
              over++;
              // The dots go on after the throw and end where the ball comes down.
              const dots = preview(world, from, launched);
              while (!real.landed && !real.done) real.step();
              if (real.landed) expect(dist(dots.land, real.landed), `hole ${n}`).toBeLessThan(0.01);
              // Without the cloud the ball would be lost somewhere else.
              expect(dist(dots.land, preview(without, from, launched).land)).toBeGreaterThan(0.5);
              const whole = new BallSim(world, from, launched, { wind: CALM });
              run(whole);
              const round = { ...newRound("nebeske-ostrovy", n - 1), ball: from };
              const { sim } = playOut(world, round, { launch: launched, wind: CALM, weather: "clear" });
              expect([sim.x, sim.y, sim.z]).toEqual([whole.x, whole.y, whole.z]);
            }
        }
    }
    expect(over).toBeGreaterThan(20);
  }, 60_000);

  it("every hole in the sky can be finished the safe way, without a cloud and without a penalty", () => {
    for (const { n, par } of course("sky").holes) {
      const world = new HoleWorld(course("sky"), course("sky").holes[n - 1]);
      for (let seed = 1; seed <= 8; seed++) for (const skill of [AVERAGE, NOVICE]) expect(playHole(world, seed * 23, skill).strokes, `hole ${n}, round ${seed}`).toBeLessThan(par + 9);
      // Somebody who always hits what is advised, as it is advised.
      world.wind = CALM;
      let round = newRound("nebeske-ostrovy", n - 1);
      let [ball, strokes]: [Vec2, number] = [world.hole.line[0], 0];
      for (; strokes < par + 2 && world.surfaceAt(...ball) !== Surf.Green; strokes++) {
        const lie = strokes ? world.surfaceAt(...ball) : Surf.Tee;
        const a = advise(world, ball, lie);
        const power = targetPower(world, ball, lie, clubById(a.club), dist(ball, a.target));
        const sim = new BallSim(world, ball, strike(world, ball, lie, a.club, a.yaw, power, 0), { wind: CALM });
        run(sim);
        const end = settle(world, sim, ball);
        expect(end.outcome === "water" || end.outcome === "out", `hole ${n}, stroke ${strokes + 1} with ${a.club} from ${ball}`).toBe(false);
        ball = end.ball;
        round = { ...round, ball };
      }
      expect(world.surfaceAt(...ball) === Surf.Green || dist(ball, world.hole.pin) < 1, `hole ${n}`).toBe(true);
    }
  }, 60_000);

  it("the islands hang over the clouds, bridges lead from one to the next, and the last of them is the highest", () => {
    const tops = course("sky").holes.map((h) => holeOf("sky", h.n).height(...h.pin));
    expect(Math.max(...tops)).toBe(tops[8]);
    // The green of the third lies far below its tee.
    const third = holeOf("sky", 3);
    expect(third.height(...third.hole.line[0]) - third.height(...third.hole.pin)).toBeGreaterThan(12);
    for (const h of course("sky").holes) {
      const world = holeOf("sky", h.n);
      expect(world.airy).toBe(true);
      for (const b of world.bridges) {
        expect(b.hung, `hole ${h.n}`).toBeTruthy();
        for (const end of [-1, 1]) expect(world.beyond(b.x + Math.cos(b.yaw) * end * (b.len / 2 + 0.6), b.y + Math.sin(b.yaw) * end * (b.len / 2 + 0.6)), `hole ${h.n}`).toBe(false);
      }
    }
    // Water falls from the rocks behind the last green, and from the edge of its island into the clouds.
    expect(holeOf("sky", 9).falls).toHaveLength(2);
  }, 30_000);

  it("it always snows in winter and never rains", () => {
    const { winter } = THEMES;
    for (const w of Object.values(PRESETS))
      for (const real of [false, true]) {
        const over = weatherOver(winter, w, real);
        expect(over.snow).toBeGreaterThan(0.25);
        expect(over.rain).toBe(0);
        expect(weatherOver(winter, w, real)).toBe(over);
        expect(weatherOver(THEMES.rocks, w, real)).toBe(w);
      }
  });
});

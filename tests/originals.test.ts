import { describe, expect, it } from "vitest";
import json from "../src/game/course/index.json" with { type: "json" };
import type { CourseSummary, Theme } from "../src/game/course/types.ts";
import { clubById, type ClubId } from "../src/game/clubs.ts";
import { dist, pointOnLine, projectOnLine, type Vec2 } from "../src/game/geom.ts";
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
  it("are seven courses of nine holes, each with a trick of its own", () => {
    expect(originals).toHaveLength(7);
    expect(new Set(originals.map((c) => loadCourse(c.id).theme)).size).toBe(7);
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

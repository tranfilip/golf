import { describe, expect, it } from "vitest";
import json from "../src/game/course/index.json" with { type: "json" };
import type { CourseSummary, Theme } from "../src/game/course/types.ts";
import { dist, type Vec2 } from "../src/game/geom.ts";
import { landmarksOf } from "../src/game/landmarks.ts";
import { BallSim, type BallEvent } from "../src/game/physics.ts";
import { Surf } from "../src/game/surface.ts";
import { rulesOf, THEMES, weatherOver, windOver } from "../src/game/themes.ts";
import { PRESETS } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import cs from "../src/i18n/cs.json" with { type: "json" };
import en from "../src/i18n/en.json" with { type: "json" };
import { loadCourse } from "./helpers.ts";

const originals = (json as CourseSummary[]).filter((c) => c.series === "originals");
const course = (theme: Theme) => originals.map((c) => loadCourse(c.id)).find((c) => c.theme === theme)!;
const worldOf = (theme: Theme, n: number) => new HoleWorld(course(theme), course(theme).holes[n - 1]);

const CALM = { speed: 0, to: 0 };
/** Lets a ball run until it lies still. */
function run(sim: BallSim): BallEvent[] {
  while (!sim.done) sim.step();
  return sim.events;
}
/** A ball that rolls at some speed, without any wind. */
const push = (world: HoleWorld, from: Vec2, yaw: number, speed: number, obstacles = true) =>
  new BallSim(world, from, { vx: Math.cos(yaw) * speed, vy: Math.sin(yaw) * speed, vz: 0, spin: 0, curve: 0, rolling: true }, { obstacles, wind: CALM });

describe("Golfingers Originals", () => {
  it("are six courses of nine holes, each with a trick of its own", () => {
    expect(originals).toHaveLength(6);
    expect(new Set(originals.map((c) => loadCourse(c.id).theme)).size).toBe(6);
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
      const world = worldOf(theme, kind === "vines" ? 5 : 4);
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
      const world = worldOf("winter", n);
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
    const { ground: ice } = worldOf("winter", 1);
    const { ground: dry } = worldOf("vines", 1);
    const { ground: usual } = worldOf("ponds", 1);
    expect(ice[Surf.Green].roll).toBeLessThan(usual[Surf.Green].roll * 0.75);
    expect(dry[Surf.Fairway].roll).toBeLessThan(usual[Surf.Fairway].roll * 0.6);
    // Every hole there ends well below its tee.
    for (const h of course("vines").holes) {
      const world = new HoleWorld(course("vines"), h);
      expect(world.height(...h.line[0]) - world.height(...h.pin), `hole ${h.n}`).toBeGreaterThan(6);
    }
  });

  it("almost all greens of the ponds are islands with a bridge", () => {
    let islands = 0;
    for (const h of course("ponds").holes) {
      const world = new HoleWorld(course("ponds"), h);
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
      const world = new HoleWorld(course("heap"), h);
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

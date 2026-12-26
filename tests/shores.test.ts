import { describe, expect, it } from "vitest";
import json from "../src/game/course/index.json" with { type: "json" };
import type { Area, CourseData, CourseSummary } from "../src/game/course/types.ts";
import { distToPath, inArea, long, ringArea, ringBox, rng, type Vec2 } from "../src/game/geom.ts";
import { shored, shoresOf, takeShores } from "../src/game/shores.ts";
import { Surf } from "../src/game/surface.ts";
import { SHORE_SCALE } from "../src/game/edges.ts";
import { planTerrain } from "../src/game/terrain.ts";
import { HoleWorld } from "../src/game/world.ts";
import { foamOf, oval } from "../src/scene/foam.ts";
import { loadCourse, worldOf } from "./helpers.ts";

const ids = (json as CourseSummary[]).map((c) => c.id);
const water = (c: CourseData) => c.areas.filter((a) => a.k === "water");
const pointsOf = (r: ArrayLike<number>): Vec2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[2 * i], r[2 * i + 1]]);

/** The sharpest turn of a ring in degrees, seen over about a metre: that is what the eye takes for a corner. */
function sharpest(ring: readonly number[]): number {
  const p = pointsOf(ring);
  let [all, starts]: [number, number[]] = [0, []];
  p.forEach((q, i) => {
    starts.push(all);
    const next = p[(i + 1) % p.length];
    all += long(next[0] - q[0], next[1] - q[1]);
  });
  const at = (s: number): Vec2 => {
    const t = ((s % all) + all) % all;
    let i = starts.findLastIndex((v) => v <= t);
    if (i < 0) i = 0;
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    const k = (t - starts[i]) / (long(b[0] - a[0], b[1] - a[1]) || 1);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  let worst = 0;
  for (let s = 0; s < all; s += 0.5) {
    const [a, b, c] = [at(s - 0.5), at(s), at(s + 0.5)];
    const [u, v] = [Math.atan2(b[1] - a[1], b[0] - a[0]), Math.atan2(c[1] - b[1], c[0] - b[0])];
    worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u))));
  }
  return (worst * 180) / Math.PI;
}

const pond = (r: number[]): Area => ({ k: "water", r: [r] });
const alone = (...areas: Area[]): CourseData => ({ ...loadCourse("rybniky"), areas, lines: [] });

describe("the outline of the water", () => {
  it("has no corners any more and stays where it was", () => {
    const square = [-40, -30, 40, -30, 40, 30, -40, 30];
    const [{ r }] = shored(alone(pond(square))).areas;
    expect(sharpest(square)).toBeGreaterThan(80);
    expect(sharpest(r[0])).toBeLessThan(35);
    expect(r[0].length).toBeGreaterThan(square.length * 3);
    expect(ringArea(r[0]) / ringArea(square)).toBeCloseTo(1, 1);
    for (const [x, y] of pointsOf(r[0])) expect(distToPath(x, y, square, true)).toBeLessThan(5);
  });

  it("keeps the size and the place of the ponds of all courses", () => {
    for (const id of ids) {
      const course = loadCourse(id);
      const [before, after] = [water(course), water(shored(course))];
      expect(after).toHaveLength(before.length);
      const size = (list: Area[]) => list.reduce((sum, a) => sum + a.r.reduce((s, ring, k) => s + Math.abs(ringArea(ring)) * (k ? -1 : 1), 0), 0);
      if (before.length) expect(Math.abs(size(after) / size(before) - 1), id).toBeLessThan(0.05);
      // Miles away from all holes a coast may be drawn with fewer points.
      const [x0, y0, x1, y1] = ringBox(course.holes.flatMap((h) => h.line.flat()));
      after.forEach((a, i) => {
        // Every third point tells enough.
        for (const [x, y] of pointsOf(a.r[0]).filter((_, k) => k % 3 === 0))
          if (x > x0 - 150 && x < x1 + 150 && y > y0 - 150 && y < y1 + 150) expect(Math.min(...before[i].r.map((ring) => distToPath(x, y, ring, true))), `${id} ${x} ${y}`).toBeLessThan(6);
      });
    }
  }, 30_000);

  it("is the same whoever asks, and the file is left alone", () => {
    const course = structuredClone(loadCourse("pariz"));
    const copy = structuredClone(course);
    const smooth = shored(course);
    expect(course).toEqual(copy);
    expect(shored(course)).toBe(smooth);
    expect(shored(smooth)).toBe(smooth);
    expect(shored(copy)).toEqual(smooth);
  });

  it("is the same on a page that gets it from the worker", () => {
    for (const id of ["pariz", "rybniky", "matauri-bay", "hodkovicky"]) {
      const [worker, page] = [loadCourse(id), loadCourse(id)].map((c) => structuredClone(c));
      takeShores(page, structuredClone(shoresOf(worker)));
      expect(shored(page), id).toEqual(shored(worker));
      expect(shored(shored(page))).toBe(shored(page));
      // Whatever has not been changed is still the very same thing.
      page.areas.forEach((a, i) => expect(shored(page).areas[i] === a).toBe(shored(worker).areas[i] === worker.areas[i]));
    }
  });

  it("leaves no gap to a fairway or a beach at the bank", () => {
    const lake = pond([-60, 0, 0, 12, 60, 0, 60, 60, -60, 60]);
    for (const k of ["fairway", "sand"] as const) {
      const lawn: Area = { k, r: [[-60, 0, -60, -40, 60, -40, 60, 0, 0, 12]] };
      const [w, l] = shored(alone(lake, lawn)).areas;
      for (let x = -45; x <= 45; x += 1.5)
        for (let y = -10; y <= 20; y += 0.25) expect(inArea(x, y, w.r) || inArea(x, y, l.r), `${k} ${x} ${y}`).toBe(true);
    }
  });
});

describe("the bank", () => {
  const holes: [string, number][] = [["pariz", 15], ["matauri-bay", 7], ["st-andrews", 1], ["sotogrande", 18], ["rybniky", 3], ["hradni-prikop", 4], ["hluboka", 8]];

  it("is where the ball gets wet", () => {
    const seen = [0, 0];
    for (const [id, n] of holes) {
      const world = worldOf(id, n);
      const [x0, y0, x1, y1] = world.box;
      const random = rng(n);
      for (let i = 0; i < 40000; i++) {
        const [x, y] = [x0 + random() * (x1 - x0), y0 + random() * (y1 - y0)];
        const d = world.waterDistance(x, y);
        // Bridges and fords carry the ball over it.
        if (Math.abs(d) > 4 || Math.abs(d) < 1e-4 || world.pathDistance(x, y) < 0) continue;
        const k = world.exactSurface(x, y);
        expect(k === Surf.Water || k === Surf.Ice, `${id} ${n} at ${x} ${y}, ${d} m`).toBe(d < 0);
        seen[d < 0 ? 0 : 1]++;
      }
    }
    expect(Math.min(...seen)).toBeGreaterThan(2000);
  }, 30_000);

  it.each(holes)("is painted where the ball gets wet, %s %i", (id, n) => {
    const world = worldOf(id, n);
    const { data, w, h, x: mx, y: my } = planTerrain(world).shore;
    const random = rng(n);
    let [far, all] = [0, 0];
    for (let i = 0; i < 60000; i++) {
      const [u, v] = [random() * (w - 2), random() * (h - 2)];
      const d = world.waterDistance(mx + u, my + v);
      if (Math.abs(d) > 0.6) continue;
      const [a, b] = [Math.floor(u), Math.floor(v)];
      const at = (p: number, q: number) => 2 - data[(b + q) * w + a + p] / SHORE_SCALE;
      const [s, t] = [u - a, v - b];
      const drawn = (at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t;
      all++;
      if (Math.abs(drawn - d) > 0.2) far++;
    }
    expect(all).toBeGreaterThan(50);
    expect(far / all).toBeLessThan(0.03);
  }, 30_000);

  it("does not run through the water where two maps of it meet", () => {
    const base = loadCourse("rybniky");
    const hole = base.holes[0];
    const [x, y] = hole.line[0];
    // Two halves of one pond with a crack of a few centimetres between them.
    const halves = [pond([x - 40, y + 40, x, y + 40, x, y + 80, x - 40, y + 80]), pond([x + 0.1, y + 40, x + 40, y + 40, x + 40, y + 80, x + 0.1, y + 80])];
    const world = new HoleWorld({ ...base, areas: [...base.areas.filter((a) => a.k !== "water"), ...halves], lines: [] }, hole);
    for (let u = -10; u <= 10; u += 0.05) {
      expect(world.waterDistance(x + u, y + 60), `${u}`).toBeLessThan(-15);
      expect([Surf.Water, Surf.Ice]).toContain(world.exactSurface(x + u, y + 60));
    }
  });

  it("never takes the ground from under a tee or a flag", () => {
    for (const id of ids) {
      const mapped = loadCourse(id);
      const smooth = shored(mapped);
      const on = (c: CourseData, k: Area["k"], [x, y]: Vec2) => c.areas.some((a) => a.k === k && inArea(x, y, a.r));
      const brook = (c: CourseData, [x, y]: Vec2) => Math.min(9, ...c.lines.filter((l) => l.k === "stream").map((l) => distToPath(x, y, l.p, false) - l.w / 2));
      for (const { line, pin, n } of mapped.holes)
        for (const p of [line[0], pin]) {
          if (on(mapped, "green", p)) expect(on(smooth, "green", p), `${id} ${n}`).toBe(true);
          if (!on(mapped, "water", p)) expect(on(smooth, "water", p), `${id} ${n}`).toBe(false);
          const gap = brook(mapped, p);
          if (gap > 0) expect(brook(smooth, p), `${id} ${n}`).toBeGreaterThan(Math.min(gap, 1.5) - 0.1);
        }
    }
  }, 30_000);
});

describe("the foam around things in the water", () => {
  const rock = { x: 3, y: -2, z: 1, turn: 0.4, s: 1, edge: oval(0.8, 1.5), seed: 7 };

  it("is a thin closed band that keeps close to them", () => {
    const g = foamOf([rock], () => -2)!;
    const [pos, col] = [g.getAttribute("position"), g.getAttribute("color")];
    for (let i = 0; i < pos.count; i++) {
      const r = long(pos.getX(i) - rock.x, -pos.getZ(i) - rock.y);
      expect(r).toBeGreaterThan(0.6);
      expect(r).toBeLessThan(1.7);
    }
    // White in the middle, nothing left of it at both edges.
    expect([0, 1, 2, 3].map((k) => Math.round(col.getW(k) * 100) / 100)).toEqual([0, 0.92, 0.92, 0]);
    expect(g.getIndex()!.count).toBe((pos.count / 4) * 3 * 6);
  });

  it("ends at the bank", () => {
    expect(foamOf([rock], () => 0.5)).toBeNull();
    const half = foamOf([rock], (x) => x - rock.x)!;
    const [pos, col] = [half.getAttribute("position"), half.getAttribute("color")];
    for (let i = 0; i < pos.count; i++) if (pos.getX(i) > rock.x) expect(col.getW(i)).toBe(0);
  });
});

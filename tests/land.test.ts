import { describe, expect, it } from "vitest";
import { joinCoast, seaOf } from "../scripts/lib-land.ts";
import json from "../src/game/course/index.json" with { type: "json" };
import type { CourseSummary } from "../src/game/course/types.ts";
import { dist, distToPath, inArea, long, resample, rng, type Box, type Vec2 } from "../src/game/geom.ts";
import { pack, packCover, reliefOf, unpack, unpackCover } from "../src/game/land.ts";
import { BallSim } from "../src/game/physics.ts";
import { strike } from "../src/game/rules.ts";
import { Surf } from "../src/game/surface.ts";
import { buildTerrain } from "../src/game/terrain.ts";
import { inventedWind } from "../src/game/themes.ts";
import { CALM } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { loadCourse } from "./helpers.ts";

const real = (json as CourseSummary[]).filter((c) => !c.series);
const abroad = real.filter((c) => c.country !== "CZ").map((c) => c.id);
const BOX: Box = [-1000, -1000, 1000, 1000];
const wet = (sea: Vec2[][][], x: number, y: number) => sea.some((rings) => inArea(x, y, rings.map((r) => r.flat())));

describe("the sea", () => {
  it("lies to the right of the coastline", () => {
    // Going north has the land in the west and the sea in the east.
    const sea = seaOf([[[0, -300], [10, 0], [0, 300]]], BOX);
    expect([wet(sea, 500, 0), wet(sea, -500, 0), wet(sea, 900, 900), wet(sea, -900, -900)]).toEqual([true, false, true, false]);
    const other = seaOf([[[0, 300], [10, 0], [0, -300]]], BOX);
    expect([wet(other, 500, 0), wet(other, -500, 0)]).toEqual([false, true]);
  });

  it("puts pieces of a coastline together in any order", () => {
    const pieces: Vec2[][] = [[[0, 100], [0, 200]], [[0, -100], [0, 0]], [[0, 0], [0, 100]]];
    expect(joinCoast(pieces)).toEqual([[[0, -100], [0, 0], [0, 100], [0, 200]]]);
  });

  it("goes around islands and has a coast on both sides of a headland", () => {
    // Islands have the land on their left as well, so they run against the clock.
    const island: Vec2[] = [[400, 0], [500, 0], [500, 100], [400, 100], [400, 0]];
    const sea = seaOf([[[0, -300], [0, 300]], island], BOX);
    expect([wet(sea, 450, 50), wet(sea, 600, 50)]).toEqual([false, true]);
    const strip = seaOf([[[-100, 300], [-100, -300]], [[100, -300], [100, 300]]], BOX);
    expect([wet(strip, 0, 0), wet(strip, 500, 0), wet(strip, -500, 0)]).toEqual([false, true, true]);
  });
});

describe("the grids of heights", () => {
  it("come out of their packing as they went in", () => {
    const random = rng(5);
    const heights = Int32Array.from({ length: 40 * 30 }, (_, i) => Math.round(300 * Math.sin(i / 90) + 4000 * (random() < 0.01 ? random() - 0.5 : 0)));
    expect(Array.from(unpack(pack(heights, 40), 40))).toEqual(Array.from(heights));
    const cover = Uint8Array.from({ length: 900 }, (_, i) => (i < 400 ? 1 : Math.floor(random() * 3)));
    expect(unpackCover(packCover(cover), 900)).toEqual(cover);
  });
});

describe.each(real.map((c) => c.id))("the land of %s", (id) => {
  const course = loadCourse(id);
  const land = course.land!;

  it("was measured and says by whom", () => {
    expect(land.source).toBe(course.country === "CZ" ? "DMR 5G" : "GLO-30");
    expect(land.attribution).toMatch(course.country === "CZ" ? /ČÚZK/ : /Copernicus|COPERNICUS/);
    expect([course.relief, course.hills]).toEqual([0, undefined]);
    // Neither the highest mountain nor the sea around the courses is left out, and all of it is a number.
    const relief = reliefOf(land);
    for (let i = 0; i < 400; i++) {
      const [x, y] = [((i % 20) - 9.5) * 800, (Math.floor(i / 20) - 9.5) * 800];
      const z = relief.height(x, y) + land.alt;
      expect(z > -30 && z < 1650, `${z} m at ${x}, ${y}`).toBe(true);
    }
  });

  it("carries gentle greens, almost level tees and water that lies still", () => {
    for (const { k, z, lie, r } of course.areas) {
      if (z !== undefined || !["green", "tee", "water"].includes(k)) continue;
      const slope = long(lie![1], lie![2]);
      expect(slope, `${k} at ${r[0][0]}, ${r[0][1]}`).toBeLessThan(k === "green" ? 0.035 : k === "tee" ? 0.016 : 0.031);
    }
    // Only rivers run downhill.
    expect(course.areas.filter((a) => a.k === "water" && a.lie && a.lie[1]).length).toBeLessThan(6);
  });

  it("lets every hole begin and end on solid ground", () => {
    const sea = course.areas.filter((a) => a.k === "water" && a.z !== undefined);
    for (const h of course.holes) for (const p of [h.line[0], h.pin]) expect(sea.some((a) => inArea(p[0], p[1], a.r)), `hole ${h.n}`).toBe(false);
  });
});

describe.each(abroad)("the coast of %s", (id) => {
  const course = loadCourse(id);
  const sea = course.areas.filter((a) => a.k === "water" && a.z !== undefined);

  it("lies at the height of the sea", () => {
    if (!sea.length) return expect(id).toBe("pariz");
    for (const a of sea) expect(a.z! + course.land!.alt).toBeCloseTo(0, 1);
    // A beach below a cliff is hardly higher than that.
    for (const a of course.areas) if (a.k === "sand" && a.z !== undefined) expect(a.z + course.land!.alt).toBeCloseTo(1, 1);
    // The water next to the hole that is closest to the coast.
    const near = course.holes.flatMap((h) => h.line.flatMap((p) => sea.flatMap((a) => a.r.flatMap((r) => Array.from({ length: r.length / 2 }, (_, i) => ({ h, d: dist(p, [r[2 * i], r[2 * i + 1]]), q: [r[2 * i], r[2 * i + 1]] as Vec2 }))))));
    const { h, q } = near.reduce((a, b) => (b.d < a.d ? b : a));
    const world = new HoleWorld(course, h);
    if (!world.inside(...q)) return;
    let found = false;
    for (let a = 0; a < 64 && !found; a++) {
      const p: Vec2 = [q[0] + Math.cos(a / 10.2) * 9, q[1] + Math.sin(a / 10.2) * 9];
      if (!world.inside(...p) || !sea.some((s) => inArea(p[0], p[1], s.r)) || world.surfaceAt(...p) !== Surf.Water) continue;
      found = true;
      expect(world.height(...p)).toBeLessThan(sea[0].z! + 0.5);
    }
    expect(found).toBe(true);
  });

  it("has a wind of its own by the sea only", () => {
    // From Sotogrande the sea is only seen far away.
    expect(inventedWind(course, CALM).speed > 3).toBe(sea.length > 0 && id !== "sotogrande");
    expect(inventedWind(course, { ...CALM, speed: 8 }).speed).toBe(8);
  });
});

// Old Head, Cape Kidnappers and Kauri Cliffs are known for theirs. The real ones are up to 60, 140 and 90 m high.
it.each([["kinsale", 35], ["te-awanga", 70], ["matauri-bay", 40]] as const)("%s has high cliffs", (id, high) => {
  const course = loadCourse(id);
  const sea = course.areas.filter((a) => a.z !== undefined);
  const relief = reliefOf(course.land!);
  const tops = course.holes.flatMap((h) => resample(h.line.flat(), 20, false)).flatMap(([x, y]) => {
    const coast = Math.min(...sea.map((a) => distToPath(x, y, a.r[0], true)));
    return coast < 260 ? [relief.height(x, y) + course.land!.alt] : [];
  });
  expect(tops.length).toBeGreaterThan(3);
  expect(Math.max(...tops)).toBeGreaterThan(high);
});

describe.each([["kinsale", 12], ["malevil", 12], ["te-awanga", 16], ["karlstejn", 14], ["st-andrews", 1], ["hodkovicky", 9]] as const)("the ground of %s %i", (id, n) => {
  const course = loadCourse(id);
  const world = new HoleWorld(course, course.holes[n - 1]);

  it("never lets a ball fall through", () => {
    const [x0, y0, x1, y1] = world.box;
    const random = rng(n);
    for (let i = 0; i < 160; i++) {
      const p: Vec2 = [x0 + random() * (x1 - x0), y0 + random() * (y1 - y0)];
      if (world.surfaceAt(...p) === Surf.Water || !world.inside(...p)) continue;
      const club = (["driver", "iron7", "lw", "iron5"] as const)[i % 4];
      const sim = new BallSim(world, p, strike(world, p, Surf.Rough, club, random() * 6.283, 0.3 + random() * 0.8, random() - 0.5));
      while (!sim.done) {
        sim.step();
        expect(sim.z - world.topAt(sim.x, sim.y)).toBeGreaterThan(sim.captured ? -0.3 : -0.02);
      }
      expect(sim.time).toBeLessThan(59);
      expect(["rest", "splash", "holed"]).toContain(sim.events.at(-1)!.type);
    }
  }, 30_000);

  it("looks the way the ball rolls on it", () => {
    const terrain = buildTerrain(world);
    const off: number[] = [];
    const [x0, y0, x1, y1] = world.box;
    for (let x = x0; x < x1; x += 2.3) for (let y = y0; y < y1; y += 2.3) {
      // On the face of a cliff a hand aside is a metre up or down.
      const steep = Math.max(...[[1, 0], [0, 1], [-1, 0], [0, -1]].map(([a, b]) => Math.abs(world.height(x + a, y + b) - world.height(x, y))));
      if (world.lineDistance(x, y) < 40 && steep < 0.6) off.push(Math.abs(terrain.heightAt(x, y) - world.height(x, y)));
    }
    off.sort((a, b) => a - b);
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(0.12);
    expect(off[Math.floor(off.length * 0.995)]).toBeLessThan(0.4);
  }, 30_000);
});

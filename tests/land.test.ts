import { describe, expect, it } from "vitest";
import { joinCoast, seaLevel, seaOf } from "../scripts/lib-land.ts";
import json from "../src/game/course/index.json" with { type: "json" };
import type { CourseSummary } from "../src/game/course/types.ts";
import { dist, inArea, type Box, type Vec2 } from "../src/game/geom.ts";
import { hillAt } from "../src/game/hills.ts";
import { Surf } from "../src/game/surface.ts";
import { inventedWind } from "../src/game/themes.ts";
import { CALM } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { loadCourse } from "./helpers.ts";

const abroad = (json as CourseSummary[]).filter((c) => c.country !== "CZ").map((c) => c.id);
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

describe.each(abroad)("the land of %s", (id) => {
  const course = loadCourse(id);
  const sea = course.areas.filter((a) => a.k === "water" && a.z !== undefined);

  it("lets every hole begin and end on solid ground", () => {
    for (const h of course.holes) for (const p of [h.line[0], h.pin]) expect(sea.some((a) => inArea(p[0], p[1], a.r)), `hole ${h.n}`).toBe(false);
  });

  it("is nowhere too steep near the holes", () => {
    const { hills } = course;
    if (!hills) return expect(id).toBe("sotogrande");
    for (const { line } of course.holes)
      for (const [x, y] of line)
        for (let i = 0; i < 400; i++) {
          const [u, v] = [x + ((i % 20) - 10) * 8, y + (Math.floor(i / 20) - 10) * 8];
          const z = hillAt(hills, u, v);
          expect(Math.hypot(hillAt(hills, u + 1, v) - z, hillAt(hills, u, v + 1) - z), `${u}, ${v}`).toBeLessThan(0.75);
        }
  });

  it("falls to one level of the sea", () => {
    if (!sea.length) return expect(["sotogrande", "pariz"]).toContain(id);
    expect(new Set(sea.map((a) => a.z)).size).toBe(1);
    expect(sea[0].z).toBeLessThanOrEqual(seaLevel(course.relief, 0));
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
    expect(inventedWind(course, CALM).speed > 3).toBe(sea.length > 0);
    expect(inventedWind(course, { ...CALM, speed: 8 }).speed).toBe(8);
  });
});

import { describe, expect, it } from "vitest";
import index from "../src/game/course/index.json" with { type: "json" };
import { Surf } from "../src/game/surface.ts";
import { HoleWorld } from "../src/game/world.ts";
import { loadCourse, playHole } from "./helpers.ts";

describe.each(index)("$name", (summary) => {
  const course = loadCourse(summary.id);

  it("matches the summary", () => {
    expect(course.holes.map((h) => h.par)).toEqual(summary.pars);
    expect(course.holes.map((h) => h.n)).toEqual(course.holes.map((_, i) => i + 1));
    expect(course.attribution).toContain("OpenStreetMap");
  });

  it.each(course.holes.map((h) => [h.n, h] as const))("hole %i can be played", (_, hole) => {
    const world = new HoleWorld(course, hole);
    expect(world.surfaceAt(...hole.line[0])).toBe(Surf.Tee);
    expect(world.surfaceAt(...hole.pin)).toBe(Surf.Green);
    expect(world.isOut(...hole.line[0])).toBe(false);
    expect(world.isOut(...hole.pin)).toBe(false);
    const runs = [1, 2, 3, 4, 5].map((seed) => playHole(world, seed * 31 + hole.n));
    const avg = runs.reduce((s, r) => s + r.strokes, 0) / runs.length;
    if (process.env.VERBOSE) console.log(`${course.id} ${hole.n} par ${hole.par}: ${avg.toFixed(1)}  ${runs[0].log.join(" | ")}`);
    expect(avg, runs[0].log.join("\n")).toBeLessThan(hole.par + 2.2);
  });
});

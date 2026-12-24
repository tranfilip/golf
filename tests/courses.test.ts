import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import json from "../src/game/course/index.json" with { type: "json" };
import type { CourseSummary } from "../src/game/course/types.ts";
import { loadCourse } from "./helpers.ts";

const index = json as CourseSummary[];
const names = (dir: string, ext: string) =>
  readdirSync(new URL(dir, import.meta.url)).filter((f) => f.endsWith(ext)).map((f) => f.replace(ext, "")).sort();

describe.each(index)("$name", (summary) => {
  const course = loadCourse(summary.id);

  it("matches the summary", () => {
    expect(course.holes.map((h) => h.par)).toEqual(summary.pars);
    expect(course.holes.map((h) => h.n)).toEqual(course.holes.map((_, i) => i + 1));
    expect(summary.pars).toHaveLength(summary.holes);
    expect(summary.pars.reduce((s, p) => s + p, 0)).toBe(summary.par);
    // Nobody else has drawn what the game has made up.
    expect(course.attribution.includes("OpenStreetMap")).toBe(!summary.series);
  });

  it("says which holes are estimated", () => {
    expect(course.layout).toBe(summary.series ? "fiction" : course.estimated.length ? "estimated" : "osm");
    expect(course.estimated.every((n) => n >= 1 && n <= course.holes.length)).toBe(true);
  });

  it("has a picture for its card", () => {
    expect(existsSync(new URL(`../public/img/${summary.id}.webp`, import.meta.url))).toBe(true);
  });
});

describe("the list of courses", () => {
  it("holds every config and nothing else", () => {
    const ids = index.map((c) => c.id).sort();
    expect(new Set(ids).size).toBe(ids.length);
    expect(index.filter((c) => !c.series).map((c) => c.id).sort()).toEqual(names("../data/config", ".json"));
    expect(ids).toEqual(names("../public/courses", ".json"));
  });

  it("keeps the courses of one region together", () => {
    const regions = index.map((c) => c.region);
    expect(regions.every(Boolean)).toBe(true);
    expect(regions.filter((r, i) => r !== regions[i - 1])).toHaveLength(new Set(regions).size);
  });
});

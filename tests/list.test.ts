import { describe, expect, it } from "vitest";
import index from "../src/game/course/index.json" with { type: "json" };
import { findCourses, groupByRegion } from "../src/lib/courses.ts";

const found = (query: string) => findCourses(index, query).map((c) => c.id).sort();

describe("the list on the home page", () => {
  it("finds a course by its name or town, with or without accents", () => {
    expect(found("Čeladná")).toEqual(["celadna", "celadna-new"]);
    expect(found("  celadna  OLD ")).toEqual(["celadna"]);
    expect(found("vysoky ujezd")).toEqual(["albatross"]);
    expect(found("praha")).toEqual(["hodkovicky", "hostivar"]);
    expect(found("augusta")).toEqual([]);
    expect(found(" ")).toHaveLength(index.length);
  });

  it("shows every course once, under its region", () => {
    const groups = groupByRegion(index);
    expect(groups[0].region).toBe("Praha");
    expect(groups.flatMap((g) => g.courses)).toHaveLength(index.length);
    for (const g of groups) expect(g.courses.every((c) => c.region === g.region)).toBe(true);
  });
});

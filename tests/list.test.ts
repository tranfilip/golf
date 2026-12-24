import { describe, expect, it } from "vitest";
import json from "../src/game/course/index.json" with { type: "json" };
import type { CourseSummary } from "../src/game/course/types.ts";
import { countriesOf, countryName, findCourses, NO_FILTER, regionsOf, seriesOf } from "../src/lib/courses.ts";

const index = json as CourseSummary[];
const real = index.filter((c) => !c.series);

const found = (query: string) => findCourses(index, { ...NO_FILTER, query }).map((c) => c.id).sort();

describe("the courses on the home page", () => {
  it("are found by their name, town or country, with or without accents", () => {
    expect(found("Čeladná")).toEqual(["celadna", "celadna-new"]);
    expect(found("  celadna  OLD ")).toEqual(["celadna"]);
    expect(found("vysoky ujezd")).toEqual(["albatross"]);
    expect(found("praha")).toEqual(["black-bridge", "hodkovicky", "hostivar", "zbraslav"]);
    expect(found("augusta")).toEqual([]);
    expect(found(" ")).toHaveLength(index.length);
    for (const country of ["česko", "Cesko", "czechia"]) expect(found(country)).toHaveLength(index.length);
    expect(found("cesko praha")).toEqual(["black-bridge", "hodkovicky", "hostivar", "zbraslav"]);
  });

  it("are filtered by country and region, together with the search", () => {
    const cz = findCourses(index, { ...NO_FILTER, country: "CZ" });
    expect(cz).toEqual(real);
    const regions = regionsOf(index, "CZ");
    expect(regions[0]).toBe("Praha");
    expect(regions.flatMap((region) => findCourses(index, { ...NO_FILTER, country: "CZ", region }))).toEqual(cz);
    expect(findCourses(index, { ...NO_FILTER, query: "hostivar", country: "CZ", region: "Praha" }).map((c) => c.id)).toEqual(["hostivar"]);
    expect(findCourses(index, { ...NO_FILTER, query: "hostivar", country: "CZ", region: "Jihočeský kraj" })).toEqual([]);
  });

  it("of the series that the game has made up have a filter of their own", () => {
    expect(seriesOf(index)).toEqual(["originals"]);
    const originals = findCourses(index, { ...NO_FILTER, series: "originals" });
    expect(originals.map((c) => c.id)).toEqual(["skalni-mesto", "rybniky", "vinice", "krkonose-v-zime", "halda", "hradni-prikop"]);
    expect(originals.every((c) => c.holes === 9)).toBe(true);
    expect(findCourses(index, { ...NO_FILTER, series: "originals", query: "halda" }).map((c) => c.id)).toEqual(["halda"]);
    // They are found by their names among all the others, but they do not lie in any region.
    expect(found("vinice")).toContain("vinice");
    expect(regionsOf(index, "CZ")).not.toContain("Golfingers Originals");
    expect(regionsOf(index, "CZ")).toEqual([...new Set(real.map((c) => c.region))]);
  });

  it("may lie in any country without anything being written down for it", () => {
    const course = (name: string, country: string, region: string) => ({ name, city: "", country, region });
    const some = [course("A", "CZ", "Praha"), course("B", "AT", "Tirol"), course("C", "AT", "Wien"), course("D", "AT", "Tirol")];
    expect(countriesOf(some)).toEqual(["CZ", "AT"]);
    expect(regionsOf(some, "AT")).toEqual(["Tirol", "Wien"]);
    expect([countryName("CZ", "cs"), countryName("CZ", "en"), countryName("AT", "cs")]).toEqual(["Česko", "Czechia", "Rakousko"]);
    expect(findCourses(some, { ...NO_FILTER, query: "rakousko" }).map((c) => c.name)).toEqual(["B", "C", "D"]);
  });
});

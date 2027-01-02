import { describe, expect, it } from "vitest";
import json from "../src/game/course/index.json" with { type: "json" };
import type { CourseSummary } from "../src/game/course/types.ts";
import { pageTitle } from "../src/lib/meta.ts";
import { countriesOf, countryName, findCourses, NO_FILTER, placeName, regionsOf, seriesOf, titleOf, whereOf } from "../src/lib/courses.ts";

const index = json as CourseSummary[];
const czech = index.filter((c) => !c.series && c.country === "CZ");
const abroad = index.filter((c) => c.country && c.country !== "CZ");
/** A made up place does not have to lie in any country. */
const nowhere = index.filter((c) => !c.country);

const found = (query: string) => findCourses(index, { ...NO_FILTER, query }).map((c) => c.id).sort();

describe("the courses on the home page", () => {
  it("are found by their name, town or country, with or without accents", () => {
    expect(found("Čeladná")).toEqual(["celadna", "celadna-new"]);
    expect(found("  celadna  OLD ")).toEqual(["celadna"]);
    expect(found("vysoky ujezd")).toEqual(["albatross"]);
    expect(found("praha")).toEqual(["black-bridge", "hodkovicky", "hostivar", "zbraslav"]);
    expect(found("augusta")).toEqual([]);
    expect(found(" ")).toHaveLength(index.length);
    for (const country of ["česko", "Cesko", "czechia"]) expect(found(country)).toHaveLength(index.length - abroad.length - nowhere.length);
    expect(found("cesko praha")).toEqual(["black-bridge", "hodkovicky", "hostivar", "zbraslav"]);
  });

  it("are found by their region in both languages, and the made up ones by the name of their series", () => {
    const inside = (region: string) => index.filter((c) => c.region === region).map((c) => c.id).sort();
    for (const query of ["Středočeský kraj", "stredocesky", "central bohemia"]) expect(found(query), query).toEqual(inside("Středočeský kraj"));
    expect(found("county cork")).toEqual(["kinsale"]);
    expect(found("andalusie")).toEqual(["sotogrande"]);
    for (const query of ["Originals", "golfingers originals"]) expect(found(query), query).toEqual(index.filter((c) => c.series).map((c) => c.id).sort());
  });

  it("have English names in the English game if the game has made them up", () => {
    const made = index.filter((c) => c.series);
    expect(made.map((c) => titleOf(c, "en"))).toEqual(["Rock City", "The Ponds", "The Vineyards", "Giant Mountains in Winter", "The Slag Heap", "Castle Moat", "Volcano", "Sky Islands"]);
    expect(made.map((c) => titleOf(c, "cs"))).toEqual(made.map((c) => c.name));
    expect(found("vineyards")).toEqual(["vinice"]);
  });

  it("are filtered by country and region, together with the search", () => {
    const cz = findCourses(index, { ...NO_FILTER, country: "CZ" });
    expect(cz).toEqual(czech);
    const regions = regionsOf(index, "CZ");
    expect(regions[0]).toBe("Praha");
    expect(regions.flatMap((region) => findCourses(index, { ...NO_FILTER, country: "CZ", region }))).toEqual(cz);
    expect(findCourses(index, { ...NO_FILTER, query: "hostivar", country: "CZ", region: "Praha" }).map((c) => c.id)).toEqual(["hostivar"]);
    expect(findCourses(index, { ...NO_FILTER, query: "hostivar", country: "CZ", region: "Jihočeský kraj" })).toEqual([]);
  });

  it("of the series that the game has made up have a filter of their own", () => {
    expect(seriesOf(index)).toEqual(["originals"]);
    const originals = findCourses(index, { ...NO_FILTER, series: "originals" });
    expect(originals.map((c) => c.id)).toEqual(["skalni-mesto", "rybniky", "vinice", "krkonose-v-zime", "halda", "hradni-prikop", "sopka", "nebeske-ostrovy"]);
    expect(originals.every((c) => c.holes === 9)).toBe(true);
    expect(findCourses(index, { ...NO_FILTER, series: "originals", query: "halda" }).map((c) => c.id)).toEqual(["halda"]);
    // They are found by their names among all the others, but they do not lie in any region.
    expect(found("vinice")).toContain("vinice");
    expect(regionsOf(index, "CZ")).not.toContain("Golfingers Originals");
    expect(regionsOf(index, "CZ")).toEqual([...new Set(czech.map((c) => c.region))]);
  });

  it("have a filter for every country and for the regions in it", () => {
    expect(countriesOf(index)).toEqual(["CZ", "GB-SCT", "GB-NIR", "IE", "ES", "NZ", "US", "FR"]);
    expect(countriesOf(index).map((c) => countryName(c, "cs"))).toEqual(["Česko", "Skotsko", "Severní Irsko", "Irsko", "Španělsko", "Nový Zéland", "USA", "Francie"]);
    expect(countriesOf(index).map((c) => countryName(c, "en"))).toEqual(["Czechia", "Scotland", "Northern Ireland", "Ireland", "Spain", "New Zealand", "USA", "France"]);
    for (const c of index) expect([c.country ?? c.series, c.region].every(Boolean), c.id).toBe(true);
    const inside = (country: string) => findCourses(index, { ...NO_FILTER, country }).map((c) => c.id).sort();
    expect(inside("GB-SCT")).toEqual(["carnoustie", "st-andrews"]);
    expect(inside("GB-NIR")).toEqual(["newcastle"]);
    expect(inside("IE")).toEqual(["ballybunion", "kinsale"]);
    expect(regionsOf(index, "GB-SCT").sort()).toEqual(["Angus", "Fife"]);
    expect(regionsOf(index, "IE").sort()).toEqual(["County Cork", "County Kerry"]);
    expect(regionsOf(index, "NZ").sort()).toEqual(["Hawke's Bay", "Northland"]);
  });

  it("abroad go by the place and the country, never by the name of a club", () => {
    expect(abroad.map((c) => titleOf(c, "cs")).sort()).toEqual([
      "Ballybunion, Irsko", "Bandon, USA", "Carnoustie, Skotsko", "Kinsale, Irsko", "Matauri Bay, Nový Zéland",
      "Newcastle, Severní Irsko", "Paříž, Francie", "Sotogrande, Španělsko", "St Andrews, Skotsko", "Te Awanga, Nový Zéland",
    ]);
    const paris = index.find((c) => c.id === "pariz")!;
    expect([titleOf(paris, "en"), whereOf(paris, "en")]).toEqual(["Paris, France", "Île-de-France"]);
    // The Czech ones keep the names that they have always had.
    const hostivar = index.find((c) => c.id === "hostivar")!;
    expect([titleOf(hostivar, "cs"), whereOf(hostivar, "cs")]).toEqual([hostivar.name, "Praha, Česko"]);
    expect(czech.every((c) => titleOf(c, "cs") === c.name)).toBe(true);
    // Trademarks of clubs and hotels are nowhere to be found.
    for (const c of abroad) expect(JSON.stringify(c), c.id).not.toMatch(/old course|old head|royal|links|valderrama|kidnappers|kauri|dunes|national|golf/i);
  });

  it("abroad are found in both languages", () => {
    expect(found("skotsko")).toEqual(["carnoustie", "st-andrews"]);
    expect(found("scotland")).toEqual(["carnoustie", "st-andrews"]);
    expect(found("st andrews, skotsko")).toEqual(["st-andrews"]);
    expect(found("paris")).toEqual(["pariz"]);
    expect(found("novy zeland")).toEqual(["matauri-bay", "te-awanga"]);
    expect(found("usa")).toEqual(["bandon"]);
  });

  it("lie in places that have English names in the English game", () => {
    const where = (id: string) => whereOf(index.find((c) => c.id === id)!, "en");
    expect(where("hostivar")).toBe("Prague, Czechia");
    expect(["skalni-mesto", "rybniky", "vinice", "krkonose-v-zime", "halda", "hradni-prikop"].map(where)).toEqual([
      "Sandstone rocks, Czechia", "South Bohemia, Czechia", "South Moravia, Czechia", "Giant Mountains, Czechia", "Ostrava Region, Czechia", "Castle ruins, Czechia",
    ]);
    // No Czech region keeps its Czech name, and in Czech nothing changes.
    const regions = regionsOf(index, "CZ");
    for (const r of regions) expect(placeName(r, "en"), r).not.toMatch(/kraj|Praha/);
    expect(regions.map((r) => placeName(r, "cs"))).toEqual(regions);
    expect(found("prague")).toEqual(expect.arrayContaining(["black-bridge", "hodkovicky", "hostivar", "zbraslav"]));
  });

  it("may lie in no country at all if the game has made them up, then only the place is named", () => {
    expect(nowhere.map((c) => c.id)).toEqual(["sopka", "nebeske-ostrovy"]);
    const [volcano, islands] = nowhere;
    expect("country" in volcano).toBe(false);
    expect([titleOf(volcano, "cs"), whereOf(volcano, "cs")]).toEqual(["Sopka", "Sopečný ostrov"]);
    expect([titleOf(volcano, "en"), whereOf(volcano, "en")]).toEqual(["Volcano", "Volcanic island"]);
    for (const query of ["sopka", "volcano", "volcanic island", "sopecny ostrov"]) expect(found(query), query).toEqual(["sopka"]);
    expect([titleOf(islands, "cs"), whereOf(islands, "cs")]).toEqual(["Nebeské ostrovy", "Nad mraky"]);
    expect([titleOf(islands, "en"), whereOf(islands, "en")]).toEqual(["Sky Islands", "Above the clouds"]);
    for (const query of ["sky islands", "nebeske ostrovy", "above the clouds", "nad mraky"]) expect(found(query), query).toEqual(["nebeske-ostrovy"]);
    for (const lang of ["cs", "en"] as const) for (const c of nowhere) expect(pageTitle(lang, c)).not.toMatch(/undefined|Česko|Czechia/);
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

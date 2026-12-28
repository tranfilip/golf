/** The pictures of the courses on the home page: from where they are taken, and what is seen from there. */
import { describe, expect, it } from "vitest";
import json from "../src/game/course/index.json" with { type: "json" };
import { gapTo } from "../src/game/solids.ts";
import { HoleWorld } from "../src/game/world.ts";
import { CARD, CUTS } from "../src/lib/pictures.ts";
import { ALBUM, viewFor, type Kind } from "../src/scene/album.ts";
import { blocks, look, viewOf } from "../src/scene/shots.ts";
import { loadCourse } from "./helpers.ts";
import { ALL } from "./sample.ts";

const ids = json.map((c) => c.id);
const PAGES: [Kind, readonly [number, number]][] = [["tall", CUTS.tall.page], ["low", CUTS.low.page], ["wide", CUTS.wide.page], ["card", CARD.page]];
/** With woods, a castle and rocks, and one without a single tree. */
const SOME = ["greensgate", "karlstejn", "st-andrews", "skalni-mesto"];

it("has a view of every course and of no others", () => {
  expect(Object.keys(ALBUM).sort()).toEqual([...ids].sort());
});

it.each(ids)("looks at holes that %s has", (id) => {
  const { holes } = json.find((c) => c.id === id)!;
  for (const [kind, page] of PAGES) expect(viewFor(id, kind, page).hole).toBeLessThanOrEqual(holes);
});

describe.each(ALL ? ids : SOME)("the pictures of %s", (id) => {
  const course = loadCourse(id);

  it.each(PAGES)("%s: nothing hides the green, and the camera stands neither in the ground nor in a house", (kind, page) => {
    const { hole, stand, lens } = viewFor(id, kind, page);
    const world = new HoleWorld(course, course.holes[hole - 1]);
    const view = viewOf(world, stand);
    const { eye } = view;
    expect(eye.z).toBeGreaterThan(world.height(eye.x, eye.y) + 4.9);
    expect(world.things.some(({ solid, z }) => gapTo(solid, eye.x, eye.y) < 0 && eye.z < z + solid.to)).toBe(false);
    const seen = look(world, view, lens);
    expect(seen.clear).toBe(true);
    // Neither a wall right in front of the lens nor a picture that is mostly sky or roofs.
    expect(seen.close).toBeLessThan(0.04);
    expect(seen.house).toBeLessThan(0.4);
    expect(seen.sky).toBeLessThan(0.4);
    // What has to go would leave a gap in the woods.
    expect(seen.blocked).toBeLessThan(6);
  });
});

describe("trees in the way", () => {
  const view = { eye: { x: 0, y: 0, z: 12 }, at: { x: 60, y: 0, z: 0 } };
  const oak = (x: number, y: number) => ({ x, y, z: 0, s: 1, look: "oak" }) as const;

  it("the ones between the camera and the green and right in front of the lens are left out", () => {
    expect(blocks(oak(40, 1), view)).toBe(true);
    expect(blocks({ ...oak(1, 0), z: 5 }, view)).toBe(true);
  });
  it("those beside, below and behind it stay", () => {
    expect(blocks(oak(40, 8), view)).toBe(false);
    expect(blocks(oak(8, 0), view)).toBe(false);
    expect(blocks(oak(70, 0), view)).toBe(false);
    expect(blocks(oak(-10, 0), view)).toBe(false);
  });
});

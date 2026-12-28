/** The camera that takes the pictures behind the home page. */
import { describe, expect, it } from "vitest";
import { gapTo } from "../src/game/solids.ts";
import { HoleWorld } from "../src/game/world.ts";
import { blocks, glide, newView, type View } from "../src/scene/overflight.ts";
import { loadCourse } from "./helpers.ts";

/** Pitch and shape of the picture on a desktop and on a phone held upright. */
const SCREENS = [[0.14, 1.6], [0.27, 0.46]] as const;

const inHouse = (world: HoleWorld, v: View) =>
  world.things.some(({ solid, z }) => gapTo(solid, v.x, v.y) < 0 && v.z > z + solid.from && v.z < z + solid.to);

// The first holes with a clubhouse or other houses close to the tee.
describe.each(["hostivar", "karlovy-vary", "karlstejn", "greensgate-akademie", "panorama"])("over the first hole of %s", (id) => {
  const course = loadCourse(id);
  const world = new HoleWorld(course, course.holes[0]);
  const at = { x: 0, y: 0, z: 0 };

  it.each(SCREENS)("it never flies through the ground or a house, pitch %f and aspect %f", (pitch, aspect) => {
    for (let t = 0; t < 64; t += 0.25) {
      const view = glide(newView(), at, world, t, pitch, aspect);
      expect(view.z).toBeGreaterThan(world.height(view.x, view.y) + 4.9);
      expect(inHouse(world, view)).toBe(false);
      // The horizon stays where the page expects it.
      expect(view.pitch).toBeCloseTo(pitch, 5);
    }
  });
});

describe("trees in the way", () => {
  const [eye, at] = [{ x: 0, y: 0, z: 12 }, { x: 60, y: 0, z: 0 }];
  const oak = (x: number, y: number) => ({ x, y, z: 0, kind: 1, s: 1, look: "oak" }) as const;

  it("the ones between the camera and the tee and right in front of the lens are left out", () => {
    expect(blocks(oak(40, 1), eye, at)).toBe(true);
    expect(blocks({ ...oak(1, 0), z: 5 }, eye, at)).toBe(true);
  });
  it("those beside, below and behind it stay", () => {
    expect(blocks(oak(40, 8), eye, at)).toBe(false);
    expect(blocks(oak(8, 0), eye, at)).toBe(false);
    expect(blocks(oak(70, 0), eye, at)).toBe(false);
    expect(blocks(oak(-10, 0), eye, at)).toBe(false);
  });
});

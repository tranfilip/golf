/** The camera of the home page on its way over a hole. */
import { describe, expect, it } from "vitest";
import { gapTo } from "../src/game/solids.ts";
import { HoleWorld } from "../src/game/world.ts";
import { climb, copyView, dive, DOWN, glide, newView, skyPitch, type View } from "../src/scene/overflight.ts";
import { loadCourse } from "./helpers.ts";

const RAD = Math.PI / 180;
/** Pitch and shape of the picture on a desktop and on a phone held upright. */
const SCREENS = [[0.14, 1.6], [0.27, 0.46]] as const;
const SKY = skyPitch(60, 0.6);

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

  it.each(SCREENS)("it comes down from the sky without touching anything, pitch %f and aspect %f", (pitch, aspect) => {
    const view = newView();
    for (let k = 0; k <= 1; k += 0.02) {
      const rest = glide(newView(), at, world, k * DOWN, pitch, aspect);
      dive(view, rest, world, SKY, k);
      expect(view.z).toBeGreaterThan(world.height(view.x, view.y) + 4.9);
      expect(inHouse(world, view)).toBe(false);
    }
    const rest = glide(newView(), at, world, DOWN, pitch, aspect);
    dive(view, rest, world, SKY, 1);
    for (const part of ["x", "y", "z", "yaw", "pitch"] as const) expect(view[part]).toBeCloseTo(rest[part], 6);
  });
});

it("ends its climb with nothing but sky in the picture", () => {
  const from = { x: 5, y: -3, z: 12, yaw: 0.4, pitch: 0.2 };
  expect(climb(newView(), from, SKY, 0)).toEqual(copyView(newView(), from));
  const top = climb(newView(), from, SKY, 1);
  // The lowest ray of the picture still points well above the horizon.
  const lowest = -top.pitch - Math.atan(2 * 0.6 * Math.tan(30 * RAD));
  expect(lowest).toBeGreaterThan(15 * RAD);
  expect(top.z).toBeGreaterThan(from.z + 50);
});

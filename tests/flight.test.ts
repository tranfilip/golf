/** How far and in what shape a hook and a slice fly. North is where the player aims, so right is a positive x. */
import { describe, expect, it } from "vitest";
import type { CourseData } from "../src/game/course/types.ts";
import { CLUBS, type ClubId } from "../src/game/clubs.ts";
import { BallSim } from "../src/game/physics.ts";
import { NO_LUCK, strike } from "../src/game/rules.ts";
import { PERFECT, sidespin, WIDE } from "../src/game/stroke.ts";
import { Surf } from "../src/game/surface.ts";
import { CALM, type Wind } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { fovFor, flightPose, newPose } from "../src/scene/pose.ts";
import { eyeOf } from "../src/scene/sight.ts";

const NORTH = Math.PI / 2;
const field = [-300, -60, 300, -60, 300, 500, -300, 500];
/** One level fairway, so that nothing but the stroke decides where the ball goes. */
const plain: CourseData = {
  format: 1, id: "plain", name: "", city: "", region: "", layout: "osm", estimated: [], origin: [0, 0], attribution: "", source: "", relief: 0,
  outline: [field],
  areas: [{ k: "fairway", r: [field] }, { k: "green", r: [[-9, 471, 9, 471, 9, 489, -9, 489]] }],
  lines: [], trees: [], buildings: [],
  holes: [{ n: 1, par: 5, line: [[0, 0], [0, 480]], pin: [0, 480], length: 480 }],
};
const world = new HoleWorld(plain, plain.holes[0]);
// Every hole gets a path for the cart, and a ball jumps off a path anywhere.
const { surfaceAt } = world;
world.surfaceAt = (x, y) => {
  const surface = surfaceAt.call(world, x, y);
  return surface === Surf.Path ? Surf.Fairway : surface;
};

type Spot = { x: number; y: number; z: number };
/** `sway` as on the bar: 1 is the far left end, a hook. */
function shot(club: ClubId, sway: number, wind: Wind = CALM, power = 1) {
  const sim = new BallSim(world, [0, 0], strike(world, [0, 0], Surf.Tee, club, NORTH, power, sway, NO_LUCK), { obstacles: false, wind });
  const way: Spot[] = [];
  while (!sim.done) {
    if (!sim.landed) way.push({ x: sim.x, y: sim.y, z: sim.z });
    sim.step();
  }
  const top = way.reduce((a, b, i) => (b.z > way[a].z ? i : a), 0);
  return { way, top, land: sim.landed![0], rest: sim.x, end: sim.y, carry: sim.landed![1] };
}

/** Metres to the side where the ball comes to rest: a slight miss and the largest one before the wide band. */
const EXPECTED: [ClubId, { slight: [number, number]; largest: [number, number] }][] = [
  ["driver", { slight: [7, 14], largest: [30, 40] }],
  ["iron7", { slight: [3, 6], largest: [12, 18] }],
  ["pw", { slight: [1.2, 3], largest: [5, 8] }],
];
const SLIGHT = 0.2;

describe.each(EXPECTED)("the flight of a shot with the %s", (club, { slight, largest }) => {
  it("is straight when the needle stops on the line", () => {
    for (const sway of [0, PERFECT, -PERFECT]) {
      const s = shot(club, sway);
      expect(Math.max(...s.way.map((p) => Math.abs(p.x)))).toBeLessThan(0.05);
      expect(Math.abs(s.rest)).toBeLessThan(0.2);
    }
  });
  it.each([["slice", 1], ["hook", -1]] as const)("bends to its side with a %s, a little or a lot", (_, side) => {
    const [little, most] = [-side * SLIGHT, -side * WIDE].map((sway) => side * shot(club, sway).rest);
    expect(little).toBeGreaterThan(slight[0]);
    expect(little).toBeLessThan(slight[1]);
    expect(most).toBeGreaterThan(largest[0]);
    expect(most).toBeLessThan(largest[1]);
  });
  it("is the same to both sides", () => {
    for (const sway of [SLIGHT, 0.45, WIDE, 1]) expect(shot(club, sway).rest).toBeCloseTo(-shot(club, -sway).rest, 3);
  });
  it("sets off to the other side a little and turns most of all on the way down", () => {
    const { way, top, land } = shot(club, -WIDE);
    const out = Math.min(...way.map((p) => p.x));
    expect(out).toBeLessThan(-0.2);
    expect(out).toBeGreaterThan(-3);
    // At its highest point it is still close to the line.
    expect(Math.abs(way[top].x)).toBeLessThan(land * 0.2);
    // Each part of the way turns more than the one before.
    const heading = (i: number) => Math.atan2(way[i].x - way[i - 1].x, way[i].y - way[i - 1].y);
    const at = [1, 2, 3, 4, 5].map((n) => heading(Math.max(1, Math.round(((way.length - 1) * (n - 1)) / 4))));
    const turns = at.slice(1).map((a, i) => a - at[i]);
    expect(turns).toEqual([...turns].sort((a, b) => a - b));
  });
  it("goes on to the same side after it has come down", () => {
    const { land, rest } = shot(club, -WIDE);
    expect(rest).toBeGreaterThan(land + 1);
    const other = shot(club, WIDE);
    expect(other.rest).toBeLessThan(other.land - 1);
  });
  it("adds up with the wind", () => {
    const fromRight: Wind = { speed: 5, to: Math.PI };
    const fromLeft: Wind = { speed: 5, to: 0 };
    const [hook, slice] = [shot(club, 0.5).land, shot(club, -0.5).land];
    expect(shot(club, 0.5, fromRight).land).toBeLessThan(hook - 1);
    expect(shot(club, -0.5, fromRight).land).toBeLessThan(slice - 1);
    expect(shot(club, 0.5, fromLeft).land).toBeGreaterThan(hook + 1);
    expect(shot(club, -0.5, fromLeft).land).toBeGreaterThan(slice + 1);
  });
});

describe("a hook or a slice", () => {
  it("grows evenly with the distance from the line, and faster in the wide band", () => {
    for (const { id } of CLUBS.slice(0, -1)) {
      const at = Array.from({ length: 49 }, (_, i) => shot(id, -(PERFECT + ((1 - PERFECT) * i) / 48)).land);
      const steps = at.slice(1).map((x, i) => x - at[i]);
      expect(Math.min(...steps), id).toBeGreaterThan(0);
      expect(Math.max(...steps), id).toBeLessThan(at[48] / 12);
      expect(at[48], id).toBeGreaterThan(shot(id, -WIDE).land * 1.8);
    }
    expect(sidespin(WIDE + 1e-6)).toBeCloseTo(sidespin(WIDE), 4);
  });
  it("bends less the shorter the club is", () => {
    const list = CLUBS.slice(0, -1).map((c) => shot(c.id, -WIDE).rest);
    expect(list).toEqual([...list].sort((a, b) => b - a));
  });
  it("never flies back to the player, however bad the stroke is", () => {
    for (const { id } of CLUBS.slice(0, -1)) {
      const { way, carry } = shot(id, -1, CALM, 1.2);
      expect(carry, id).toBeGreaterThan(Math.max(...way.map((p) => p.y)) * 0.9);
    }
  });
});

describe("the camera behind a flying ball", () => {
  it.each([["a phone", 390 / 844], ["a wide screen", 16 / 9]])("keeps it in the picture of %s and shows the bend", (_, aspect) => {
    const half = Math.tan((fovFor(aspect) * Math.PI) / 360);
    for (const club of ["driver", "iron7", "pw"] as const)
      for (const sway of [-1, -WIDE, 0, WIDE, 1]) {
        const { way, land } = shot(club, sway);
        for (const p of way.slice(way.length >> 2)) {
          const pose = flightPose(newPose(), { ...p, ground: 0 }, [0, 0], NORTH, aspect, 0);
          const eye = eyeOf({ x: 0, y: 0, z: 0 }, pose);
          // From above and from behind.
          expect(eye.z).toBeGreaterThan(p.z * 0.5);
          expect(eye.y).toBeLessThan(p.y);
          const [dy, dz] = [p.y - eye.y, p.z - eye.z];
          const deep = dy * Math.cos(pose.pitch) - dz * Math.sin(pose.pitch);
          const [right, up] = [(p.x - eye.x) / deep / half / aspect, (dy * Math.sin(pose.pitch) + dz * Math.cos(pose.pitch)) / deep / half];
          expect(Math.abs(right)).toBeLessThan(0.7);
          expect(up).toBeGreaterThan(0);
          expect(up).toBeLessThan(0.6);
        }
        const pose = flightPose(newPose(), { ...way[way.length - 1], ground: 0 }, [0, 0], NORTH, aspect, 0);
        // The camera goes along to the side only half of the way.
        if (Math.abs(sway) === WIDE) expect(Math.abs(land - pose.x)).toBeGreaterThan(Math.abs(land) * 0.3);
      }
  });
});

/** First cut, rough and tall grass: where they grow, what they cost, and that the picture shows what the ball feels. */
import { describe, expect, it } from "vitest";
import { clubById, CLUBS, isPutter } from "../src/game/clubs.ts";
import { grassMap, lawnOf, MOWN, PLOT, ROOM_SCALE, TALL, TALL_SCALE } from "../src/game/lawn.ts";
import { planTerrain, terrainOf } from "../src/game/terrain.ts";
import { BallSim } from "../src/game/physics.ts";
import { reachOf } from "../src/game/reach.ts";
import { advise, strike, targetPower } from "../src/game/rules.ts";
import { rhythmOf } from "../src/game/stroke.ts";
import { APRON, FIRST_CUT, isOpen, Surf, type SurfId } from "../src/game/surface.ts";
import { handfulOf, levelOf, nestOf, squareOf } from "../src/scene/blades.ts";
import { bladesOf, closesOver, isHidden, sinkOf } from "../src/scene/lie.ts";
import { DETAIL } from "../src/scene/quality.ts";
import { dist, type Vec2 } from "../src/game/geom.ts";
import { worldOf } from "./helpers.ts";

const HOLES = [["newcastle", 12], ["albatross", 12], ["hodkovicky", 9], ["krkonose-v-zime", 3]] as const;

describe.each(HOLES)("the grass of %s %i", (id, n) => {
  const world = worldOf(id, n);
  const [x0, y0, x1, y1] = world.view;
  const spots = Array.from({ length: 9000 }, (_, i) => [x0 + ((i * 0.7548776662) % 1) * (x1 - x0), y0 + ((i * 0.569840291) % 1) * (y1 - y0)] as const);

  it("has a narrow first cut along the fairways and around the greens, and rough behind it", () => {
    let seen = 0;
    for (const [x, y] of spots) {
      const k = world.surfaceAt(x, y);
      if (k !== Surf.Semi && !isOpen(k)) continue;
      const off = Math.min(world.distanceTo("fairway", x, y) - FIRST_CUT, world.distanceTo("green", x, y) - APRON - FIRST_CUT);
      if (Math.abs(off) < 0.05) continue;
      expect(k === Surf.Semi, `${x}, ${y}`).toBe(off < 0);
      if (off < 0) seen++;
    }
    expect(seen).toBeGreaterThan(20);
  });
  it("is tall only away from everything that is played on", () => {
    let tall = 0;
    for (const [x, y] of spots) {
      if (world.surfaceAt(x, y) !== Surf.Tall) continue;
      tall++;
      expect(world.distanceTo("fairway", x, y)).toBeGreaterThan(2.5);
      expect(world.distanceTo("green", x, y)).toBeGreaterThan(4);
    }
    expect(tall).toBeGreaterThan(50);
  });
  it("has the height in the middle of each square on the map", () => {
    const terrain = terrainOf(world, planTerrain(world));
    const { x, y, w, h } = terrain.shore;
    const { heights, low, unit, across, plots } = lawnOf(terrain, grassMap(world, terrain.shore));
    // The shader works out for itself how many there are in a row, see `handfulOf`.
    expect(across).toBe(Math.floor((w + PLOT - 1) / PLOT));
    expect(plots.length).toBeLessThan(65536);
    let seen = 0;
    for (let j = PLOT / 2; j < h; j += PLOT)
      for (let i = PLOT / 2; i < w; i += PLOT) {
        // At the rim of the map the ground ends somewhere.
        if (!plots[Math.floor(j / PLOT) * across + Math.floor(i / PLOT)] || !world.inside(x + i, y + j)) continue;
        seen++;
        const at = 2 * (j * w + i);
        const off = Math.abs(low + (heights[at] * 256 + heights[at + 1]) * unit - terrain.heightAt(x + i, y + j));
        if (off > 0.02) expect(off, `${i}, ${j}`).toBeLessThan(0.02);
      }
    expect(seen).toBeGreaterThan(1000);
  });
  it("is in the maps for the shaders", () => {
    const terrain = terrainOf(world, planTerrain(world));
    const { shore } = terrain;
    const map = grassMap(world, shore);
    const lawn = lawnOf(terrain, map);
    let off = 0;
    for (let i = 0; i < shore.w * shore.h; i += 97) {
      const [k, j] = [i % shore.w, Math.floor(i / shore.w)];
      const [x, y] = [shore.x + k, shore.y + j];
      if (world.surfaceAt(x, y) === Surf.Tall) expect((map[2 * i] - 128) / TALL_SCALE).toBeGreaterThan(-0.05);
      // Wherever the ball lies in grass, there are blades to be drawn.
      const plot = lawn.plots[Math.floor(j / PLOT) * lawn.across + Math.floor(k / PLOT)];
      if (map[2 * i + 1] / ROOM_SCALE > 2.1 && isOpen(world.surfaceAt(x, y))) expect(plot & MOWN, `${x}, ${y}`).toBe(MOWN);
      if (map[2 * i + 1] / ROOM_SCALE > 2.1 && world.surfaceAt(x, y) === Surf.Tall && map[2 * i] > 128) expect(plot & TALL).toBe(TALL);
      // Far from the line of play the faces that are drawn are coarser than the land the ball knows, and blades stand on the faces.
      if (world.lineDistance(x, y) < 40 && Math.abs(lawn.low + (lawn.heights[2 * i] * 256 + lawn.heights[2 * i + 1]) * lawn.unit - terrain.heightAt(x, y)) > 0.12) off++;
    }
    expect(off).toBe(0);
  });
});

describe("the price of the grass", () => {
  const LIES: SurfId[] = [Surf.Fairway, Surf.Semi, Surf.Rough, Surf.Tall];
  it.each(CLUBS.filter((c) => !isPutter(c)).map((c) => [c.id] as const))("rises with its height for the %s: length and time for the tap", (id) => {
    const reach = LIES.map((lie) => reachOf(clubById(id), lie) / reachOf(clubById(id), Surf.Fairway));
    const time = LIES.map((lie) => rhythmOf(id, lie, 0.5).cross);
    for (let i = 1; i < LIES.length; i++) {
      expect(reach[i]).toBeLessThan(reach[i - 1]);
      expect(time[i]).toBeLessThan(time[i - 1]);
    }
    // First cut costs little, tall grass a lot.
    expect(reach[1]).toBeGreaterThan(0.9);
    expect(reach[3]).toBeLessThan(0.7);
  });
});

// There are steep banks on these holes. From the tall grass below them no club got the ball up, it always came back to the same place.
describe.each([["bandon", 6], ["greensgate", 7], ["greensgate", 15], ["sokolov", 15]] as const)("the tall grass of %s %i", (id, n) => {
  it("is no trap: the usual stroke gets the ball away from everywhere", () => {
    const world = worldOf(id, n);
    const [x0, y0, x1, y1] = world.box;
    let tall = 0;
    for (let x = x0; x < x1; x += 9)
      for (let y = y0; y < y1; y += 9) {
        if (!world.inside(x, y) || world.surfaceAt(x, y) !== Surf.Tall || world.lineDistance(x, y) > 55) continue;
        tall++;
        const ball: Vec2 = [x, y];
        const { club, yaw, target } = advise(world, ball, Surf.Tall);
        const power = targetPower(world, ball, Surf.Tall, clubById(club), dist(ball, target));
        const sim = new BallSim(world, ball, strike(world, ball, Surf.Tall, club, yaw, power, 0), { obstacles: false });
        while (!sim.done) sim.step();
        expect(dist([sim.x, sim.y], ball), `${x}, ${y}`).toBeGreaterThan(6);
      }
    expect(tall).toBeGreaterThan(10);
  }, 30_000);
});

describe("a ball in the grass", () => {
  it("sits deeper the higher the grass is, and gets an arrow where it is hard to see", () => {
    const depth = [Surf.Semi, Surf.Rough, Surf.Tall].map((lie) => sinkOf(lie) + closesOver(lie));
    expect(depth).toEqual([...depth].sort((a, b) => a - b));
    // Two radii are the whole ball.
    expect(depth[0]).toBeLessThan(0.8);
    expect(depth[2]).toBeGreaterThan(2);
    expect([Surf.Fairway, Surf.Semi, Surf.Green, Surf.Tee, Surf.Bunker].some(isHidden)).toBe(false);
    expect([Surf.Rough, Surf.Tall, Surf.Forest].every(isHidden)).toBe(true);
    // The ring it brings along is for places where no lawn stands, also under the snow.
    expect(bladesOf(Surf.Rough, false)).toBe(0);
    expect(bladesOf(Surf.Rough, true)).toBeGreaterThan(0);
  });
  it("has blades on all sides", () => {
    const seed = nestOf().getAttribute("seed");
    const sides = new Array<number>(12).fill(0);
    for (let i = 0; i < seed.count; i++) sides[Math.floor(((Math.atan2(seed.getY(i), seed.getX(i)) + Math.PI) / 6.2832) * 12)]++;
    expect(Math.min(...sides)).toBeGreaterThan(1);
  });
});

describe("a square of blades", () => {
  it("gets thinner step by step, and always has as many tufts as the shader wants to show", () => {
    const [many] = DETAIL.high.blades;
    const { levels, bunches } = squareOf("blades", many, 1);
    const tufts = (share: number) => levels[levelOf(share)].handfuls * bunches[levels[levelOf(share)].bunch].handful;
    for (let share = 1; share > 0.02; share *= 0.93) expect(tufts(share)).toBeGreaterThanOrEqual(Math.floor(share * many * PLOT * PLOT));
    expect(tufts(0.02)).toBeLessThan(many * PLOT * PLOT * 0.04);
  });
  it("is drawn together with all others, one handful of tufts after the other", () => {
    for (const kind of ["blades", "stalks"] as const) {
      const { levels, bunches } = squareOf(kind, Math.max(...Object.values(DETAIL).map((d) => d[kind][0])), 5);
      for (const [i, { shape, handful, plots }] of bunches.entries()) {
        expect(plots.meshPerAttribute).toBe(handful);
        expect(shape.getAttribute("plot")).toBe(plots);
        // The shader takes the number apart again. No hole has as many squares as that.
        const last = Math.max(...levels.filter((l) => l.bunch === i).map((l) => l.handfuls)) - 1;
        for (const square of [0, 1, 65535])
          for (const k of [0, last]) {
            const w = Math.fround(handfulOf(square, k, handful));
            expect([w >> 8, (w >> 2) & 63, 64 >> (w & 3)]).toEqual([square, k, handful]);
          }
      }
    }
  });
  it("never shows more tufts than there are", () => {
    const { seeds, levels, bunches } = squareOf("blades", 46, 1);
    const seed = seeds.image.data as unknown as Float32Array;
    const last = levels[0].handfuls * bunches[0].handful;
    expect(last * 4).toBeLessThanOrEqual(seed.length);
    for (let i = 46 * PLOT * PLOT; i < last; i++) expect(seed[i * 4 + 2]).toBe(1);
  });
  it("has no bald spot at any distance", () => {
    const seed = squareOf("blades", 40, 1).seeds.image.data as unknown as Float32Array;
    for (const n of [80, 400, 40 * PLOT * PLOT]) {
      const cells = Math.floor(Math.sqrt(n / 8));
      const count = new Array<number>(cells * cells).fill(0);
      for (let i = 0; i < n; i++) count[Math.floor(seed[i * 4 + 1] * cells) * cells + Math.floor(seed[i * 4] * cells)]++;
      expect(Math.min(...count), `${n} tufts`).toBeGreaterThan(2);
    }
  });
});

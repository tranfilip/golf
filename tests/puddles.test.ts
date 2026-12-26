import { describe, expect, it } from "vitest";
import { BallSim, levelField, type BallEvent, type Launch } from "../src/game/physics.ts";
import { level, NOISE, softClouds } from "../src/game/puddles.ts";
import { Surf } from "../src/game/surface.ts";
import { groundIn } from "../src/game/weather.ts";
import { noises } from "../src/scene/grain.ts";
import { worldOf } from "./helpers.ts";

const play = (l: Partial<Launch>, puddle: number, kind: "rain" | "clear" = "rain") => {
  const field = { ...levelField(groundIn(kind)), puddleAt: () => puddle };
  const sim = new BallSim(field, [0, 0], { vx: 0, vy: 0, vz: 0, spin: 0, curve: 0, rolling: false, ...l });
  while (!sim.done) sim.step();
  return sim;
};
const splashes = (events: BallEvent[]) => events.filter((e) => e.type === "puddle");

describe("puddles", () => {
  it("are looked for in the very noise that the picture is painted with", () => {
    const red = noises().filter((_, i) => i % 4 === 0);
    const own = new Uint8Array(NOISE * NOISE);
    level(softClouds(), own);
    expect(own).toEqual(new Uint8Array(red));
  });

  it("slow down a rolling ball and swallow a bounce, but only while it rains", () => {
    const roll = { vx: 6, rolling: true };
    expect(play(roll, 1).x).toBeLessThan(play(roll, 0).x * 0.6);
    const drop = { vx: 8, vz: 8 };
    /** Metres from where it came down to where it lies. */
    const run = (puddle: number) => ((sim) => sim.x - sim.landed![0])(play(drop, puddle));
    expect(run(1)).toBeLessThan(run(0) * 0.6);
    expect(splashes(play(roll, 1).events)).toHaveLength(1);
    expect(splashes(play(roll, 0).events)).toHaveLength(0);
    expect(play(roll, 1, "clear").x).toBe(play(roll, 0, "clear").x);
  });

  it("lie on open ground, never on a green, a tee, a deck or in a bunker", () => {
    const world = worldOf("hodkovicky", 9);
    const [x0, y0, x1, y1] = world.box;
    let wet = 0;
    for (let x = x0; x < x1; x += 1.5)
      for (let y = y0; y < y1; y += 1.5) {
        if (world.puddleAt(x, y) < 0.5) continue;
        wet++;
        expect([Surf.Green, Surf.Tee, Surf.Bunker, Surf.Water]).not.toContain(world.surfaceAt(x, y));
        expect(world.onDeck(x, y)).toBe(false);
      }
    expect(wet).toBeGreaterThan(50);
    expect(worldOf("krkonose-v-zime", 1).puddleAt(0, 0)).toBe(0);
  });
});

/** The cloth of the flag tells the player how the wind blows, so it has to follow it. */
import { describe, expect, it } from "vitest";
import { WIND_MAX } from "../src/game/weatherconfig.ts";
import { CLOTH_HIGH, CLOTH_LONG, clothIn } from "../src/scene/flagcloth.ts";

const DEG = 180 / Math.PI;
const speeds = Array.from({ length: WIND_MAX + 1 }, (_, i) => i);

describe("the cloth of the flag", () => {
  it("is four to three", () => expect(CLOTH_LONG / CLOTH_HIGH).toBeCloseTo(4 / 3, 2));

  it("hangs down in a calm and is stretched out in a strong wind", () => {
    expect(clothIn(0, 0).fall * DEG).toBeGreaterThan(75);
    expect(clothIn(WIND_MAX, 0).fall * DEG).toBeLessThan(10);
  });

  it("rises and flutters faster with every bit of wind", () => {
    for (const wet of [0, 1])
      for (const v of speeds.slice(1)) {
        expect(clothIn(v, wet).fall).toBeLessThan(clothIn(v - 1, wet).fall);
        expect(clothIn(v, wet).pace).toBeGreaterThan(clothIn(v - 1, wet).pace);
      }
  });

  it("is heavier in the rain", () => {
    for (const v of speeds.slice(1)) {
      const [dry, wet] = [clothIn(v, 0), clothIn(v, 1)];
      expect(wet.fall).toBeGreaterThan(dry.fall);
      expect(wet.flap).toBeLessThan(dry.flap);
      expect(wet.pace).toBeLessThan(dry.pace);
    }
  });
});

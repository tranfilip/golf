/** What the hidden panel counts to compare one browser with another. */
import { describe, expect, it } from "vitest";
import { Rhythm } from "../src/lib/rhythm.ts";

const feed = (r: Rhythm, part: string, gaps: number[]) =>
  gaps.forEach((gap) => {
    r.turn(gap);
    r.picture(part, gap);
  });

describe("the rhythm of the pictures", () => {
  it("counts for each part how many turns they took and how far off they were", () => {
    const r = new Rhythm();
    feed(r, "let", [16.7, 16.7, 16.7, 33.3, 16.7, 60]);
    feed(r, "bar", [15, 18]);
    expect(r.of("let")).toMatchObject({ all: 6, one: 4, two: 1, other: 1 });
    expect(r.of("let").off).toBeCloseTo((4 * 0.033 + 16.633 + 43.333) / 6, 1);
    expect(r.of("bar")).toMatchObject({ all: 2, one: 2, two: 0, other: 0 });
    expect(r.of("míření").all).toBe(0);
  });
  it.each([60, 90, 120])("finds out that the display turns %i times a second", (hz) => {
    const r = new Rhythm();
    feed(r, "let", Array.from({ length: 200 }, (_, i) => 1000 / hz + (i % 2 ? 0.8 : -0.8)));
    expect(1000 / r.tick).toBeCloseTo(hz);
    expect(r.of("let").one).toBe(r.of("let").all);
  });
  it("keeps to the display when the pictures are too slow for it for a while", () => {
    const r = new Rhythm();
    feed(r, "let", Array<number>(120).fill(33.3));
    expect(1000 / r.tick).toBeCloseTo(60);
    expect(r.of("let").two).toBe(120);
  });
});

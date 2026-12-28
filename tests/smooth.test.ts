/** What the hidden panel says about the way from one picture to the next: whether the game moved by one step in each of them, and how even the way of the camera and the ball was. */
import { describe, expect, it } from "vitest";
import { Smooth } from "../src/lib/smooth.ts";

const TICK = 1000 / 60;
const HERE = [0, 0, 0] as const;
/** Pictures, each with the turns of the display since the one before, the steps of the game, and how far the camera went in meters. */
function play(pictures: { turns?: number; steps?: number; far?: number }[], smooth = new Smooth(), part = "let"): Smooth {
  let x = 0;
  for (const { turns = 1, steps = 1, far = 0.1 } of pictures) smooth.picture(part, turns, steps, TICK, [(x += far), 0, 0], HERE);
  return smooth;
}
const times = <T>(n: number, one: T): T[] => Array.from({ length: n }, () => one);

describe("the steps of the game", () => {
  it("are one for each picture when all is well, though no clock is exact", () => {
    expect(play([{ turns: 0.9, steps: 1.02 }, { turns: 1.12, steps: 0.98 }, {}]).of("let")).toMatchObject({ none: 0, one: 3, more: 0 });
  });
  it("show a picture that stands still, one that jumps, and one that the display had to show again", () => {
    expect(play([{}, { steps: 0 }, { steps: 2 }, {}]).of("let")).toMatchObject({ none: 1, one: 2, more: 1 });
    expect(play([{}, { turns: 3 }, {}]).of("let")).toMatchObject({ none: 2, one: 3, more: 0 });
  });
  it("tell which of those that stand still belong to a stall", () => {
    expect(play([{}, { turns: 2 }, { turns: 10 }, {}]).of("let")).toMatchObject({ none: 10, held: 9, one: 4 });
  });
  it("are counted for each part of a stroke, until somebody starts anew", () => {
    const smooth = play([{}, {}]);
    play([{ steps: 3 }], smooth, "míření");
    expect(smooth.of("let").one).toBe(2);
    expect(smooth.of("míření").more).toBe(1);
    smooth.clear();
    expect(smooth.of("let")).toMatchObject({ none: 0, one: 0, more: 0, camera: NaN });
  });
});

describe("the way of the camera", () => {
  it("is even at the same speed and also when it gets faster all the time", () => {
    expect(play(times(50, {})).of("let").camera).toBeCloseTo(0);
    expect(play(Array.from({ length: 50 }, (_, i) => ({ far: 0.1 + i * 0.01 }))).of("let").camera).toBeCloseTo(0);
  });
  it("is off by as much as the pictures are", () => {
    // Always a tenth more, then a tenth less.
    expect(play(Array.from({ length: 50 }, (_, i) => ({ far: i % 2 ? 0.11 : 0.09 }))).of("let").camera).toBeCloseTo(0.2, 1);
    expect(play(times(50, {}).map((p, i) => (i === 25 ? { steps: 0, far: 0 } : p))).of("let").camera).toBeGreaterThan(0.03);
  });
  it("says nothing about somebody who stands still, or about a cut to another place", () => {
    expect(play(times(9, { far: 0 })).of("let").camera).toBeNaN();
    expect(play([...times(20, {}), { far: 80 }, ...times(20, {})]).of("let").camera).toBeCloseTo(0);
    expect(play(times(9, {})).of("let").ball).toBeNaN();
  });
});

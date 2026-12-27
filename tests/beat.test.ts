import { describe, expect, it } from "vitest";
import { Beat } from "../src/game/beat.ts";
import { floorOf, Pace } from "../src/scene/pace.ts";

/** The same dice every time. */
function dice(seed = 5): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/**
 * Safari on a display that turns `hz` times a second. It begins with a picture a little after the turn, or as soon as the one
 * before is ready, and tells that moment in whole milliseconds.
 * @param cost milliseconds for each picture, from the share of its size
 */
function safari(hz: number, seconds: number, cost: (scale: number, random: () => number) => number, look: (stamp: number, at: number) => number | void): number {
  const [turn, random] = [1000 / hz, dice()];
  let at = 0;
  let late = 0;
  let scale = 1;
  for (let n = 1; at < seconds * 1000; n++) {
    scale = look(Math.round(at), at) || scale;
    const end = at + cost(scale, random);
    const next = (Math.floor(at / turn) + 1) * turn;
    if (end > next) late++;
    at = end > next ? end + 0.3 : next + random() * 1.2;
  }
  return late;
}

/** How far the steps are from whole turns, on average. */
const uneven = (steps: number[], turn: number) => Math.sqrt(steps.reduce((sum, s) => sum + (s - Math.max(1, Math.round(s / turn)) * turn) ** 2, 0) / steps.length);

describe("the beat of the display", () => {
  it.each([50, 59.94, 60, 75, 90, 120, 144])("is found out from what Safari says, at %d Hz", (hz) => {
    const beat = new Beat();
    const [told, found]: number[][] = [[], []];
    let [before, was] = [0, 0];
    safari(hz, 20, (_, random) => (random() < 0.08 ? 1.4 : 0.3) * (1000 / hz), (stamp, at) => {
      const now = beat.turn(stamp);
      // Whoever asks later while the same picture is made gets the same answer.
      expect(beat.time(stamp)).toBeCloseTo(now, 6);
      if (at > 2000) {
        told.push(stamp - before);
        found.push(now - was);
      }
      [before, was] = [stamp, now];
    });
    expect(uneven(told, 1000 / hz)).toBeGreaterThan(0.8);
    expect(uneven(found, 1000 / hz)).toBeLessThan(0.3);
  });

  it("never runs backwards and never far from the clock", () => {
    const beat = new Beat();
    let was = -1;
    safari(60, 30, (_, random) => random() * 45, (stamp) => {
      const now = beat.turn(stamp);
      expect(now).toBeGreaterThanOrEqual(was);
      expect(Math.abs(stamp - now)).toBeLessThan(20);
      was = now;
    });
  });

  it("begins anew after a pause", () => {
    const beat = new Beat();
    for (let i = 0; i < 60; i++) beat.turn(Math.round((i * 1000) / 60));
    expect(beat.turn(5007)).toBe(5007);
    expect(beat.slipped).toBe(false);
    expect(beat.turn(5024)).toBeCloseTo(5007 + 1000 / 60, 0);
  });

  it("tells of a picture that was not ready in time, once", () => {
    const beat = new Beat();
    for (let i = 0; i < 60; i++) beat.turn(Math.round((i * 1000) / 60));
    beat.turn(1000 + 9);
    expect(beat.slipped).toBe(true);
    beat.turn(1017);
    expect(beat.slipped).toBe(false);
  });
});

describe("the size of the pictures in Safari", () => {
  const play = (full: number) => {
    const [beat, pace] = [new Beat(), new Pace()];
    pace.stage(2940 * 1666, 2);
    pace.hold = true;
    const sizes: number[] = [];
    safari(60, 40, (scale, random) => full * (0.3 + 0.7 * scale ** 2) + random() * 4 - 1, (stamp) => {
      expect(pace.turn(beat.turn(stamp) / 1000, beat.slipped)).toBe(true);
      sizes.push(pace.scale);
      return pace.scale;
    });
    return { sizes, pace };
  };
  it("stays as it is while they are in time", () => {
    const { sizes, pace } = play(11);
    expect(new Set(sizes)).toEqual(new Set([1]));
    expect(pace.between()).toBe(false);
  });
  it.each([18, 20, 23])("shrinks behind the next curtain when too many of them are late, %i ms for a picture", (cost) => {
    const { sizes, pace } = play(cost);
    expect(new Set(sizes)).toEqual(new Set([1]));
    expect(pace.between()).toBe(true);
    expect(pace.scale).toBeLessThan(0.9);
    expect(pace.scale).toBeGreaterThanOrEqual(floorOf(2));
  });
});

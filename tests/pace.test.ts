import { describe, expect, it } from "vitest";
import { floorOf, Pace } from "../src/scene/pace.ts";

/**
 * A device with a display that turns so many times a second and a chip that needs so many milliseconds for a picture of
 * full size, of which `fixed` do not depend on its pixels. A turn waits until the picture before is done. In Safari it is
 * told of the next one as soon as the chip is ready, wherever the display is.
 */
type Device = { hz: number; cost: number | ((at: number) => number); fixed?: number; safari?: boolean };
type Turn = { at: number; drawn: boolean; scale: number };

/** The large window of a computer with a fine display: five million pixels at two for one of the page. */
const [PIXELS, SHARP] = [2940 * 1666, 2];
function made(budget?: number): Pace {
  const pace = new Pace();
  pace.stage(PIXELS, SHARP);
  pace.reset(budget);
  return pace;
}

function run(pace: Pace, { hz, cost, fixed = 0, safari = false }: Device, from: number, seconds: number, hiccups = true): Turn[] {
  const out: Turn[] = [];
  let turn = Math.ceil(from * hz);
  for (let n = 0; turn / hz < from + seconds; n++) {
    const at = turn / hz;
    const drawn = pace.turn(at);
    out.push({ at, drawn, scale: pace.scale });
    const full = typeof cost === "number" ? cost : cost(at);
    const busy = drawn ? (fixed + (full - fixed) * pace.scale ** 2) * (hiccups && n % 40 === 39 ? 2 : 1) : 0;
    const turns = (busy / 1000) * hz;
    turn += Math.max(1, safari ? turns : Math.ceil(turns - 1e-6));
  }
  return out;
}
const rate = (turns: Turn[]) => turns.filter((t) => t.drawn).length / (turns[turns.length - 1].at - turns[0].at);
const last = (turns: Turn[], seconds: number) => turns.filter((t) => t.at > turns[turns.length - 1].at - seconds);
const changes = (turns: Turn[]) => turns.filter((t, i) => i && t.scale !== turns[i - 1].scale).length;

describe("the pace of the pictures", () => {
  it.each([60, 90, 120, 144])("shows every one of them at %i Hz, however long nothing happens", (hz) => {
    const turns = run(made(), { hz, cost: 3 }, 0, 60, false);
    expect(turns.every((t) => t.drawn)).toBe(true);
    expect(rate(turns)).toBeCloseTo(hz, 0);
  });
  it("shows even 60 pictures on a fast display that cannot be kept busy, with all their pixels", () => {
    const end = last(run(made(), { hz: 120, cost: 12 }, 0, 30), 8);
    expect(end.every((t) => t.scale === 1)).toBe(true);
    expect(rate(end)).toBeGreaterThan(54);
    expect(rate(end)).toBeLessThan(63);
  });
});

/** Plays so many holes one after the other. While somebody plays nothing may change, and behind the curtain after each of them the pace decides. */
function holes(pace: Pace, device: Device, many: number, { from = 0, seconds = 60, hiccups = true } = {}): { turns: Turn[]; scales: number[] } {
  const turns: Turn[] = [];
  const scales: number[] = [];
  for (let n = 0; n < many; n++) {
    pace.hold = true;
    turns.push(...run(pace, device, from + n * seconds, seconds - 4, hiccups));
    pace.hold = false;
    turns.push(...run(pace, device, from + n * seconds + seconds - 4, 3, hiccups));
    pace.between();
    scales.push(pace.scale);
  }
  return { turns, scales };
}
/** An iPhone 14 Pro Max: every picture is quick, but three to four times in a stroke one takes 50 to 220 ms. */
const stalling = (at: number) => {
  const [second, part] = [Math.floor(at), at % 1];
  const burst = part < 0.02 || (part > 0.3 && part < 0.32) || (second % 3 === 0 && part > 0.33 && part < 0.35);
  return burst ? 50 + ((second * 67) % 170) : 6;
};

describe("the size of the pictures", () => {
  it.each([[60, 9], [60, 15], [90, 10], [120, 6]])("stays as it is on a device that keeps up, %i Hz and %i ms for a picture", (hz, cost) => {
    const pace = made();
    const { turns } = holes(pace, { hz, cost }, 3);
    expect(turns.every((t) => t.scale === 1)).toBe(true);
    run(pace, { hz, cost }, 180, 4);
    expect(pace.open).toBe(false);
    expect(pace.last).toBeNull();
    expect(pace.limit).toBe(Infinity);
  });
  it.each([[18, 0], [20.4, 3], [23, 3], [26, 3]])("never changes while somebody plays, %d ms for a picture", (cost, fixed) => {
    const pace = made();
    pace.hold = true;
    for (const from of [0, 60, 120]) {
      expect(changes(run(pace, { hz: 60, cost, fixed, safari: true }, from, 60))).toBe(0);
      pace.between();
    }
  });

  it("changes once on the way to the ball on the first hole, and from then on only between two holes", () => {
    const pace = made();
    const device = { hz: 60, cost: 20.4, fixed: 3, safari: true };
    /** The player aims and strikes, then golfer and cart are on their way. */
    const strokes = (from: number) => [0, 20, 40].flatMap((at) => {
      pace.hold = true;
      const played = run(pace, device, from + at, 15);
      expect(changes(played)).toBe(0);
      pace.hold = false;
      return [...played, ...run(pace, device, from + at + 15, 4.5)];
    });
    expect(changes(strokes(0))).toBe(1);
    expect(pace.scale).toBeLessThanOrEqual(0.85);
    pace.between();
    // From here on it is too much again, for the smaller size as well.
    device.cost = 26;
    const { scale } = pace;
    expect(changes(strokes(60))).toBe(0);
    expect(pace.scale).toBe(scale);
  });

  it.each([18, 20.4, 23, 26])("is smaller on the next hole when Safari calls less often than 60 times a second, %d ms for a picture", (cost) => {
    // That is how a chip that cannot keep up looks there: 48 to 50 even turns a second and none of them missed.
    const pace = made();
    const { turns, scales } = holes(pace, { hz: 60, cost, fixed: 3, safari: true }, 8, { hiccups: false });
    expect(turns.filter((t) => t.at < 56).every((t) => t.scale === 1)).toBe(true);
    // One step is enough, and it is a large one.
    expect(scales[0]).toBeLessThanOrEqual(0.85);
    expect(scales.slice(1, 3).every((scale) => scale === scales[0])).toBe(true);
    expect(rate(turns.filter((t) => t.at > 61 && t.at < 110))).toBeGreaterThan(58.5);
    expect(pace.limit).toBeLessThan(PIXELS);
  });
  it.each([18, 20, 24])("is smaller on the next hole when a display of 60 Hz misses turns, %i ms for a picture", (cost) => {
    const { turns, scales } = holes(made(), { hz: 60, cost, fixed: 1 }, 3);
    expect(scales[0]).toBeLessThan(1);
    expect(rate(turns.filter((t) => t.at > 61 && t.at < 110))).toBeGreaterThan(54);
  });
  it("is smaller when one turn in three is missed all the time, though most pictures are in time", () => {
    const { scales } = holes(made(), { hz: 60, cost: (at) => (Math.floor(at * 60) % 3 ? 14 : 19) }, 1, { hiccups: false });
    expect(scales[0]).toBeLessThan(1);
  });
  it("does not care about a part of the hole that is too hard, unless it is a large one", () => {
    const device = (share: number): Device => ({ hz: 60, cost: (at) => (at % 60 < 60 * share ? 22 : 10), fixed: 3, safari: true });
    expect(holes(made(), device(0.1), 3, { hiccups: false }).scales).toEqual([1, 1, 1]);
    expect(holes(made(), device(0.4), 1, { hiccups: false }).scales[0]).toBeLessThan(1);
  });
  it("does not care about single stalls, however long they are and wherever they fall", () => {
    const pace = made();
    const { turns } = holes(pace, { hz: 60, cost: stalling, safari: true }, 3, { hiccups: false });
    expect(turns.filter((t, i) => i && t.at - turns[i - 1].at > 0.05).length).toBeGreaterThan(200);
    expect(turns.every((t) => t.scale === 1)).toBe(true);
    expect(pace.last).toBeNull();
  });
  it("says nothing about a hole that was over at once", () => {
    const pace = made();
    run(pace, { hz: 60, cost: 24, safari: true }, 0, 5);
    expect(pace.between()).toBe(false);
    expect(pace.scale).toBe(1);
  });
  it("keeps enough pixels for a picture that nobody can tell from a full one", () => {
    expect(floorOf(2) * 2).toBeCloseTo(1.4, 9);
    expect(floorOf(1.5)).toBe(0.85);
    expect(floorOf(1)).toBe(0.85);
    // Whoever has to keep a certain number of them, keeps at least that many.
    for (const [sharp, least] of [[2, 1.5], [1.75, 1.5], [1.5, 1.5], [1.05, 1]]) {
      expect(floorOf(sharp, least) * sharp).toBeGreaterThanOrEqual(least);
      expect(floorOf(sharp, least)).toBeLessThanOrEqual(1);
    }
    expect(Math.min(...holes(made(), { hz: 60, cost: 60 }, 4).scales)).toBeCloseTo(0.7, 9);
  });

  it("comes back from what the last visit has left, a step after each easy hole up to all of it, stalls or not", () => {
    for (const cost of [6, stalling]) {
      const pace = made(PIXELS * 0.7 ** 2);
      expect(pace.scale).toBe(0.7);
      const { scales } = holes(pace, { hz: 60, cost, safari: true }, 5, { hiccups: false });
      expect(scales).toEqual([0.85, 1, 1, 1, 1]);
      expect(pace.last!.why).toBe("room");
      expect(pace.limit).toBe(Infinity);
    }
  });
  it("does not go back and forth", () => {
    // Hard holes and easy ones take turns. What was right for the hardest one stays.
    const pace = made();
    const scales = [22, 10, 22, 10, 22, 10].map((cost, n) => holes(pace, { hz: 60, cost, fixed: 3, safari: true }, 1, { from: n * 60, hiccups: false }).scales[0]);
    expect(new Set(scales).size).toBe(1);
  });
  it("gives a size that has been too large another chance, but less and less often", () => {
    const pace = made();
    const { scales } = holes(pace, { hz: 60, cost: 20.4, fixed: 2, safari: true }, 30, { hiccups: false });
    const tries = scales.flatMap((scale, i) => (i && scale > scales[i - 1] ? [i] : []));
    expect(scales[0]).toBeLessThan(1);
    expect(tries.length).toBeLessThanOrEqual(2);
    expect(tries[0]).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < tries.length; i++) expect(tries[i] - tries[i - 1]).toBeGreaterThanOrEqual(12);
    // Whatever has held up the device for a while may be over.
    holes(pace, { hz: 60, cost: 8, safari: true }, 30, { from: 1800 });
    expect(pace.scale).toBe(1);
  });
  it("is no smaller after something that has not been the game", () => {
    // A screenshot that holds up two seconds of pictures.
    const screenshot = (at: number) => (at > 20 && at < 22 ? 90 : 9);
    // Another app for a while, and a browser that finds its pace only slowly after that.
    const away = (at: number) => (at > 20 && at < 20.1 ? 9000 : at >= 29 && at < 30.4 ? 60 : 9);
    for (const cost of [screenshot, away])
      for (const hold of [true, false])
        for (const seconds of [32, 60]) {
          const pace = made();
          pace.hold = hold;
          expect(run(pace, { hz: 60, cost, safari: true }, 0, seconds, false).every((t) => t.scale === 1)).toBe(true);
          pace.between();
          expect(pace.scale).toBe(1);
          expect(pace.limit).toBe(Infinity);
        }
    // The panel tries out everything, and tells so.
    const pace = made();
    for (let at = 0, n = 0; at < 30; n++) {
      pace.turn(at);
      if (at > 10 && at < 25) pace.rest();
      at += at > 10 && at < 25 ? 0.2 : 1 / 60;
    }
    pace.between();
    expect(pace.scale).toBe(1);
  });
  it("still hears a device on which every picture is a pause", () => {
    const pace = made();
    run(pace, { hz: 60, cost: 300 }, 0, 10);
    expect(pace.full).toBe(true);
  });
  it("takes what a hole has told along when the scene goes away", () => {
    const pace = made(PIXELS * 0.85 ** 2);
    let told = 0;
    pace.onBudget = (pixels) => (told = pixels);
    run(pace, { hz: 60, cost: 8 }, 0, 4);
    pace.leave();
    expect(told).toBe(0);
    run(pace, { hz: 60, cost: 8 }, 10, 30);
    pace.leave();
    expect(told).toBe(Infinity);
  });
  it("comes back when it was not the pixels that took so long, and stays then", () => {
    const pace = made();
    const { scales } = holes(pace, { hz: 60, cost: 26, fixed: 25 }, 6);
    expect(scales[0]).toBeLessThan(1);
    expect(scales.slice(1)).toEqual([1, 1, 1, 1, 1]);
    expect(pace.last!.why).toBe("useless");
  });
  it("hardly bothers a phone that shows only 30 pictures to save power", () => {
    const pace = made();
    pace.hold = true;
    expect(run(pace, { hz: 30, cost: 5 }, 0, 60).every((t) => t.drawn && t.scale === 1)).toBe(true);
    pace.hold = false;
    const { scales } = holes(pace, { hz: 30, cost: 5 }, 5, { from: 60 });
    expect(scales.filter((scale) => scale < 1).length).toBeLessThanOrEqual(1);
    expect(scales.at(-1)).toBe(1);
  });

  it("does not make anybody wait for the end of the hole when the device is far too slow", () => {
    const pace = made();
    expect(pace.open).toBe(true);
    const slow = { hz: 60, cost: 60 };
    // Not while the player aims, but as soon as he rides to his ball.
    pace.hold = true;
    expect(run(pace, slow, 0, 6).every((t) => t.scale === 1)).toBe(true);
    pace.hold = false;
    const turns = run(pace, slow, 6, 6);
    expect(turns.at(-1)!.scale).toBe(floorOf(SHARP));
    // All at once, and only once.
    expect(changes(turns)).toBeLessThanOrEqual(1);
    // The rest is left to the level of detail.
    expect(pace.open).toBe(false);
    pace.reset();
    expect(pace.scale).toBe(1);
  });
});

describe("the budget of pixels", () => {
  it("holds for the next visit and for a window of any size", () => {
    const pace = made(2.8e6);
    expect(pace.scale).toBeCloseTo(0.75, 9);
    expect(pace.last!.why).toBe("known");
    // The same device has enough pixels for a small window.
    pace.stage(2.5e6, SHARP);
    expect(pace.scale).toBe(1);
    pace.stage(PIXELS, SHARP);
    expect(pace.scale).toBeCloseTo(0.75, 9);
  });
  it("is told to whoever keeps it", () => {
    const pace = made();
    const told: number[] = [];
    pace.onBudget = (pixels) => told.push(pixels);
    holes(pace, { hz: 60, cost: 20.4, fixed: 3, safari: true }, 1);
    expect(told.at(-1)).toBe(pace.limit);
    expect(pace.limit).toBeCloseTo(PIXELS * pace.scale ** 2, -1);
  });
  it("changes nothing when it already allows a size that is just as large", () => {
    const pace = made(PIXELS * 0.7 ** 2);
    expect(pace.scale).toBe(0.7);
    let told = 0;
    pace.onBudget = () => told++;
    expect(holes(pace, { hz: 60, cost: 60 }, 2).scales).toEqual([0.7, 0.7]);
    expect(told).toBe(0);
  });
});

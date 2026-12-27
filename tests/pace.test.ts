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

describe("the size of the pictures", () => {
  it.each([[60, 9], [60, 15], [90, 10], [120, 6]])("stays as it is on a device that keeps up, %i Hz and %i ms for a picture", (hz, cost) => {
    const pace = made();
    expect(run(pace, { hz, cost }, 0, 60).every((t) => t.scale === 1)).toBe(true);
    expect(pace.open).toBe(false);
    expect(pace.last).toBeNull();
    expect(pace.limit).toBe(Infinity);
  });

  it.each([18, 20.4, 23, 26])("shrinks when Safari calls less often than 60 times a second, %d ms for a picture", (cost) => {
    // That is how a chip that cannot keep up looks there: 48 to 50 even turns a second and none of them missed.
    const pace = made();
    const turns = run(pace, { hz: 60, cost, fixed: 3, safari: true }, 0, 60, false);
    expect(turns.find((t) => t.scale < 1)!.at).toBeLessThan(2.5);
    // One or two steps, and then it is quiet for a while.
    expect(changes(turns.filter((t) => t.at < 5.5))).toBeLessThanOrEqual(2);
    expect(rate(turns.filter((t) => t.at > 4 && t.at < 10))).toBeGreaterThan(58.5);
    expect(rate(last(turns, 30))).toBeGreaterThan(57.5);
    expect(pace.last!.time).toBeGreaterThan(16);
    expect(pace.limit).toBeLessThan(PIXELS);
  });
  it.each([18, 20, 24])("shrinks when a display of 60 Hz misses turns, %i ms for a picture", (cost) => {
    const turns = run(made(), { hz: 60, cost, fixed: 1 }, 0, 120);
    expect(turns.find((t) => t.scale < 1)!.at).toBeLessThan(3);
    // From time to time it tries whether there is room for more again.
    expect(rate(last(turns, 60))).toBeGreaterThan(54);
  });
  it("shrinks when one turn in three is missed all the time, though most pictures are in time", () => {
    const turns = run(made(), { hz: 60, cost: (at) => (Math.floor(at * 60) % 3 ? 14 : 19) }, 0, 60, false);
    expect(turns.find((t) => t.scale < 1)!.at).toBeLessThan(3);
    expect(rate(last(turns, 30))).toBeGreaterThan(57);
  });
  // An iPhone 14 Pro Max: every picture is quick, but three to four times in a stroke one takes 50 to 220 ms.
  const stalling = (at: number) => {
    const [second, part] = [Math.floor(at), at % 1];
    const burst = part < 0.02 || (part > 0.3 && part < 0.32) || (second % 3 === 0 && part > 0.33 && part < 0.35);
    return burst ? 50 + ((second * 67) % 170) : 6;
  };
  it("does not care about single stalls, however long they are and wherever they fall", () => {
    const pace = made();
    const turns = run(pace, { hz: 60, cost: stalling, safari: true }, 0, 120, false);
    expect(turns.filter((t, i) => i && t.at - turns[i - 1].at > 0.05).length).toBeGreaterThan(200);
    expect(turns.every((t) => t.scale === 1)).toBe(true);
    expect(pace.last).toBeNull();
  });
  it("comes back to its full size within ten seconds of even pictures, stalls or not", () => {
    for (const cost of [6, stalling]) {
      const pace = made(PIXELS * 0.7 ** 2);
      expect(pace.scale).toBe(0.7);
      const turns = run(pace, { hz: 60, cost, safari: true }, 0, 60, false);
      expect(turns.find((t) => t.scale === 1)!.at).toBeLessThan(10);
      expect(changes(turns)).toBe(2);
      expect(pace.limit).toBe(Infinity);
    }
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
    expect(Math.min(...run(made(), { hz: 60, cost: 60 }, 0, 20).map((t) => t.scale))).toBeCloseTo(0.7, 9);
  });

  it("changes nothing while a needle runs or a ball flies, but remembers what it has seen", () => {
    const pace = made();
    pace.hold = true;
    const slow: Device = { hz: 60, cost: 20.4, fixed: 3, safari: true };
    expect(run(pace, slow, 0, 8).every((t) => t.scale === 1)).toBe(true);
    pace.hold = false;
    expect(run(pace, slow, 8, 0.1)[0].scale).toBeLessThan(1);
  });
  it("gives nothing back either while a ball flies", () => {
    const pace = made();
    run(pace, { hz: 60, cost: 20 }, 0, 8);
    const { scale } = pace;
    expect(scale).toBeLessThan(1);
    pace.hold = true;
    expect(run(pace, { hz: 60, cost: 8 }, 8, 60).every((t) => t.scale === scale)).toBe(true);
  });

  it("comes back when the hard part is over", () => {
    const pace = made();
    run(pace, { hz: 60, cost: 20 }, 0, 8);
    expect(pace.scale).toBeLessThan(1);
    run(pace, { hz: 60, cost: 10 }, 8, 200);
    expect(pace.scale).toBe(1);
    expect(pace.last!.why).toBe("room");
    expect(pace.limit).toBe(Infinity);
  });
  it("seldom tries a size again that has been too large", () => {
    const turns = run(made(), { hz: 60, cost: 20.4, fixed: 2, safari: true }, 0, 600, false);
    expect(changes(turns)).toBeLessThan(24);
    expect(rate(last(turns, 500))).toBeGreaterThan(58);
  });
  it("comes back when it was not the pixels that took so long", () => {
    const pace = made();
    const turns = run(pace, { hz: 60, cost: 26, fixed: 25 }, 0, 40);
    expect(turns.some((t) => t.scale < 1)).toBe(true);
    expect(last(turns, 25).every((t) => t.scale === 1)).toBe(true);
    expect(pace.last!.why).toBe("useless");
  });
  it("is not misled by a scene that grows just when the pixels get fewer", () => {
    const pace = made();
    run(pace, { hz: 60, cost: (at) => (at < 1.2 ? 20 : 27), fixed: 3, safari: true }, 0, 30, false);
    expect(pace.scale).toBeLessThan(0.8);
  });
  it("finds out that fewer pixels do help when everything has become slower at the same time", () => {
    const pace = made();
    const turns = run(pace, { hz: 60, cost: (at) => (at < 1.2 ? 25 : 60), fixed: 5, safari: true }, 0, 30, false);
    expect(changes(turns)).toBeLessThanOrEqual(4);
    expect(last(turns, 20).every((t) => t.scale === floorOf(SHARP))).toBe(true);
  });
  it("hardly bothers a phone that shows only 30 pictures to save power", () => {
    const turns = run(made(), { hz: 30, cost: 5 }, 0, 600);
    expect(turns.every((t) => t.drawn)).toBe(true);
    expect(turns.filter((t) => t.scale === 1).length / turns.length).toBeGreaterThan(0.96);
  });
  it("leaves the rest to the level of detail when the device is far too slow", () => {
    const pace = made();
    expect(pace.open).toBe(true);
    // It has to know that soon, somebody is waiting for a smooth picture.
    run(pace, { hz: 60, cost: 60 }, 0, 2.6);
    expect(pace.open).toBe(false);
    run(pace, { hz: 60, cost: 60 }, 2.6, 12);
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
    run(pace, { hz: 60, cost: 20.4, fixed: 3, safari: true }, 0, 5);
    expect(told.at(-1)).toBe(pace.limit);
    expect(pace.limit).toBeCloseTo(PIXELS * pace.scale ** 2, -1);
  });
  it("changes nothing when it already allows a size that is just as large", () => {
    const pace = made(PIXELS * 0.7 ** 2);
    expect(pace.scale).toBe(0.7);
    let told = 0;
    pace.onBudget = () => told++;
    expect(run(pace, { hz: 60, cost: 60 }, 0, 20).every((t) => t.scale === 0.7)).toBe(true);
    expect(told).toBe(0);
  });
});

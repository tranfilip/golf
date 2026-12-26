import { describe, expect, it } from "vitest";
import { Pace, SCALES } from "../src/scene/pace.ts";

/**
 * A device with a display that turns so many times a second and a chip that needs so many milliseconds for a picture of
 * full size, of which `fixed` do not depend on its pixels. A turn waits until the picture before is done.
 */
type Device = { hz: number; cost: number; fixed?: number };
type Turn = { at: number; drawn: boolean; scale: number };

function run(pace: Pace, device: Device, from: number, seconds: number, moving: (at: number) => boolean, hiccups = true): Turn[] {
  const { hz, cost, fixed = 0 } = device;
  const out: Turn[] = [];
  let turn = Math.ceil(from * hz);
  for (let n = 0; turn / hz < from + seconds; n++) {
    const at = turn / hz;
    const drawn = pace.turn(at, moving(at));
    out.push({ at, drawn, scale: pace.scale });
    const busy = drawn ? (fixed + (cost - fixed) * pace.scale ** 2) * (hiccups && n % 40 === 39 ? 2 : 1) : 0;
    turn += Math.max(1, Math.ceil((busy / 1000) * hz - 1e-6));
  }
  return out;
}
const rate = (turns: Turn[]) => turns.filter((t) => t.drawn).length / (turns[turns.length - 1].at - turns[0].at);
const last = (turns: Turn[], seconds: number) => turns.filter((t) => t.at > turns[turns.length - 1].at - seconds);
const always = () => true;
const never = () => false;

describe("the pace of the pictures", () => {
  it.each([60, 90, 120, 144])("shows every one of them while something moves and about 30 a second while nothing does, at %i Hz", (hz) => {
    const pace = new Pace();
    expect(rate(run(pace, { hz, cost: 3 }, 0, 6, always, false))).toBeCloseTo(hz, -1);
    const calm = last(run(pace, { hz, cost: 3 }, 6, 6, never, false), 4);
    expect(rate(calm)).toBeGreaterThan(29);
    expect(rate(calm)).toBeLessThan(37);
    // All of them come at the same distance.
    const gaps = calm.filter((t) => t.drawn).map((t, i, all) => (i ? Math.round((t.at - all[i - 1].at) * hz) : 0)).slice(1);
    expect(new Set(gaps).size).toBe(1);
  });
  it("draws at the very next turn when somebody touches the screen", () => {
    const pace = new Pace();
    run(pace, { hz: 60, cost: 3 }, 0, 5, never);
    let at = 5;
    while (pace.turn(at, false)) at += 1 / 60;
    pace.stir();
    for (let i = 1; i < 30; i++) expect(pace.turn(at + i / 60, false)).toBe(true);
  });
  it("goes on for a moment after everything has come to rest", () => {
    const turns = run(new Pace(), { hz: 60, cost: 3 }, 0, 4, (at) => at < 2, false);
    expect(turns.filter((t) => t.at < 2.5).every((t) => t.drawn)).toBe(true);
    expect(turns.filter((t) => t.at > 3).every((t) => t.drawn)).toBe(false);
  });
  it("learns quickly that a phone shows only 30 pictures to save power, and leaves it alone", () => {
    const turns = run(new Pace(), { hz: 30, cost: 5 }, 0, 600, always);
    expect(turns.every((t) => t.drawn)).toBe(true);
    expect(last(turns, 590).every((t) => t.scale === 1)).toBe(true);
  });
  it("looks again in the next scene, by then such a phone may have been charged", () => {
    const pace = new Pace();
    run(pace, { hz: 30, cost: 20 }, 0, 20, always);
    pace.reset();
    expect(rate(last(run(pace, { hz: 60, cost: 20 }, 20, 120, always), 60))).toBeGreaterThan(54);
  });
});

describe("the size of the pictures", () => {
  it.each([[60, 9], [60, 15], [90, 10], [120, 6]])("stays as it is on a device that keeps up, %i Hz and %i ms for a picture", (hz, cost) => {
    const pace = new Pace();
    expect(run(pace, { hz, cost }, 0, 60, always).every((t) => t.scale === 1)).toBe(true);
    expect(pace.open).toBe(false);
  });
  it.each([18, 20, 22])("shrinks a little when that is enough for 60 of them a second, %i ms for a picture", (cost) => {
    const turns = run(new Pace(), { hz: 60, cost, fixed: 1 }, 0, 120, always);
    expect(Math.min(...turns.map((t) => t.scale))).toBeGreaterThanOrEqual(0.85);
    // From time to time it tries whether there is room for more again.
    expect(rate(last(turns, 60))).toBeGreaterThan(54);
    expect(turns.find((t) => t.scale < 1)!.at).toBeLessThan(3);
  });
  it("comes back when the hard part is over", () => {
    const pace = new Pace();
    run(pace, { hz: 60, cost: 20 }, 0, 8, always);
    expect(pace.scale).toBeLessThan(1);
    run(pace, { hz: 60, cost: 10 }, 8, 60, always);
    expect(pace.scale).toBe(1);
  });
  it("comes back when it was not the pixels that took so long", () => {
    const turns = run(new Pace(), { hz: 60, cost: 26, fixed: 25 }, 0, 40, always);
    expect(turns.some((t) => t.scale < 1)).toBe(true);
    expect(last(turns, 25).every((t) => t.scale === 1)).toBe(true);
  });
  it("leaves the rest to the level of detail when the device is far too slow", () => {
    const pace = new Pace();
    expect(pace.open).toBe(true);
    // It has to know that soon, somebody is waiting for a smooth picture.
    run(pace, { hz: 60, cost: 60 }, 0, 2, always);
    expect(pace.open).toBe(false);
    run(pace, { hz: 60, cost: 60 }, 2, 12, always);
    expect(pace.open).toBe(false);
    pace.reset();
    expect(pace.scale).toBe(1);
  });
  it("shows even 60 pictures on a fast display that cannot be kept busy, with all their pixels", () => {
    const turns = run(new Pace(), { hz: 120, cost: 12 }, 0, 30, always);
    const end = last(turns, 8);
    expect(end.every((t) => t.scale === 1)).toBe(true);
    expect(rate(end)).toBeGreaterThan(54);
    expect(rate(end)).toBeLessThan(63);
  });
  it("only ever takes one of three sizes, none of them below 85 %", () => {
    expect(Math.min(...SCALES)).toBe(0.85);
    expect(SCALES[0]).toBe(1);
  });
});

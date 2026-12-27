/** The one loop of the page, and the steps that everything in it moves by: one for each picture, and all of them the same. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { early, frameTime, nextFrame, onFrame, Steps } from "../src/game/frames.ts";

const TICK = 1000 / 60;
/** The steps of the time that is shown, for these times between two turns. */
function steps(gaps: number[], clock = new Steps()): number[] {
  let now = 1000;
  let last = clock.wake(now);
  return gaps.map((gap) => {
    const time = clock.turn((now += gap));
    const step = time - last;
    last = time;
    return step;
  });
}
const same = (n: number, gap = TICK) => Array<number>(n).fill(gap);
/** The same dice every time. */
function dice(seed = 5): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
/** The first turns tell how fast the display is. */
const KNOWN = 20;

describe("the steps", () => {
  it.each([60, 90, 120])("are those of the display at %i Hz", (hz) => {
    for (const step of steps(same(200, 1000 / hz))) expect(step).toBeCloseTo(1000 / hz, 6);
  });
  it("are all the same, however late Safari tells of the turns", () => {
    const random = dice();
    let [at, before] = [0, 0];
    const gaps = Array.from({ length: 3000 }, () => {
      const told = Math.round((at += TICK) + random() * 3);
      const gap = told - before;
      before = told;
      return gap;
    });
    // Whoever goes by the clock would move by more than a tenth too much or too little in every other picture.
    expect(gaps.filter((gap) => Math.abs(gap - TICK) > TICK / 20).length).toBeGreaterThan(900);
    for (const step of steps(gaps).slice(KNOWN)) expect(step).toBeCloseTo(TICK, 6);
  });
  it("are never two at once after a missed turn, and none is left out", () => {
    const random = dice(9);
    const gaps = Array.from({ length: 3000 }, () => (random() < 0.02 ? 2 : 1) * TICK);
    for (const step of steps(gaps).slice(KNOWN)) expect(step).toBeCloseTo(TICK, 6);
  });
  it("get longer on a device that needs two turns for each picture, so that the game is as fast as anywhere", () => {
    const all = steps([...same(60), ...same(200, 2 * TICK)]);
    expect(all.at(-1)).toBeCloseTo(2 * TICK, 6);
    expect(Math.max(...all)).toBeLessThan(2.01 * TICK);
  });
  it("get longer evenly when one picture in three takes two turns", () => {
    const all = steps([...same(60), ...Array.from({ length: 600 }, (_, i) => (i % 3 ? 1 : 2) * TICK)]).slice(-300);
    for (const step of all) expect(Math.abs(step / ((4 / 3) * TICK) - 1)).toBeLessThan(0.03);
  });
  it("are even as well on a device that is late from the start, each time by another number of turns", () => {
    const random = dice(3);
    const all = steps(Array.from({ length: 600 }, () => (2 + Math.floor(random() * 2)) * TICK));
    for (let i = 1; i < all.length; i++) expect(Math.abs(all[i] / all[i - 1] - 1), String(i)).toBeLessThan(0.04);
    const usual = all.slice(100);
    expect(usual.reduce((sum, step) => sum + step) / usual.length / (2.5 * TICK)).toBeCloseTo(1, 1);
  });
  it("do not get stuck when the very first turn comes at once", () => {
    expect(steps([0, ...same(12)]).at(-1)).toBeGreaterThan(0.3 * TICK);
    expect(steps([0, ...same(40)]).at(-1)).toBeCloseTo(TICK, 6);
  });
  it("never change all of a sudden when a device misses just about as many turns as it may", () => {
    const random = dice(4);
    const all = steps([...same(60), ...Array.from({ length: 6000 }, () => (random() < 0.1 ? 2 : 1) * TICK)]);
    for (let i = 1; i < all.length; i++) expect(Math.abs(all[i] / all[i - 1] - 1), String(i)).toBeLessThan(0.016);
  });
  it("are those of another display soon after the window has been moved there", () => {
    expect(steps([...same(100), ...same(60, 1000 / 120)]).at(-1)).toBeCloseTo(1000 / 120, 6);
    expect(steps([...same(100, 1000 / 120), ...same(60)]).at(-1)).toBeCloseTo(TICK, 6);
  });
  it("forget a long stall instead of making up for it", () => {
    const all = steps([...same(100), 500, ...same(100)]);
    expect(Math.max(...all)).toBeLessThan(1.001 * TICK);
  });
  it("never run backwards when the loop begins again", () => {
    const clock = new Steps();
    steps([...same(20), 500], clock);
    const before = clock.time;
    expect(clock.wake(1000 + 20 * TICK + 500 + TICK)).toBeGreaterThanOrEqual(before);
    const told = clock.time + 5;
    expect(clock.wake(0, told)).toBe(told);
  });
});

describe("the loop", () => {
  let asked = new Map<number, (stamp: number) => void>();
  let id = 0;
  let now = 5000;
  const turn = () => {
    const all = [...asked.values()];
    asked.clear();
    now += TICK;
    for (const work of all) work(now);
  };
  beforeEach(() => {
    asked = new Map();
    vi.stubGlobal("requestAnimationFrame", (work: (stamp: number) => void) => (asked.set(++id, work), id));
    vi.stubGlobal("cancelAnimationFrame", (n: number) => void asked.delete(n));
    vi.spyOn(performance, "now").mockImplementation(() => now);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("asks for one turn only, however many want it, and for none when nobody does", () => {
    const done: string[] = [];
    const stops = [onFrame(() => void done.push("scene"), 1), onFrame(() => void done.push("page")), onFrame(() => void done.push("bar"))];
    expect(asked.size).toBe(1);
    turn();
    expect(done).toEqual(["page", "bar", "scene"]);
    expect(asked.size).toBe(1);
    stops.forEach((stop) => stop());
    expect(asked.size).toBe(0);
  });
  it("draws right after the turn in Safari, and a picture that has had no time yet with the next one", async () => {
    const done: string[] = [];
    early.on = true;
    const stops = [onFrame(({ time }) => void done.push(`page ${Math.round(time - zero)}`)), onFrame(({ time }) => void done.push(`scene ${Math.round(time - zero)}`), 1)];
    const zero = frameTime();
    try {
      turn();
      expect(done).toHaveLength(1);
      await new Promise((over) => setTimeout(over, 20));
      expect(done).toHaveLength(2);
      expect(done[1].slice(6)).toBe(done[0].slice(5));
      turn();
      turn();
      expect(done.map((what) => what.split(" ")[0])).toEqual(["page", "scene", "page", "scene", "page"]);
      expect(done[3].slice(6)).toBe(done[2].slice(5));
      stops.forEach((stop) => stop());
      await new Promise((over) => setTimeout(over, 20));
      expect(done).toHaveLength(5);
    } finally {
      early.on = false;
    }
  });
  it("tells everybody the same time", () => {
    const times: number[] = [];
    const stops = [onFrame(({ time }) => void times.push(time, frameTime())), onFrame(({ time }) => void times.push(time))];
    turn();
    expect(new Set(times).size).toBe(1);
    stops.forEach((stop) => stop());
  });
  it("leaves out who has been told to stop in the very same turn", () => {
    const done: string[] = [];
    const stops = [onFrame(() => stops[1]()), onFrame(() => void done.push("late"))];
    turn();
    expect(done).toEqual([]);
    stops[0]();
  });
  it("does something once", () => {
    let n = 0;
    nextFrame(() => n++);
    const stop = onFrame(() => {});
    turn();
    turn();
    expect(n).toBe(1);
    stop();
    expect(asked.size).toBe(0);
  });
  it("never tells an earlier time than before, whether it runs or not", () => {
    const times: number[] = [frameTime()];
    const stop = onFrame(({ time }) => void times.push(time));
    for (let i = 0; i < 10; i++) turn();
    stop();
    times.push(frameTime());
    now += 300;
    times.push(frameTime());
    const again = onFrame(({ time }) => void times.push(time));
    turn();
    again();
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
});

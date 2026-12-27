/** The one loop of the page, and the even steps that everything in it moves by. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Even, frameTime, nextFrame, onFrame } from "../src/game/frames.ts";

const TICK = 1000 / 60;
/** The steps of the time that is shown, for these times between two turns. */
function steps(gaps: number[], even = new Even()): number[] {
  let now = 1000;
  let last = even.wake(now);
  return gaps.map((gap) => {
    const time = even.turn((now += gap));
    const step = time - last;
    last = time;
    return step;
  });
}
const same = (n: number, gap = TICK) => Array<number>(n).fill(gap);
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);

describe("the even steps", () => {
  it.each([60, 90, 120])("are those of the display at %i Hz", (hz) => {
    for (const step of steps(same(60, 1000 / hz)).slice(10)) expect(step).toBeCloseTo(1000 / hz, 6);
  });
  it("take no jump when a picture is a turn late, and are in time again soon", () => {
    const gaps = [...same(20), 2 * TICK, ...same(20)];
    const all = steps(gaps);
    expect(Math.max(...all)).toBeLessThan(1.2 * TICK);
    expect(Math.min(...all)).toBeGreaterThan(0.99 * TICK);
    expect(sum(all)).toBeCloseTo(sum(gaps), 6);
  });
  it("even out what Safari tells a little too early or too late", () => {
    const gaps = Array.from({ length: 80 }, (_, i) => TICK + (i % 2 ? 4 : -4));
    for (const step of steps(gaps).slice(10)) expect(Math.abs(step - TICK)).toBeLessThan(0.6);
  });
  it("get longer on a device that needs two turns for each picture", () => {
    const all = steps([...same(20), ...same(30, 2 * TICK)]);
    expect(all.at(-1)).toBeCloseTo(2 * TICK, 6);
  });
  it("forget the most of a long stall instead of making up for it", () => {
    const all = steps([...same(20), 500, ...same(20)]);
    expect(Math.max(...all)).toBeLessThan(1.2 * TICK);
  });
  it("never run backwards when the loop begins again", () => {
    const even = new Even();
    steps([...same(20), 500], even);
    const before = even.time;
    expect(even.wake(1000 + 20 * TICK + 500 + TICK)).toBeGreaterThanOrEqual(before);
    const told = even.time + 5;
    expect(even.wake(0, told)).toBe(told);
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

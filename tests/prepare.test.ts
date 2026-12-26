/** The page waits for the worker that makes the holes, however slow it is, but not for one that is dead. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order, Reply } from "../src/game/packing.ts";
import { groundIn } from "../src/game/weather.ts";
import { loadCourse } from "./helpers.ts";

/** Seconds from one sign of life to the next, and how many of them there are before the answer. */
let [every, steps] = [0, 0];
let ended = 0;
/** What it has been asked, and what it says to that. */
let asked: string[] = [];
let answers: Partial<Record<Order["job"], unknown>> = {};

class SlowWorker {
  onmessage: ((e: { data: Reply }) => void) | null = null;
  postMessage({ id, job }: Order) {
    asked.push(job);
    for (let n = 1; n <= steps; n++) setTimeout(() => this.onmessage?.({ data: { id, step: n / (steps + 1) } }), n * every * 1000);
    if (steps) setTimeout(() => this.onmessage?.({ data: { id, done: answers[job] } }), (steps + 1) * every * 1000);
  }
  terminate() {
    ended++;
  }
}

beforeEach(() => {
  ended = 0;
  [asked, answers] = [[], {}];
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal("Worker", SlowWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the page that waits for its worker", () => {
  it("does not lose patience with a slow phone", async () => {
    [every, steps] = [8, 5];
    const { stockUp } = await import("../src/game/prepare.ts");
    const heard: number[] = [];
    const there = stockUp((share) => heard.push(share));
    await vi.advanceTimersByTimeAsync(49_000);
    await there;
    expect(ended).toBe(0);
    expect(heard.at(-1)).toBeGreaterThan(0.8);
    // Nobody waits for anything any more, so there is nothing to give up either.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ended).toBe(0);
  });

  it("goes on alone when nothing comes at all", async () => {
    [every, steps] = [0, 0];
    const { stockUp } = await import("../src/game/prepare.ts");
    const there = stockUp();
    await vi.advanceTimersByTimeAsync(19_000);
    expect(ended).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000);
    await there;
    expect(ended).toBe(1);
  });

  it("asks about the first stroke only if the worker has nothing else to do", async () => {
    [every, steps] = [1, 1];
    answers = { hole: { packed: {}, models: {} }, ball: [] };
    vi.stubGlobal("location", { href: "http://localhost/hra/hodkovicky" });
    const { prepare } = await import("../src/game/prepare.ts");
    const course = loadCourse("hodkovicky");
    const dry = groundIn("clear", undefined);
    const get = async (n: number) => {
      const made = prepare(course, n);
      await vi.advanceTimersByTimeAsync(10_000);
      return made;
    };
    const done = async (work: Promise<void>, seconds: number) => {
      let over = false;
      void work.then(() => (over = true));
      await vi.advanceTimersByTimeAsync(seconds * 1000);
      return over;
    };
    const [first, second] = [await get(0), await get(1)];
    asked = [];
    // Nothing to do: it is asked, but only once.
    expect(await done(first.look(dry, null, true), 3)).toBe(true);
    expect(await done(first.look(dry, null, true), 0)).toBe(true);
    expect(asked).toEqual(["ball"]);
    // It is about to make another hole, and that takes far longer than to find it out here.
    void prepare(course, 2);
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(["ball", "hole"]);
    expect(await done(second.look(dry, null, true), 0)).toBe(true);
    expect(asked).toEqual(["ball", "hole"]);
    // Whoever can wait gets it all the same.
    expect(await done(second.look(dry, null), 0)).toBe(false);
    expect(asked).toEqual(["ball", "hole", "ball"]);
  });
});

/** The page waits for the worker that makes the holes, however slow it is, but not for one that is dead. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order, Reply } from "../src/game/packing.ts";

/** Seconds from one sign of life to the next, and how many of them there are before the answer. */
let [every, steps] = [0, 0];
let ended = 0;

class SlowWorker {
  onmessage: ((e: { data: Reply }) => void) | null = null;
  postMessage({ id }: Order) {
    for (let n = 1; n <= steps; n++) setTimeout(() => this.onmessage?.({ data: { id, step: n / (steps + 1) } }), n * every * 1000);
    if (steps) setTimeout(() => this.onmessage?.({ data: { id, done: undefined } }), (steps + 1) * every * 1000);
  }
  terminate() {
    ended++;
  }
}

beforeEach(() => {
  ended = 0;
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
});

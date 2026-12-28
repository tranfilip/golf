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
/** From this question on it says nothing any more. */
let only = Infinity;

class SlowWorker {
  onmessage: ((e: { data: Reply }) => void) | null = null;
  postMessage({ id, job, ahead }: Order) {
    asked.push(ahead ? `${job} ahead` : job);
    if (asked.length > only) return;
    for (let n = 1; n <= steps; n++) setTimeout(() => this.onmessage?.({ data: { id, step: n / (steps + 1) } }), n * every * 1000);
    if (steps) setTimeout(() => this.onmessage?.({ data: { id, done: answers[job] } }), (steps + 1) * every * 1000);
  }
  terminate() {
    ended++;
  }
}

beforeEach(() => {
  ended = 0;
  [asked, answers, only] = [[], {}, Infinity];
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

  it("has the next hole made ahead of time, but does not take it before somebody wants it", async () => {
    [every, steps] = [1, 3];
    answers = { hole: { packed: {}, models: {} }, ball: [] };
    vi.stubGlobal("location", { href: "http://localhost/hra/hodkovicky" });
    const { makeAhead, prepare } = await import("../src/game/prepare.ts");
    const course = loadCourse("hodkovicky");
    const dry = groundIn("clear", undefined);
    void makeAhead(course, 1, "day", dry);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(asked.slice(-2)).toEqual(["hole ahead", "ball ahead"]);
    // After each stroke the game asks again.
    void makeAhead(course, 1, "day", dry);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(asked.filter((job) => job === "hole ahead")).toHaveLength(1);
    const made = prepare(course, 1);
    await vi.advanceTimersByTimeAsync(9_000);
    await made;
    expect(asked.at(-1)).toBe("hole");
    // It is here now, so there is nothing left to be made.
    void makeAhead(course, 1, "day", dry);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(asked.at(-1)).toBe("hole");
  });

  it("hears how far the worker is with a hole that it has begun before", async () => {
    [every, steps] = [1, 3];
    answers = { hole: { packed: {}, models: {} }, ball: [] };
    vi.stubGlobal("location", { href: "http://localhost/hra/hodkovicky" });
    const { makeAhead, prepare, stockUp } = await import("../src/game/prepare.ts");
    const course = loadCourse("hodkovicky");
    void stockUp();
    await vi.advanceTimersByTimeAsync(5_000);
    void makeAhead(course, 1, "day", groundIn("clear", undefined));
    await vi.advanceTimersByTimeAsync(1_500);
    // Only the first order gets on, the second one waits for it.
    only = asked.length - 1;
    const heard: number[] = [];
    const made = prepare(course, 1, "day", (share) => heard.push(share));
    await vi.advanceTimersByTimeAsync(9_000);
    expect(heard).toEqual([0.5, 0.75]);
    void made;
  });
});

describe("the worker", () => {
  it("keeps what it has made ahead of time until the page asks for it", async () => {
    vi.useRealTimers();
    const course = loadCourse("hodkovicky");
    let made = 0;
    const page = { onmessage: null as ((e: { data: Order }) => Promise<void>) | null, postMessage: (reply: Reply, transfer: ArrayBuffer[] = []) => void (reply.step === undefined ? sent.push({ ...reply, bytes: transfer.reduce((n, b) => n + b.byteLength, 0) }) : made++) };
    const sent: (Reply & { bytes: number })[] = [];
    vi.stubGlobal("self", page);
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => course }));
    await import("../src/game/prepare.worker.ts");
    const order = { job: "hole", time: "day", url: "/hodkovicky.json", n: 1 } as const;
    await page.onmessage!({ data: { id: 1, ahead: true, ...order } });
    expect(sent).toEqual([{ id: 1, bytes: 0 }]);
    const steps = made;
    expect(steps).toBeGreaterThan(0);
    await page.onmessage!({ data: { id: 2, ...order } });
    // It was there already, and all of it comes at once.
    expect(made).toBe(steps);
    expect(sent[1].id).toBe(2);
    expect(sent[1].bytes).toBeGreaterThan(5e6);
    // Nothing is kept here any more, whoever wants it again gets a new one.
    await page.onmessage!({ data: { id: 3, ...order } });
    expect(made).toBeGreaterThan(steps);
    expect(sent[2].bytes).toBe(sent[1].bytes);
  }, 30_000);
});

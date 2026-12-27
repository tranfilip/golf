/** What the hidden panel says about a stall: which part of it was the game, which the drawing, which everybody else, and how long the page had nothing to do but wait. */
import { afterEach, describe, expect, it } from "vitest";
import { BEAT, KEPT, Stalls } from "../src/lib/stalls.ts";
import { timed, watcher, type Turn } from "../src/lib/watcher.ts";

type Frame = { /** Milliseconds from this turn to the next one. */ gap: number; game?: number; drawing?: number; /** Milliseconds that somebody else keeps the page busy, a little after the picture. */ others?: number; phase?: string; made?: number; width?: number };

/** Plays these turns, with a clock that beats whenever the page is free. */
function play(frames: Frame[], stalls = new Stalls()): Stalls {
  let at = 1000;
  let made = 10;
  for (const { gap, game = 2, drawing = 1, others = 0, phase = "let", made: more = 0, width = 860 } of frames) {
    const turn = {
      at, began: at, first: false, painted: true, full: true, work: game + drawing, drawing, made: { shaders: made, maps: made, shapes: made },
      calls: 1, triangles: 1, scale: 1, limit: Infinity, change: null, dots: 2, size: [width, 1400], level: "high", fresh: { things: [], ways: [], came: [] }, late: 0,
    } satisfies Turn;
    stalls.turn(turn, phase, 50);
    made += more;
    const next = at + gap;
    const free = [at + game + drawing, at + game + drawing + 6 + others];
    for (let t = at + BEAT; t < next; t += BEAT) if (t >= free[0] && (t < free[0] + 6 || t >= free[1])) stalls.beat(t);
    at = next;
  }
  return stalls;
}

describe("a stall", () => {
  it("is only what takes longer than allowed", () => {
    expect(play([{ gap: 17 }, { gap: 17 }, { gap: 49 }, { gap: 50 }, { gap: 17 }]).list).toEqual([]);
    expect(play([{ gap: 17 }, { gap: 51 }, { gap: 17 }]).list).toMatchObject([{ long: 51 }]);
  });
  it.each<[string, Frame, "game" | "drawing" | "others" | "waiting"]>([
    ["the game", { gap: 90, game: 80 }, "game"],
    ["telling the chip what to draw", { gap: 90, drawing: 80 }, "drawing"],
    ["everybody else", { gap: 90, others: 75 }, "others"],
    ["waiting for the chip", { gap: 90 }, "waiting"],
  ])("knows that it was %s", (_, frame, most) => {
    const [stall] = play([{ gap: 17 }, frame, { gap: 17 }]).list;
    const { game, drawing, others, waiting, long } = stall;
    expect(stall[most]).toBeGreaterThan(65);
    expect(Math.abs(game + drawing + others + waiting - long)).toBeLessThan(1e-6);
    for (const rest of (["game", "drawing", "others", "waiting"] as const).filter((k) => k !== most)) expect(stall[rest], rest).toBeLessThan(20);
  });
  it("says what was being played, what was new on the chip and whether the picture had another size", () => {
    const [stall] = play([{ gap: 17, phase: "bar" }, { gap: 80, phase: "bar", made: 3, width: 602 }, { gap: 17, phase: "švih", width: 602 }]).list;
    expect(stall).toMatchObject({ from: "bar", to: "švih", made: { shaders: 3, maps: 3, shapes: 3 }, resized: true });
    expect(play([{ gap: 17 }, { gap: 80 }, { gap: 17 }]).list[0]).toMatchObject({ made: { shaders: 0 }, resized: false, jobs: [] });
  });
  it("counts neither a hidden page nor a scene that has stood still", () => {
    const stalls = play([{ gap: 17 }, { gap: 17 }]);
    stalls.skip();
    expect(play([{ gap: 17 }], stalls).list).toEqual([]);
  });
  it("is forgotten when five newer ones have come", () => {
    const { list } = play([{ gap: 17 }, ...[60, 70, 80, 90, 100, 110, 120].map((gap) => ({ gap })), { gap: 17 }]);
    expect(list.map((s) => s.long)).toEqual([120, 110, 100, 90, 80]);
    expect(list).toHaveLength(KEPT);
  });
});

describe("work with a name", () => {
  afterEach(() => void (watcher.did = null));
  it("belongs to the stall it was done in, and nobody counts it without the panel", () => {
    let done = 0;
    timed("tap", () => done++);
    const stalls = play([{ gap: 17 }]);
    watcher.did = (job, time) => stalls.did(job, time);
    timed("tap", () => done++);
    expect(done).toBe(2);
    const frame = { at: 1200, began: 1200, first: false, painted: true, full: true, work: 1, drawing: 0, made: { shaders: 0, maps: 0, shapes: 0 }, calls: 0, triangles: 0, scale: 1, limit: Infinity, change: null, dots: 2, size: [860, 1400], level: "high", fresh: { things: ["déšť"], ways: [], came: [] }, late: 0 } satisfies Turn;
    stalls.turn(frame, "švih", 50);
    expect(stalls.list[0].jobs).toMatchObject([["tap", expect.any(Number)]]);
    // What is drawn for the first time holds up the next turn and not its own.
    expect(stalls.list[0].fresh.things).toEqual([]);
    stalls.layer("toast");
    stalls.layer("toast");
    stalls.turn({ ...frame, at: 1300, began: 1300 }, "let", 50);
    expect(stalls.list[0]).toMatchObject({ fresh: { things: ["déšť"] }, page: ["toast"], jobs: [] });
  });
});

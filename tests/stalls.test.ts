/** What the hidden panel says about a stall: which part of it was the game, which the drawing, which everybody else, and how long the page had nothing to do but wait. */
import { afterEach, describe, expect, it } from "vitest";
import { drawnIn, type Fiber } from "../src/lib/fibers.ts";
import { BEAT, KEPT, Stalls } from "../src/lib/stalls.ts";
import { timed, watcher, type Turn } from "../src/lib/watcher.ts";

type Frame = { /** Milliseconds from this turn to the next one. */ gap: number; game?: number; drawing?: number; /** Milliseconds that somebody else keeps the page busy, a little after the picture. */ others?: number; phase?: string; made?: number; width?: number };

/** What a turn has to tell that says nothing about a stall. */
const SAME = { first: false, painted: true, full: true, calls: 1, triangles: 1, scale: 1, limit: Infinity, change: null, dots: 2, level: "high", late: 0, time: 0, tick: 1000 / 60, camera: [0, 0, 0], ball: [0, 0, 0] } as const;

/** Plays these turns, with a clock that beats whenever the page is free. */
function play(frames: Frame[], stalls = new Stalls()): Stalls {
  let at = 1000;
  let made = 10;
  for (const { gap, game = 2, drawing = 1, others = 0, phase = "let", made: more = 0, width = 860 } of frames) {
    const turn = {
      ...SAME, at, began: at, work: game + drawing, drawing, made: { shaders: made, maps: made, shapes: made },
      size: [width, 1400], fresh: { things: [], ways: [], came: [], shaders: [] },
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
  afterEach(() => void (watcher.begin = watcher.end = null));
  const turn = (at: number, work = 1, things: string[] = []) =>
    ({ ...SAME, at, began: at, work, drawing: 0, made: { shaders: 0, maps: 0, shapes: 0 }, size: [860, 1400], fresh: { things, ways: [], came: [], shaders: [] } }) satisfies Turn;

  it("belongs to the stall it was done in, and nobody counts it without the panel", () => {
    let done = 0;
    timed("tap", () => done++);
    const stalls = play([{ gap: 17 }]);
    watcher.begin = (who) => stalls.begin(who, performance.now());
    watcher.end = () => stalls.end(performance.now());
    timed("tap", () => done++);
    expect(done).toBe(2);
    stalls.turn(turn(1200, 1, ["déšť"]), "švih", 50);
    expect(stalls.list[0].jobs).toMatchObject([["tap", expect.any(Number)]]);
    // What is drawn for the first time holds up the next turn and not its own.
    expect(stalls.list[0].fresh.things).toEqual([]);
    stalls.layer("toast");
    stalls.layer("toast");
    stalls.turn(turn(1300), "let", 50);
    expect(stalls.list[0]).toMatchObject({ fresh: { things: ["déšť"] }, page: ["toast"], jobs: [] });
  });

  /** One stall of a hundred milliseconds, in which the page is busy for `busy` of them after its picture. */
  function stall(busy: number, during: (stalls: Stalls) => void) {
    const stalls = new Stalls();
    stalls.turn(turn(1000), "míření", 50);
    during(stalls);
    for (let t = 1001 + busy; t < 1100; t += BEAT) stalls.beat(t);
    stalls.turn(turn(1100), "míření", 50);
    return stalls.list[0];
  }
  it("is told apart, and what is left is nobody's", () => {
    const { shares, others, waiting } = stall(60, (s) => {
      s.begin("events", 1010);
      s.begin("react", 1012);
      s.begin("sounds", 1020);
      s.end(1023);
      s.end(1032);
      s.end(1033);
      s.begin("save", 1040);
      s.end(1045);
    });
    // Each millisecond counts once: 17 of React's 20 and 3 of the 23 for the event.
    expect(shares).toMatchObject({ events: 3, react: 17, sounds: 3, page: 0, jobs: 5 });
    expect(shares.react + shares.events + shares.sounds + shares.page + shares.jobs + shares.rest).toBeCloseTo(others);
    expect(shares.rest).toBeGreaterThan(20);
    expect(others + waiting + 1).toBeCloseTo(100);
  });
  it("counts as the work of the game when it is a part of the picture", () => {
    const stalls = new Stalls();
    stalls.turn(turn(1000), "let", 50);
    stalls.begin("sounds", 1101, true);
    stalls.end(1106);
    stalls.begin("tutorial", 1106, true);
    stalls.end(1110);
    stalls.turn(turn(1100, 80), "let", 50);
    expect(stalls.list[0]).toMatchObject({ jobs: [], shares: { sounds: 0, jobs: 0 } });
    stalls.turn(turn(1200), "let", 50);
    expect(stalls.list[0]).toMatchObject({ jobs: [["tutorial", 4]], shares: { sounds: 0, jobs: 0 } });
  });
  it("has held up the next picture as well when it was still going on at the time for this one", () => {
    const stalls = new Stalls();
    stalls.turn(turn(1000), "míření", 50);
    stalls.begin("events", 1005);
    stalls.end(1085);
    // The browser says that this turn was at its time, but nobody got to it before the event was over.
    stalls.turn({ ...turn(1017), began: 1085 }, "míření", 50);
    expect(stalls.list).toEqual([]);
    for (let t = 1087; t < 1100; t += BEAT) stalls.beat(t);
    stalls.turn(turn(1100), "míření", 50);
    expect(stalls.list[0].shares.events).toBeGreaterThan(60);
    expect(stalls.list[0].waiting).toBeLessThan(20);
  });
  it("does not wait for the end of an event that nobody else gets to hear", () => {
    const { shares } = stall(60, (s) => {
      s.begin("events", 1010);
      s.begin("events", 1040);
      s.end(1042);
    });
    expect(shares.events).toBe(2);
  });
  it("comes with all that has changed on the page and all that React has drawn", () => {
    const told = stall(20, (s) => {
      s.changed(3);
      s.changed(2);
      s.drew([".hud", ".controls"]);
      s.drew([".hud"]);
    });
    expect(told).toMatchObject({ changes: 5, drawn: [".hud", ".controls"] });
  });
  it("tells what the browser made of the page, and which parts had changed", () => {
    const { shares, touched } = stall(90, (s) => {
      s.changed(2, [".controls", ".pane"]);
      s.changed(1, [".pane"]);
      s.begin("layout", 1005);
      s.end(1040);
      s.begin("paint", 1040);
      s.end(1090);
    });
    expect(shares).toMatchObject({ layout: 35, paint: 50 });
    expect(touched).toEqual([".controls", ".pane"]);
  });
  it("names what has changed before its picture, when the browser gets to it only after that", () => {
    const stalls = new Stalls();
    stalls.turn(turn(1000), "bar", 50);
    stalls.changed(2, [".pane"]);
    stalls.drew([".controls"]);
    stalls.turn(turn(1017), "bar", 50);
    stalls.begin("layout", 1020);
    stalls.end(1100);
    stalls.turn(turn(1117), "bar", 50);
    expect(stalls.list[0]).toMatchObject({ changes: 2, touched: [".pane"], drawn: [".controls"] });
    // After that it is done with.
    stalls.begin("layout", 1120);
    stalls.turn(turn(1217), "bar", 50);
    expect(stalls.list[0]).toMatchObject({ changes: 0, touched: [], drawn: [] });
  });
  it("gets what the browser says about the same turn, whether that comes before or after it", () => {
    const long = { at: 1002, long: 90, laid: 40, script: "x", time: 30 };
    const other = { ...long, at: 400 };
    expect(stall(90, (s) => [other, long].forEach((f) => s.frame(f))).frame).toBe(long);
    const stalls = new Stalls();
    stalls.turn(turn(1000), "bar", 50);
    stalls.turn(turn(1100), "bar", 50);
    stalls.frame(other);
    expect(stalls.list[0].frame).toBeNull();
    stalls.frame(long);
    expect(stalls.list[0].frame).toBe(long);
  });
});

describe("what React has drawn", () => {
  const [FUNCTION, ROOT, ELEMENT] = [0, 3, 5];
  /** A thing with these children, the way React keeps it. */
  function fiber(tag: number, type: unknown, children: Fiber[] = [], more: Partial<Fiber> = {}): Fiber {
    const it: Fiber = { tag, type, flags: 0, child: children[0] ?? null, sibling: null, return: null, alternate: null, memoizedProps: null, ...more };
    children.forEach((c, i) => Object.assign(c, { return: it, sibling: children[i + 1] ?? null }));
    return it;
  }
  const element = (className: string) => fiber(ELEMENT, "div", [], { memoizedProps: { className } });
  function Counter() {}
  const small = () => {};
  Object.defineProperty(small, "name", { value: "a" });

  it("is called by its name, or else after what is in it or around it", () => {
    const empty = fiber(FUNCTION, small);
    const root = fiber(ROOT, null, [fiber(FUNCTION, Counter, [element("x")]), fiber(FUNCTION, small, [element("club-panel wide")]), fiber(ELEMENT, "section", [empty])]);
    expect(drawnIn(root)).toEqual(["Counter", ".club-panel", "v section"]);
  });
  it("is only what has been worked out this time", () => {
    const before = [fiber(FUNCTION, Counter, [element("x")]), fiber(FUNCTION, small, [element("y")])];
    const old = fiber(ROOT, null, before);
    const done = fiber(FUNCTION, small, [element("y")], { flags: 1, alternate: before[1] });
    // It still has the mark of an earlier time in it, but nobody has looked at its children again.
    const asWas = fiber(FUNCTION, Counter, [], { alternate: before[0], child: before[0].child });
    before[0].child!.flags = 1;
    expect(drawnIn(fiber(ROOT, null, [asWas, done], { alternate: old }))).toEqual([".y"]);
    expect(drawnIn(fiber(ROOT, null, [], { alternate: old, child: old.child }))).toEqual([]);
  });
});

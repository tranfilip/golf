/**
 * A tap on either bar stops the needle exactly where the player has seen it. The game hears of a tap a little later than it
 * was made. Whatever the time is then, what counts is the place where the needle was drawn the last time, and it stays there.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClubId } from "../src/game/clubs.ts";
import type { Vec2 } from "../src/game/geom.ts";
import { live, powerNow, swayNow } from "../src/game/live.ts";
import { sound } from "../src/game/sound.ts";
import { useGame } from "../src/game/store.ts";
import { CROSSING, GROUND_TIME, POWER_MAX } from "../src/game/strokeconfig.ts";
import { Surf, type SurfId } from "../src/game/surface.ts";
import type { Terrain } from "../src/game/terrain.ts";
import { PRESETS } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { useSettings } from "../src/lib/settings.ts";
import { watcher, type Tap } from "../src/lib/watcher.ts";
import { needle, reading, strokeTap } from "../src/ui/Meter.tsx";
import { loadCourse } from "./helpers.ts";

/** Largest distance allowed between the needle as it was drawn and the recorded value, as a share of the bar. */
const ALLOWED = 1e-9;

const course = loadCourse("hodkovicky");
const world = new HoleWorld(course, course.holes[0]);
const { pin, line: [tee] } = course.holes[0];

/** Somewhere on the hole with this ground under the ball. */
function spotOn(lie: SurfId): Vec2 {
  for (let r = 4; r < 260; r += 4) for (let a = 0; a < 48; a++) {
    const p: Vec2 = [pin[0] + r * Math.cos((a * Math.PI) / 24), pin[1] + r * Math.sin((a * Math.PI) / 24)];
    if (!world.isOut(...p) && world.surfaceAt(...p) === lie) return p;
  }
  throw new Error(`no such ground: ${lie}`);
}

/** The clock of the page and the time of its last picture, both in milliseconds. */
let now = 50_000;
let picture = now;
const buzz = vi.fn();
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  vi.stubGlobal("location", { href: "http://localhost/" });
  vi.stubGlobal("document", { timeline: { get currentTime() { return picture; } } });
  vi.stubGlobal("navigator", { vibrate: buzz });
  vi.spyOn(performance, "now").mockImplementation(() => now);
  useSettings.setState({ gimme: false, skipMoves: true, realWeather: false });
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(() => void (picture = now += 60_000));
afterEach(() => {
  needle.seconds = null;
  needle.drawn = [];
  watcher.tap = null;
});

/** Where the needle is on its bar `ms` after it has set off, 0 at the left end and 1 at the right one. Worked out here once more, without the code of the game. */
const lineAt = (ms: number, cross: number, side: number) => 0.5 - 0.5 * side * Math.sin((Math.PI * ms) / 1000 / cross);
const powerPlace = (ms: number, cross: number) => 1 - Math.abs(1 - ((ms / 1000 / cross) % 2));

/** The needle is drawn `ms` after it has set off, and a tap gets to the game `late` milliseconds after that picture. */
function tapAt(ms: number, late: number): void {
  picture = now = live.strokeStart * 1000 + ms;
  needle.seconds = ms / 1000;
  now += late;
  strokeTap(now);
}

type Setup = { club: ClubId; lie: SurfId; cross: number };
function begin({ club, lie, cross }: Setup): void {
  const ball = lie === Surf.Tee ? tee : spotOn(lie);
  const round = { v: 1 as const, courseId: course.id, scores: [], strokes: 1, ball, seed: 7 };
  useGame.setState({ course, world, terrain: { topAt: (x: number, y: number) => world.topAt(x, y) } as Terrain, round, weather: PRESETS.clear, outcome: "rest", phase: "pause" });
  live.sim = null;
  useGame.getState().resume();
  useGame.getState().pickClub(club);
  expect(useGame.getState()).toMatchObject({ phase: "aim", club, lie });
  useGame.getState().startStroke();
  expect(live.rhythm.cross).toBeCloseTo(cross, 9);
}

const SETUPS: Record<string, Setup> = {
  "the driver from the rough, the fastest one": { club: "driver", lie: Surf.Rough, cross: CROSSING.driver * GROUND_TIME[Surf.Rough] },
  "the putter, the slowest one": { club: "putter", lie: Surf.Green, cross: CROSSING.putter },
};
/** Milliseconds from the last picture to the tap: at once, one frame and several frames that were too much for the phone. */
const LATE = [0, 8, 17, 45, 90];

describe.each(Object.entries(SETUPS))("a tap with %s", (_, setup) => {
  const { cross } = setup;
  /** Times all over two rounds of the needle, none of them a multiple of a frame. */
  const TIMES = Array.from({ length: 60 }, (_, i) => 121 + (i * 4000 * cross) / 60);

  it("records the direction the needle shows, however late the game hears of it", () => {
    for (const [i, ms] of TIMES.entries()) {
      begin(setup);
      const { side } = live.rhythm;
      tapAt(ms, LATE[i % LATE.length]);
      const { phase, sway } = useGame.getState();
      expect(phase).toBe("locked");
      expect(Math.abs(0.5 - 0.5 * sway - lineAt(ms, cross, side))).toBeLessThan(ALLOWED);
      now += 5000;
    }
  });

  it("records the power the needle shows, however late the game hears of it", () => {
    for (const [i, ms] of TIMES.entries()) {
      begin(setup);
      useGame.getState().lockDirection(0);
      useGame.getState().startPower();
      tapAt(ms, LATE[i % LATE.length]);
      expect(useGame.getState().phase).toBe("swing");
      expect(Math.abs(reading.power / POWER_MAX - powerPlace(ms, cross))).toBeLessThan(ALLOWED);
      now += 5000;
    }
  });

  it("goes by the line in the scene as long as there is no bar on the page", () => {
    begin(setup);
    const { side } = live.rhythm;
    picture = live.strokeStart * 1000 + 480;
    now = picture + 9;
    strokeTap(now);
    expect(Math.abs(0.5 - 0.5 * useGame.getState().sway - lineAt(480, cross, side))).toBeLessThan(ALLOWED);
  });

  it("draws the needle where the time of the picture puts it", () => {
    begin(setup);
    const start = live.strokeStart * 1000;
    const { side } = live.rhythm;
    for (const ms of TIMES) {
      picture = start + ms;
      now = picture + 5;
      expect(Math.abs(0.5 - 0.5 * swayNow() - lineAt(ms, cross, side))).toBeLessThan(ALLOWED);
      expect(Math.abs(powerNow() / POWER_MAX - powerPlace(ms, cross))).toBeLessThan(ALLOWED);
    }
  });
});

describe("the tap", () => {
  it("is heard and felt first, and only then the game goes on", () => {
    begin(SETUPS["the driver from the rough, the fastest one"]);
    const order: string[] = [];
    const tick = vi.spyOn(sound, "tick").mockImplementation(() => void order.push(`sound in ${useGame.getState().phase}`));
    buzz.mockImplementation(() => order.push(`buzz in ${useGame.getState().phase}`));
    tapAt(300, 20);
    expect(useGame.getState().phase).toBe("locked");
    useGame.getState().startPower();
    tapAt(300, 20);
    expect(useGame.getState().phase).toBe("swing");
    expect(order).toEqual(["sound in line", "buzz in line", "sound in power", "buzz in power"]);
    tick.mockRestore();
    buzz.mockReset();
  });

  it("does nothing while the needle stands or has only just set off", () => {
    begin(SETUPS["the putter, the slowest one"]);
    tapAt(60, 0);
    expect(useGame.getState().phase).toBe("line");
    tapAt(400, 0);
    const { sway } = useGame.getState();
    tapAt(700, 0);
    expect(useGame.getState()).toMatchObject({ phase: "locked", sway });
  });

  it("tells the hidden panel how late it came and how many pictures the needle has moved on", () => {
    const told: Tap[] = [];
    watcher.tap = (tap) => told.push(tap);
    begin(SETUPS["the putter, the slowest one"]);
    const touch = live.strokeStart * 1000 + 400;
    needle.seconds = 0.417;
    needle.drawn = [touch - 17, touch - 0.5, touch + 16];
    now = touch + 21;
    strokeTap(touch);
    expect(told).toEqual([{ at: now, late: now - touch, more: 1 }]);
  });
});

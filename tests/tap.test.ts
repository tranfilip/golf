/**
 * A tap on either bar counts at the moment and the place where the player made it. The tap comes at a known time, the
 * game hears of it later and has drawn an older picture last, and still the needle has to stop where it was at that time.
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
import { needle, reading, strokeTap } from "../src/ui/Meter.tsx";
import { loadCourse } from "./helpers.ts";

/** Largest distance allowed between the needle at the time of the tap and the recorded value, as a share of the bar. */
const ALLOWED = 0.005;
/** Milliseconds between two pictures. */
const FRAME = 1000 / 60;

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
afterEach(() => void (needle.move = null));

/** Where the needle is on its bar `ms` after it has set off, 0 at the left end and 1 at the right one. Worked out here once more, without the code of the game. */
const lineAt = (ms: number, cross: number, side: number) => 0.5 - 0.5 * side * Math.sin((Math.PI * ms) / 1000 / cross);
const powerPlace = (ms: number, cross: number) => 1 - Math.abs(1 - ((ms / 1000 / cross) % 2));

/** The page comes to `stamp`: its last picture is up to one frame old, the tap gets to the game `late` milliseconds after it was made. */
function tapAt(stamp: number, late: number): void {
  picture = stamp - ((stamp * 7) % FRAME);
  now = stamp + late;
  strokeTap(stamp);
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
/** Milliseconds a phone needs to tell the game about the tap: at once, one frame and several frames that were too much for it. */
const LATE = [0, 8, 17, 45, 90];

describe.each(Object.entries(SETUPS))("a tap at a known time with %s", (_, setup) => {
  const { cross } = setup;
  /** Times all over two rounds of the needle, none of them a multiple of a frame. */
  const TIMES = Array.from({ length: 60 }, (_, i) => 121 + (i * 4000 * cross) / 60);

  it("records the direction the needle had at that time", () => {
    let worst = 0;
    for (const [i, ms] of TIMES.entries()) {
      begin(setup);
      const drawn: number[] = [];
      needle.move = (at) => drawn.push(at);
      const { side } = live.rhythm;
      tapAt(live.strokeStart * 1000 + ms, LATE[i % LATE.length]);
      const { phase, sway } = useGame.getState();
      expect(phase).toBe("locked");
      const recorded = 0.5 - 0.5 * sway;
      worst = Math.max(worst, Math.abs(recorded - lineAt(ms, cross, side)));
      // The needle stands exactly on what was recorded.
      expect(drawn).toEqual([recorded]);
      now += 5000;
    }
    expect(worst).toBeLessThan(ALLOWED);
  });

  it("records the power the needle had at that time", () => {
    let worst = 0;
    for (const [i, ms] of TIMES.entries()) {
      begin(setup);
      useGame.getState().lockDirection(0);
      useGame.getState().startPower();
      const drawn: number[] = [];
      needle.move = (at) => drawn.push(at);
      tapAt(live.strokeStart * 1000 + ms, LATE[i % LATE.length]);
      expect(useGame.getState().phase).toBe("swing");
      const recorded = reading.power / POWER_MAX;
      worst = Math.max(worst, Math.abs(recorded - powerPlace(ms, cross)));
      expect(drawn).toEqual([recorded]);
      now += 5000;
    }
    expect(worst).toBeLessThan(ALLOWED);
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
  it("stops the needle first, then it is heard and felt, and only then the game goes on", () => {
    begin(SETUPS["the driver from the rough, the fastest one"]);
    const order: string[] = [];
    const tick = vi.spyOn(sound, "tick").mockImplementation(() => void order.push(`sound in ${useGame.getState().phase}`));
    buzz.mockImplementation(() => order.push(`buzz in ${useGame.getState().phase}`));
    needle.move = () => order.push(`needle in ${useGame.getState().phase}`);
    tapAt(live.strokeStart * 1000 + 300, 20);
    expect(useGame.getState().phase).toBe("locked");
    useGame.getState().startPower();
    tapAt(live.strokeStart * 1000 + 300, 20);
    expect(useGame.getState().phase).toBe("swing");
    expect(order).toEqual(["needle in line", "sound in line", "buzz in line", "needle in power", "sound in power", "buzz in power"]);
    tick.mockRestore();
    buzz.mockReset();
  });

  it("does nothing while the needle stands or has only just set off", () => {
    begin(SETUPS["the putter, the slowest one"]);
    tapAt(live.strokeStart * 1000 + 60, 0);
    expect(useGame.getState().phase).toBe("line");
    tapAt(live.strokeStart * 1000 + 400, 0);
    const { sway } = useGame.getState();
    tapAt(live.strokeStart * 1000 + 700, 0);
    expect(useGame.getState()).toMatchObject({ phase: "locked", sway });
  });
});

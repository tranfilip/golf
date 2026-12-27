/**
 * The mark of the hole on the gauge of the putter, tried the way a player does it: the game puts the mark on the gauge,
 * the needle is tapped right on it, the reading becomes a speed and the ball rolls over real greens of real courses.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { dist, long, type Vec2 } from "../src/game/geom.ts";
import { live } from "../src/game/live.ts";
import { useGame } from "../src/game/store.ts";
import { POWER_MAX } from "../src/game/strokeconfig.ts";
import { Surf } from "../src/game/surface.ts";
import type { Terrain } from "../src/game/terrain.ts";
import { PRESETS, type WeatherKind } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { formatDistance } from "../src/i18n/index.ts";
import { useSettings } from "../src/lib/settings.ts";
import { needle, reading, strokeTap } from "../src/ui/Meter.tsx";
import { loadCourse } from "./helpers.ts";

const LENGTHS = [1, 3, 6, 10, 15];
const course = loadCourse("hodkovicky");
const worlds = course.holes.map((h) => new HoleWorld(course, h));

let now = 1000;
beforeAll(() => {
  // Nothing is prepared in the background, and the needle stands where the test wants it.
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  vi.stubGlobal("location", { href: "http://localhost/" });
  vi.spyOn(performance, "now").mockImplementation(() => now * 1000);
  useSettings.setState({ gimme: false, skipMoves: true, realWeather: false });
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(() => void (now += 100));

type Putt = { mark: number; recorded: number; speed: number; holed: boolean; /** Metres past the hole along the line, negative when short. */ past: number; aside: number };

/** One putt from the first look at it to the ball at rest. `turn` is how far aside the player aims, `at` where the needle is stopped if not on the mark. */
function play(world: HoleWorld, ball: Vec2, { kind = "clear", turn = 0, drag = 0, at }: { kind?: WeatherKind; turn?: number; drag?: number; at?: number } = {}): Putt {
  const game = useGame.getState;
  const { pin } = world.hole;
  const round = { v: 1 as const, courseId: course.id, scores: [], strokes: 1, ball, seed: 7 };
  useGame.setState({ course, world, terrain: { topAt: (x: number, y: number) => world.topAt(x, y) } as Terrain, round, weather: PRESETS[kind], lie: Surf.Green, outcome: "rest", phase: "pause" });
  live.sim = null;
  game().resume();
  expect([game().phase, game().club]).toEqual(["aim", "putter"]);
  if (turn) game().turn(turn);
  if (drag) game().stretch(drag);
  game().startStroke();
  game().lockDirection(0);
  game().startPower();
  const { mark } = game();
  needle.seconds = ((at ?? mark) / POWER_MAX) * live.rhythm.cross;
  // The game hears of the tap a little after the last picture.
  now = live.strokeStart + needle.seconds + 0.04;
  strokeTap(now * 1000);
  expect(game().phase).toBe("swing");
  const { vx, vy } = live.pending!;
  game().impact();
  const sim = live.sim!;
  while (!sim.done) sim.step();
  const d = dist(ball, pin);
  const [c, s] = [(pin[0] - ball[0]) / d, (pin[1] - ball[1]) / d];
  const [dx, dy] = [sim.x - pin[0], sim.y - pin[1]];
  return { mark, recorded: reading.power, speed: long(vx, vy), holed: sim.captured, past: dx * c + dy * s, aside: dy * c - dx * s };
}

type Place = { world: HoleWorld; ball: Vec2; grade: number; side: number };
const KINDS = { level: [-0.003, 0.003], uphill: [0.012, 0.035], downhill: [-0.035, -0.012] } as const;

/** All places on the greens this far from the hole, with the rise on the way to it and the slope across, both in metres per metre. */
function places(d: number, turns: number): Place[] {
  return worlds.flatMap((world) => Array.from({ length: turns }, (_, i): Place[] => {
    const a = (i / turns) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const { pin } = world.hole;
    const ball: Vec2 = [pin[0] - c * d, pin[1] - s * d];
    let side = 0;
    for (let t = 0; t <= d + 0.5; t += 0.25) {
      const [x, y] = [ball[0] + c * t, ball[1] + s * t];
      if (world.surfaceAt(x, y) !== Surf.Green) return [];
      const [gx, gy] = world.topSlope(x, y);
      side = Math.max(side, Math.abs(gy * c - gx * s));
    }
    return [{ world, ball, grade: (world.height(...pin) - world.height(...ball)) / d, side }];
  }).flat());
}
/** Real putt of this length and kind that breaks the least. */
const straightest = (d: number, kind: keyof typeof KINDS): Place =>
  places(d, 180).filter((p) => p.grade >= KINDS[kind][0] && p.grade <= KINDS[kind][1]).reduce((a, b) => (b.side < a.side ? b : a));

describe("the needle stopped on the mark of the hole", () => {
  it("sends the ball into the hole or at most half a metre past it, level, uphill and downhill", () => {
    const rows: string[] = [];
    const bad: string[] = [];
    for (const weather of ["clear", "rain"] as const)
      for (const kind of ["level", "uphill", "downhill"] as const)
        for (const d of LENGTHS) {
          const { world, ball, grade } = straightest(d, kind);
          const p = play(world, ball, { kind: weather });
          const end = p.holed ? "in the hole" : `${Math.abs(p.past).toFixed(2)} m ${p.past < 0 ? "short" : "past"}`;
          const row = `| ${weather} | ${kind} | ${d} m | ${world.hole.n} | ${(grade * 100).toFixed(1)} % | ${(p.mark * 100).toFixed(1)} % | ${(p.recorded * 100).toFixed(1)} % | ${p.speed.toFixed(2)} m/s | ${end} |`;
          rows.push(row);
          if (!p.holed && !(p.past >= 0 && p.past <= 0.5)) bad.push(row);
        }
    console.log(["| weather | green | length | hole | rise | mark | recorded | speed | ball stopped |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- |", ...rows].join("\n"));
    expect(bad).toEqual([]);
  });
  it("is 100 %, whatever the green and the weather, and the needle stays where the tap has caught it", () => {
    for (const d of LENGTHS) for (const { world, ball } of places(d, 3)) for (const kind of ["clear", "snow"] as const) {
      const p = play(world, ball, { kind });
      expect(p.mark).toBe(1);
      expect(p.recorded).toBeCloseTo(1, 6);
    }
    const { world, ball } = straightest(6, "level");
    expect(play(world, ball, { at: 0.7 }).recorded).toBeCloseTo(0.7, 6);
  });
  it("is the length on the club, the very same one as on the flag", () => {
    for (const d of [2.26, 4.53, 9.96, 12.46]) for (const { world, ball } of places(d, 4)) {
      play(world, ball);
      const { putt } = useGame.getState();
      for (const units of ["m", "yd"] as const) expect(formatDistance(putt, units, "en")).toBe(formatDistance(dist(ball, world.hole.pin), units, "en"));
    }
  });
  it("means the same speed wherever the player turns and however far the ring is moved", () => {
    const { world, ball } = straightest(6, "uphill");
    const { speed } = play(world, ball);
    for (const how of [{ turn: 0.1 }, { turn: -0.3 }, { drag: 0.3 }, { drag: -0.3 }]) {
      const p = play(world, ball, how);
      expect(p.mark).toBe(1);
      expect(p.speed).toBeCloseTo(speed, 6);
    }
  });
  it("leaves only the turn of the ball to the player: from all sides there is a line that drops", () => {
    for (const d of [3, 6]) for (const { world, ball } of places(d, 4)) {
      let [turn, holed] = [0, false];
      for (let i = 0; i < 100 && !holed; i++) holed = play(world, ball, { turn: (turn = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.01) }).holed;
      expect(holed, `hole ${world.hole.n} from ${d} m, last tried ${turn}`).toBe(true);
    }
  });
});

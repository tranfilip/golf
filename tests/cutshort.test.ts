/** A stroke whose ball was still moving when the page was closed: it counts, and the ball lies where it would have stopped. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { live } from "../src/game/live.ts";
import { diary, readHole } from "../src/game/log.ts";
import { newRound, playOut, rollLuck, strike, type Round } from "../src/game/rules.ts";
import { useGame } from "../src/game/store.ts";
import { Surf } from "../src/game/surface.ts";
import type { Terrain } from "../src/game/terrain.ts";
import { PRESETS } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { useSettings } from "../src/lib/settings.ts";
import { isStarted, loadRound, loadRounds, loadWritten, saveRound } from "../src/lib/storage.ts";
import { loadCourse } from "./helpers.ts";

const course = loadCourse("hodkovicky");
const store = new Map<string, string>();
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  vi.stubGlobal("location", { href: "http://localhost/" });
  vi.stubGlobal("window", {
    localStorage: {
      get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
    },
  });
  useSettings.setState({ gimme: false, skipMoves: true, realWeather: false });
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
beforeEach(() => store.clear());

/** Stands at the ball of this round, in rain and wind, and strikes it. The ball is in the air afterwards. */
function hit(round: Round, power: number, sway: number) {
  const world = new HoleWorld(course, course.holes[round.scores.length]);
  const game = useGame.getState;
  const weather = { ...PRESETS.rain, wind: { speed: 7, to: 1.1 } };
  useGame.setState({ course, world, terrain: { topAt: (x: number, y: number) => world.topAt(x, y) } as Terrain, round, kept: null, weather, lie: Surf.Fairway, outcome: "rest", phase: "pause" });
  live.sim = null;
  game().resume();
  game().startStroke();
  game().lockDirection(sway);
  game().startPower();
  game().hit(power);
  game().impact();
  expect(game().phase).toBe("flight");
}

describe("a stroke that is cut short", () => {
  it("ends just like one that somebody has watched", async () => {
    for (const [n, power, sway] of [[0, 1, 0], [0, 1.1, 0.8], [2, 0.7, -0.4], [3, 1.2, 1], [8, 0.9, 0.2]]) {
      store.clear();
      const start: Round = { ...newRound(course.id, 7), scores: Array(n).fill(4), ball: null };
      const ball = course.holes[n].line[0];
      hit({ ...start, ball }, power, sway);
      // Here the page is closed. All that is left is what has been saved.
      const { shot, ...round } = loadRound(course.id, course.holes.length)!;
      expect(shot).toBeDefined();
      expect([round.strokes, isStarted(round), isStarted({ ...round, shot })]).toEqual([0, n > 0, true]);
      const back = playOut(new HoleWorld(course, course.holes[n]), round, shot!);

      const sim = live.sim!;
      while (!sim.done) sim.step();
      useGame.getState().shotEnded();
      // That it is over is saved a moment later. Whoever closes the page until then still has the shot itself.
      expect(loadRound(course.id, course.holes.length)!.shot).toEqual(shot);
      await vi.waitUntil(() => !loadRound(course.id, course.holes.length)!.shot);
      const watched = loadRound(course.id, course.holes.length)!;
      expect(back.round).toEqual(watched);
      expect(back.round.strokes).toBeGreaterThan(0);
      expect(back.outcome).toBe(useGame.getState().outcome);
      if (!n) expect(loadRounds()).toBe(1);
    }
  }, 30_000);

  it("is written down for the statistics once the ball has stopped", async () => {
    diary.open([], 0);
    hit({ ...newRound(course.id, 7), ball: course.holes[0].line[0] }, 1, 0);
    expect(loadRound(course.id, course.holes.length)!.shot!.club).toBe(useGame.getState().club);
    expect(loadWritten(course.id).hole).toBeUndefined();
    const sim = live.sim!;
    while (!sim.done) sim.step();
    useGame.getState().shotEnded();
    await vi.waitUntil(() => !loadRound(course.id, course.holes.length)!.shot);
    const { round, shot, club, world } = useGame.getState();
    const { strokes, weather } = readHole(loadWritten(course.id).hole, round!.strokes)!;
    expect(weather).toBe("rain");
    expect(strokes).toHaveLength(1);
    expect(strokes[0]).toMatchObject({ club, from: Surf.Tee, end: "rest", to: world!.surfaceAt(...round!.ball!) });
    expect(strokes[0].length).toBeCloseTo(shot!.length, 0);
    // Nothing of it is in the round that the game plays with.
    expect(round).not.toHaveProperty("hole");
  });

  it("finishes the hole when the ball was on its way in", () => {
    const world = new HoleWorld(course, course.holes[0]);
    const [x, y] = world.hole.pin;
    const ball: [number, number] = [x - 1, y];
    const round: Round = { ...newRound(course.id, 7), strokes: 2, ball };
    const launch = strike(world, ball, Surf.Green, "putter", 0, 1, 0, rollLuck(() => 0.5));
    const { outcome, round: next } = playOut(world, round, { launch, wind: { speed: 0, to: 0 }, weather: "clear" });
    expect(outcome).toBe("holed");
    expect(next).toMatchObject({ scores: [3], strokes: 0, ball: null });
  });

  it("is left out when what has been saved makes no sense", () => {
    const round: Round = { ...newRound(course.id, 7), strokes: 1, ball: [0, 0] };
    saveRound({ ...round, shot: { launch: null, wind: {}, weather: "lava" } as never });
    expect(loadRound(course.id, course.holes.length)).toEqual(round);
  });
});

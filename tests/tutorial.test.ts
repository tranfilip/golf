/** The tutorial is played on a real hole in the middle of a real round, and that round must not notice. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import index from "../src/game/course/index.json" with { type: "json" };
import { clubById } from "../src/game/clubs.ts";
import { puttSpot, shotSpot } from "../src/game/drill.ts";
import { dist, type Vec2 } from "../src/game/geom.ts";
import { live } from "../src/game/live.ts";
import { pinPower } from "../src/game/reach.ts";
import { advise, isGimme, type Round } from "../src/game/rules.ts";
import { useGame } from "../src/game/store.ts";
import { POWER_MAX } from "../src/game/strokeconfig.ts";
import { Surf } from "../src/game/surface.ts";
import type { Terrain } from "../src/game/terrain.ts";
import { endTutorial, nextStep, offerTutorial, startTutorial, tried, useTutorial, type Step } from "../src/game/tutorial.ts";
import { PRESETS } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { useSettings } from "../src/lib/settings.ts";
import { isNewPlayer } from "../src/lib/storage.ts";
import { loadCourse } from "./helpers.ts";

const course = loadCourse("hodkovicky");
const world = new HoleWorld(course, course.holes[0]);
const { line } = course.holes[0];

const saved = new Map<string, string>();
const game = useGame.getState;
const step = () => useTutorial.getState().step;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  vi.stubGlobal("location", { href: "http://localhost/" });
  vi.stubGlobal("navigator", { language: "cs" });
  vi.stubGlobal("window", {
    localStorage: {
      get length() { return saved.size; },
      key: (i: number) => [...saved.keys()][i] ?? null,
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => void saved.set(k, v),
      removeItem: (k: string) => void saved.delete(k),
    },
  });
  useSettings.setState({ gimme: true, skipMoves: true, realWeather: false });
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The golfer comes to the ball of this round. */
function arrive(round: Round): void {
  useGame.setState({
    course, world, terrain: { topAt: (x: number, y: number) => world.topAt(x, y) } as Terrain, round, kept: null, weather: PRESETS.clear,
    outcome: null, phase: "travel",
  });
  live.trip = null;
  live.ball = { x: (round.ball ?? line[0])[0], y: (round.ball ?? line[0])[1], z: 0, ground: 0 };
  game().arrive();
}

/** From the button to the ball at rest. */
function play(power: number): void {
  game().startStroke();
  game().lockDirection(0);
  game().startPower();
  game().hit(power);
  game().impact();
  while (!live.sim!.done) live.sim!.step();
  game().shotEnded();
  game().resume();
}

/** Does what the step asks for and goes on. */
function pass(now: Step): void {
  expect(step()).toBe(now);
  nextStep();
  expect(step(), "nothing has been tried yet").toBe(now);
  tried();
  nextStep();
}

const FRESH: Round = { v: 1, courseId: course.id, scores: [], strokes: 0, ball: null, seed: 7 };
const LATER: Round = { v: 1, courseId: course.id, scores: [], strokes: 2, ball: shotSpot(world), seed: 7 };

beforeEach(() => {
  endTutorial();
  saved.clear();
});

describe("a player is new", () => {
  it("until a course has been opened or the tutorial has been seen", () => {
    expect(isNewPlayer()).toBe(true);
    // Somebody may look at the settings and at the clothes first.
    saved.set("golfingers.settings", "{}");
    saved.set("golfingers.outfit", "{}");
    expect(isNewPlayer()).toBe(true);
    for (const trace of ["golfingers.last", "golfingers.best", "golfingers.tutorial", "golfingers.round.albatross", "odpal.best", "odpal.round.hodkovicky"]) {
      saved.clear();
      saved.set(trace, "1");
      expect(isNewPlayer(), trace).toBe(false);
    }
  });
  it("and gets the tutorial once, at the first ball", () => {
    offerTutorial();
    expect(step()).toBe(null);
    arrive(FRESH);
    expect(step()).toBe("aim");
    endTutorial();
    offerTutorial();
    arrive(FRESH);
    expect(step()).toBe(null);
  });
  it("and still gets it after leaving before the first ball was reached", () => {
    offerTutorial();
    // The course was opened, but the page was closed while the hole was being made.
    saved.set("golfingers.last", '"hodkovicky"');
    useTutorial.setState({ step: null, tried: false, wanted: false });
    offerTutorial();
    arrive(FRESH);
    expect(step()).toBe("aim");
    endTutorial();
    offerTutorial();
    arrive(FRESH);
    expect(step()).toBe(null);
  });
});

describe("the tutorial", () => {
  it.each([["at the first tee", FRESH], ["in the middle of a hole", LATER]])("leaves the round alone %s", (_, round) => {
    saved.set("golfingers.round.hodkovicky", JSON.stringify(round));
    saved.set("golfingers.best", JSON.stringify({ hodkovicky: { strokes: 90, date: "2026-01-01" } }));
    const before = new Map(saved);
    arrive(round);
    startTutorial();
    pass("aim");
    pass("club");
    expect(step()).toBe("swing");
    game().startStroke();
    expect(step()).toBe("line");
    // The arrow next to the button goes back.
    game().cancelStroke();
    expect(step()).toBe("swing");
    play(0.9);
    expect(live.ball).toMatchObject({ x: shotSpot(world)[0], y: shotSpot(world)[1] });
    pass("wind");
    pass("putt");
    expect(game()).toMatchObject({ phase: "aim", club: "putter" });
    expect(step()).toBe("roll");
    play(1);
    expect(step()).toBe("menu");
    expect(game()).toMatchObject({ phase: "aim", round, kept: null });
    pass("menu");
    expect(step()).toBe(null);
    expect(saved).toEqual(new Map([...before, ["golfingers.tutorial", "true"]]));
    expect(live.ball).toMatchObject({ x: (round.ball ?? line[0])[0], y: (round.ball ?? line[0])[1] });
  });

  it("does not count a ball that drops in", () => {
    arrive(FRESH);
    startTutorial();
    pass("aim");
    pass("club");
    play(0.5);
    pass("wind");
    pass("putt");
    game().startStroke();
    game().lockDirection(0);
    game().startPower();
    game().hit(1);
    game().impact();
    while (!live.sim!.done) live.sim!.step();
    // Whatever the slope and the luck have done to it, this one is in.
    live.sim!.events.push({ type: "holed" });
    game().shotEnded();
    expect(game().outcome).toBe("holed");
    game().resume();
    expect(game()).toMatchObject({ round: FRESH, kept: null, phase: "aim" });
    expect([...saved.keys()]).toEqual(["golfingers.tutorial"]);
  });

  it("can be left at any moment, also while a ball is in the air", () => {
    const leave: [string, () => void][] = [
      ["aim", () => {}],
      ["line", () => game().startStroke()],
      ["locked", () => (game().startStroke(), game().lockDirection(0.2))],
      ["power", () => (game().startStroke(), game().lockDirection(0.2), game().startPower())],
      ["flight", () => (game().startStroke(), game().lockDirection(0), game().startPower(), game().hit(1), game().impact())],
    ];
    for (const [phase, get] of leave) {
      arrive(LATER);
      startTutorial();
      pass("aim");
      pass("club");
      get();
      expect(game().phase).toBe(phase);
      endTutorial();
      expect(game(), phase).toMatchObject({ phase: "aim", round: LATER, kept: null });
      expect(live.sim, phase).toBe(null);
      expect(step()).toBe(null);
    }
    expect([...saved.keys()]).toEqual(["golfingers.tutorial"]);
  });

  it("can be begun again, even in the middle of itself", () => {
    arrive(LATER);
    startTutorial();
    pass("aim");
    startTutorial();
    expect(step()).toBe("aim");
    endTutorial();
    expect(game()).toMatchObject({ round: LATER, kept: null });
  });

  it("lets a stroke that counts be played to its end first", () => {
    arrive(LATER);
    game().startStroke();
    game().lockDirection(0);
    game().startPower();
    game().hit(0.6);
    game().impact();
    startTutorial();
    expect(step()).toBe(null);
    while (!live.sim!.done) live.sim!.step();
    game().shotEnded();
    const after = game().round!;
    expect(after.strokes).toBeGreaterThan(LATER.strokes);
    game().resume();
    expect(step()).toBe("aim");
    endTutorial();
    expect(game().round).toEqual(after);
  });
});

describe("the places where it is tried", () => {
  const spots = (index as { id: string }[]).map(({ id }) => {
    const c = loadCourse(id);
    const w = new HoleWorld(c, c.holes[0]);
    return { id, w, shot: shotSpot(w), putt: puttSpot(w) };
  });

  it("are good for a shot on the first hole of every course", () => {
    const tees = spots.filter(({ w, shot }) => dist(shot, w.hole.line[0]) < 0.01).map(({ id }) => id);
    for (const { id, w, shot } of spots) {
      expect(w.isOut(...shot), id).toBe(false);
      const lie = w.surfaceAt(...shot);
      const { target, club } = advise(w, shot, lie);
      if (tees.includes(id)) continue;
      expect([Surf.Fairway, Surf.Semi], id).toContain(lie);
      expect(dist(target, w.hole.pin), id).toBeLessThan(0.01);
      expect(pinPower(w, shot, lie, clubById(club)), id).toBeLessThan(POWER_MAX);
    }
    // A short hole without a fairway is played from its tee, that is no reason to worry.
    expect(tees.length).toBeLessThan(spots.length / 5);
  });
  it("are good for a putt too, and never so close that the golfer would tap it in alone", () => {
    for (const { id, w, putt } of spots) {
      expect(putt, id).not.toBe(null);
      expect(w.surfaceAt(...(putt as Vec2)), id).toBe(Surf.Green);
      expect(isGimme(w, putt as Vec2), id).toBe(false);
    }
  });
}, 60_000);

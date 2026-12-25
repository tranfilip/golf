import { beforeEach, describe, expect, it, vi } from "vitest";
import { coarser } from "../src/game/coarser.ts";
import { newRound } from "../src/game/rules.ts";
import { useGame } from "../src/game/store.ts";
import { planTerrain } from "../src/game/terrain.ts";
import { useSettings } from "../src/lib/settings.ts";
import { countRound, isLearning, LEVELS, loadLevel, loadRounds, loadSettings, saveRound, saveSettings, type Level } from "../src/lib/storage.ts";
import { DETAIL, detail, Judge, levelNow, sharpnessOf, useQuality, type Detail } from "../src/scene/quality.ts";
import { worldOf } from "./helpers.ts";

const saved = new Map<string, string>();
beforeEach(() => {
  saved.clear();
  vi.stubGlobal("navigator", { language: "cs", hardwareConcurrency: 8 });
  vi.stubGlobal("window", {
    matchMedia: () => ({ matches: true }),
    localStorage: {
      get length() { return saved.size; },
      key: (i: number) => [...saved.keys()][i] ?? null,
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => void saved.set(k, v),
      removeItem: (k: string) => void saved.delete(k),
    },
  });
  useSettings.setState({ quality: "auto", ready: true });
  useQuality.setState({ own: null, measured: false });
});

/** A device that needs so many milliseconds for a picture on each level. Every seventh picture has a hiccup and takes longer. */
type Device = Record<Level, number>;
const play = (judge: Judge, device: Device, start: Level, seconds: number, hiccup = 1.6) => {
  let level = start;
  const seen = [level];
  let settled = 0;
  for (let t = 0, i = 0; t < seconds; i++) {
    const dt = (device[level] / 1000) * (i % 7 ? 1 : hiccup);
    t += dt;
    const next = judge.look(dt);
    if (next !== level) seen.push(next);
    level = next;
    if (judge.settled) settled ||= t;
  }
  return { level, seen, settled };
};

describe("the measuring of the first seconds", () => {
  it.each([
    ["a computer that shows everything smoothly", { low: 16.6, medium: 16.6, high: 16.6 }, "high"],
    ["a phone of the middle class", { low: 14, medium: 19, high: 30 }, "medium"],
    ["an old phone", { low: 30, medium: 60, high: 120 }, "low"],
    ["a phone that is too slow for anything", { low: 90, medium: 180, high: 390 }, "low"],
  ] as const)("finds the right level for %s", (_, device, right) => {
    for (const start of LEVELS) {
      const { level, settled } = play(new Judge(start, true), device, start, 30);
      expect(level, `from ${start}`).toBe(right);
      expect(settled, `from ${start}`).toBeGreaterThan(0);
      expect(settled, `from ${start}`).toBeLessThan(9);
    }
  });
  it("leaves a phone alone that shows 30 pictures to save power, a lower level would not make it any faster", () => {
    for (const start of LEVELS) expect(play(new Judge(start, true), { low: 33.3, medium: 33.3, high: 33.3 }, start, 60, 1.05).level).toBe(start);
  });
});

describe("the watch over the rest of the game", () => {
  it("lowers the level when there are less than 30 pictures a second for long", () => {
    const { level, seen } = play(new Judge("high", false), { high: 45, medium: 36, low: 25 }, "high", 60);
    expect([level, ...seen]).toEqual(["low", "high", "medium", "low"]);
  });
  it("neither minds a short drop nor a steady 30, and never goes up again", () => {
    const judge = new Judge("medium", false);
    expect(play(judge, { low: 10, medium: 50, high: 50 }, "medium", 5).level).toBe("medium");
    expect(play(judge, { low: 10, medium: 28, high: 50 }, "medium", 120).level).toBe("medium");
    expect(play(judge, { low: 5, medium: 5, high: 5 }, "medium", 60).level).toBe("medium");
  });
});

describe("the levels", () => {
  it("save more and more, in every single way", () => {
    const cost = (d: Detail): number[] => [
      d.sharp, d.millions, ...Object.values(d.shadow), ...d.reach, d.woods, d.grass, d.plants, ...d.tufts, ...d.flora,
      d.small, -d.ground, d.bits, d.flocks, d.butterflies, d.pattern, d.mirror,
    ];
    const [low, medium, high] = LEVELS.map((l) => cost(DETAIL[l]));
    low.forEach((v, i) => expect(v < medium[i] && medium[i] < high[i], `number ${i}`).toBe(true));
  });
  it("draw a phone in its own pixels at the most, and a large screen in no more than the device can bear", () => {
    const phone = 390 * 844;
    expect(LEVELS.map((l) => sharpnessOf(DETAIL[l], phone, 3))).toEqual([1, 1.5, 2]);
    expect(LEVELS.map((l) => sharpnessOf(DETAIL[l], phone, 1))).toEqual([1, 1, 1]);
    const wall = 3840 * 2160;
    for (const l of LEVELS) expect(sharpnessOf(DETAIL[l], wall, 1)).toBeLessThanOrEqual(1);
    expect(sharpnessOf(DETAIL.low, wall, 1)).toBeGreaterThanOrEqual(0.7);
  });
  it("are the choice of the player before that of the game", () => {
    expect(loadSettings().quality).toBe("auto");
    useQuality.getState().found("low", true);
    expect([levelNow(), loadLevel()]).toEqual(["low", "low"]);
    useSettings.setState({ quality: "high" });
    expect(detail()).toBe(DETAIL.high);
    saveSettings({ ...loadSettings(), quality: "medium" });
    expect(loadSettings().quality).toBe("medium");
    // Back to the choice of the game, which measures once more.
    useSettings.setState({ quality: "auto" });
    expect([levelNow(), useQuality.getState().measured]).toEqual(["low", false]);
  });
  it("that are only being tried out are not remembered", () => {
    useQuality.getState().found("medium", false);
    expect([levelNow(), loadLevel()]).toEqual(["medium", null]);
  });
});

describe("the simpler models of the ground", () => {
  it.each([["hodkovicky", 1], ["st-andrews", 1], ["skalni-mesto", 1]] as const)("cover all of %s %i without a hole or a fold", (id, n) => {
    const world = worldOf(id, n);
    const terrain = planTerrain(world);
    const { position: p, index } = terrain.land;
    /** Area of all faces seen from above, and how many of them look down. */
    const seen = (faces: ArrayLike<number>) => {
      let [area, down] = [0, 0];
      for (let i = 0; i < faces.length; i += 3) {
        const [a, b, c] = [faces[i] * 3, faces[i + 1] * 3, faces[i + 2] * 3];
        const twice = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
        area += twice / 2;
        if (twice <= 0) down++;
      }
      return { area, down };
    };
    const full = seen(index);
    const [medium, low] = coarser(world, terrain);
    for (const faces of [medium, low]) {
      const { area, down } = seen(faces);
      expect(Math.abs(area / full.area - 1)).toBeLessThan(1e-6);
      expect(down).toBeLessThanOrEqual(full.down);
    }
    expect(medium.length).toBeLessThan(index.length * 0.85);
    expect(low.length).toBeLessThan(medium.length * 0.95);
  });
});

describe("the hints next to the controls", () => {
  const started = { ...newRound("hodkovicky", 1), strokes: 1 };
  it("are there for the first three rounds, until each of them is over", () => {
    for (let n = 1; n <= 5; n++) {
      expect(isLearning(newRound("hodkovicky", n)), `before round ${n}`).toBe(n <= 3);
      countRound();
      expect(isLearning(started), `in round ${n}`).toBe(n <= 3);
    }
  });
  it("do not come back for players who have been here before the rounds were counted", () => {
    saved.set("golfingers.best", JSON.stringify({ hodkovicky: { strokes: 80, date: "2026-01-01" }, hostivar: { strokes: 70, date: "2026-01-01" } }));
    saveRound({ ...started, courseId: "albatross" });
    expect(loadRounds()).toBe(3);
    expect(isLearning(newRound("zbraslav", 1))).toBe(false);
  });
  it("are off before a course is open", () => expect(useGame.getState().learning).toBe(false));
});

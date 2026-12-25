import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finishLoading, loaded, startLoading, useLoading } from "../src/game/loading.ts";
import { CLASSIC } from "../src/game/outfit.ts";
import { loadSettings, saveSettings } from "../src/lib/storage.ts";
import { makeStock } from "../src/scene/stock.ts";

const done = () => useLoading.getState().done;

describe("the bar on the loading screen", () => {
  beforeEach(startLoading);

  it("grows with every part, never goes back and is full only when the hole can be played", () => {
    let last = 0;
    const steps = [["stock", 0.5], ["course", 1], ["stock", 0.2], ["stock", 1], ["hole", 0.4], ["hole", 1], ["sky", 1], ["shaders", 0.5], ["shaders", 1]] as const;
    for (const [part, share] of steps) {
      loaded(part, share);
      expect(done()).toBeGreaterThanOrEqual(last);
      last = done();
    }
    expect(last).toBeGreaterThan(0.9);
    expect(last).toBeLessThan(1);
    finishLoading();
    expect(done()).toBe(1);
    loaded("shaders");
    expect(done()).toBe(1);
  });
  it("begins again with the next course", () => {
    finishLoading();
    startLoading();
    expect(done()).toBe(0);
  });
  it("hears of every step while the models are made", () => {
    for (const [part, least] of [["crew", 1], ["trees", 6]] as const) {
      const steps: number[] = [];
      makeStock(CLASSIC, part, (share) => steps.push(share));
      expect(steps.length).toBeGreaterThanOrEqual(least);
      expect(steps).toEqual([...steps].sort((a, b) => a - b));
      expect(steps.every((share) => share > 0 && share <= 1)).toBe(true);
      if (part === "trees") expect(steps.at(-1)).toBeCloseTo(1);
    }
  }, 30_000);
});

describe("skipping all ways", () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    const localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
    vi.stubGlobal("window", { localStorage });
    vi.stubGlobal("navigator", { language: "cs" });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is on for whoever comes for the first time, and the choice is remembered", () => {
    expect(loadSettings().skipMoves).toBe(true);
    saveSettings({ ...loadSettings(), skipMoves: false });
    expect(loadSettings().skipMoves).toBe(false);
    saveSettings({ ...loadSettings(), skipMoves: true });
    expect(loadSettings().skipMoves).toBe(true);
  });
  it("stays as it was for whoever has saved settings from before", () => {
    // Saved by a game that did not have the switch yet, and by the one before this, where it was off from the beginning.
    for (const old of ["golfingers.settings", "odpal.settings"]) for (const saved of [{ lang: "cs" }, { lang: "cs", skipMoves: false }]) {
      kept.clear();
      kept.set(old, JSON.stringify(saved));
      expect(loadSettings().skipMoves, `${old} ${JSON.stringify(saved)}`).toBe(false);
    }
    kept.set("golfingers.settings", JSON.stringify({ lang: "cs", skipMoves: true }));
    expect(loadSettings().skipMoves).toBe(true);
  });
});

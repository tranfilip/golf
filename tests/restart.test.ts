/** Whoever begins a round anew on the hole that is there already: the scene only notices a new place, and only then the curtain opens. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useGame } from "../src/game/store.ts";
import { useSettings } from "../src/lib/settings.ts";
import { loadCourse } from "./helpers.ts";

const course = loadCourse("hodkovicky");
const store = new Map<string, string>();
beforeAll(() => {
  vi.stubGlobal("location", { href: "http://localhost/" });
  vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => course }));
  vi.stubGlobal("window", {
    localStorage: {
      get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
    },
  });
  useSettings.setState({ gimme: false, skipMoves: true, realWeather: false });
});
afterAll(() => {
  useGame.getState().close();
  vi.unstubAllGlobals();
});

describe("a round that begins anew", () => {
  it("gets a new place each time, also on the hole that is being played", async () => {
    const game = useGame.getState;
    await game().open("hodkovicky");
    expect(game().error).toBe(false);
    let before = game().place!;
    expect(before.world.hole).toBe(course.holes[0]);
    for (let k = 0; k < 2; k++) {
      useGame.setState({ drawn: true });
      game().restart();
      expect(game().curtain).toBe(true);
      await vi.waitUntil(() => game().place !== before, { timeout: 15_000 });
      expect(game().place!.world.hole).toBe(before.world.hole);
      expect(game().drawn).toBe(false);
      before = game().place!;
    }
  }, 60_000);
});

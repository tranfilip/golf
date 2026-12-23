import { describe, expect, it, vi } from "vitest";
import cs from "../src/i18n/cs.json" with { type: "json" };
import en from "../src/i18n/en.json" with { type: "json" };
import { holdClock, nowSeconds } from "../src/game/live.ts";

describe("texts", () => {
  it("are complete in both languages, with the same blanks to fill in", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(cs).sort());
    const blanks = (s: string) => [...new Set(s.match(/\{\w+\}/g))].sort();
    for (const [key, text] of Object.entries(cs)) expect(blanks(en[key as keyof typeof en]), key).toEqual(blanks(text));
  });
});

describe("the clock of the game", () => {
  it("stands still while a panel is open and goes on from the same moment", () => {
    let ms = 5000;
    const time = vi.spyOn(performance, "now").mockImplementation(() => ms);
    const start = nowSeconds();
    ms += 2000;
    expect(nowSeconds() - start).toBeCloseTo(2);
    holdClock(true);
    ms += 60000;
    expect(nowSeconds() - start).toBeCloseTo(2);
    holdClock(true);
    ms += 1000;
    holdClock(false);
    expect(nowSeconds() - start).toBeCloseTo(2);
    ms += 500;
    expect(nowSeconds() - start).toBeCloseTo(2.5);
    time.mockRestore();
  });
});

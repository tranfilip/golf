/** Both languages have to say the same things, each in its own way. */
import { describe, expect, it } from "vitest";
import cs from "../src/i18n/cs.json" with { type: "json" };
import en from "../src/i18n/en.json" with { type: "json" };

const both = Object.keys(cs).map((key) => [key, cs[key as keyof typeof cs], en[key as keyof typeof en]] as const);

describe("the texts of the game", () => {
  it("are the same ones in both languages, with the same numbers and names to be filled in", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(cs).sort());
    const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const [key, a, b] of both) {
      expect([a, b].every((text) => text.trim()), key).toBe(true);
      expect(blanks(b), key).toEqual(blanks(a));
    }
  });

  it("put a space before the percent sign in Czech and none in English", () => {
    for (const [key, a, b] of both) {
      expect(a, key).not.toMatch(/[\d}]%/);
      expect(b, key).not.toMatch(/[\d}]\s%/);
    }
  });

  it("name no distance in metres, the player may have chosen yards", () => {
    for (const [key, a, b] of both) expect(`${a} ${b}`, key).not.toMatch(/\d\s?(m|metr\w*|metres?|yd|yard\w*)\b/i);
  });
});

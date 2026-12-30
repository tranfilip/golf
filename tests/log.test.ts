/** The strokes as they are stored: the same letters mean the same for ever, and nothing gets lost on the way there and back. */
import { describe, expect, it } from "vitest";
import { CLUBS } from "../src/game/clubs.ts";
import { DAYTIMES } from "../src/game/daylight.ts";
import { diary, isLog, MOST, readHole } from "../src/game/log.ts";
import { Surf } from "../src/game/surface.ts";
import { WEATHER_KINDS } from "../src/game/weather.ts";

describe("the strokes of a hole", () => {
  it("are stored by places that never change", () => {
    // Rounds of players are written with these. Whatever is new belongs at the end.
    expect(CLUBS.map((c) => c.id).slice(0, 15)).toEqual(["driver", "wood3", "wood5", "hybrid", "iron4", "iron5", "iron6", "iron7", "iron8", "iron9", "pw", "gw", "sw", "lw", "putter"]);
    expect(WEATHER_KINDS.slice(0, 6)).toEqual(["clear", "partly", "cloudy", "rain", "fog", "snow"]);
    expect(DAYTIMES.slice(0, 4)).toEqual(["sunrise", "day", "sunset", "night"]);
    expect(Surf).toMatchObject({ Rough: 0, Semi: 1, Fairway: 2, Fringe: 3, Green: 4, Tee: 5, Bunker: 6, Water: 7, Forest: 8, Wetland: 9, Path: 10, Field: 11, Ice: 12, Tall: 13 });
    // h, w and x stand for something else.
    expect(Math.max(...Object.values(Surf))).toBeLessThan(17);
  });

  it("can be read", () => {
    expect(readHole("110s0521s0a2h0m8", 2)).toEqual({
      weather: "partly", time: "day", wind: 2.8,
      strokes: [{ club: "driver", from: Surf.Tee, to: Surf.Fairway, end: "rest", length: 230.4 }, { club: "pw", from: Surf.Fairway, to: null, end: "holed", length: 80 }],
    });
  });

  it("are believed only when they fit to the score", () => {
    expect(readHole("110s0521s0a2h0m8", 3)).toBeNull();
    expect(readHole("110s05w1s0a2h0m8", 3)).not.toBeNull();
    for (const text of ["", "110s", "110s0521s", "z10s0521s0", "110sz521s0", "1 0s0521s0", undefined, null, 5]) expect(readHole(text, 1)).toBeNull();
    expect([isLog(""), isLog("110s0521s0"), isLog("110s"), isLog("110S0521s0")]).toEqual([true, true, false, false]);
  });

  it("are written down as they come, and go on after the page has been closed", () => {
    diary.open([], 0);
    diary.note("driver", Surf.Tee, "water", 0, 200.04, 3.1);
    const first = diary.write(0, "rain", "night");
    expect(first).toEqual({ log: [], hole: "33" + "0v" + "05w" + "1jk" });
    // Nothing new, nothing made.
    expect(diary.write(0, "clear", "day")).toBe(first);
    diary.open([], 2, structuredClone(first));
    expect(diary.write(0, "clear", "day")).toEqual(first);
    diary.note("iron7", Surf.Rough, "rest", Surf.Green, 130, 7.9);
    diary.note("putter", Surf.Green, "holed", 0, 4.2, 2);
    const { log, hole } = diary.write(1, "rain", "night");
    expect(hole).toBeUndefined();
    const read = readHole(log[0], 4)!;
    expect(read).toMatchObject({ weather: "rain", time: "night", wind: 7.9 });
    expect(read.strokes.map((s) => [s.club, s.end, s.length])).toEqual([["driver", "water", 200], ["iron7", "rest", 130], ["putter", "holed", 4.2]]);
  });

  it("are left out when some of them are not known", () => {
    // A round from before anything was written down.
    diary.open([4, 5], 1);
    diary.note("putter", Surf.Green, "holed", 0, 4, 0);
    expect(diary.write(3, "clear", "day")).toEqual({ log: ["", "", ""] });
    diary.miss();
    diary.note("putter", Surf.Green, "holed", 0, 4, 0);
    expect(diary.write(4, "clear", "day").log).toEqual(["", "", "", ""]);
    // The next hole is known again.
    diary.note("putter", Surf.Green, "holed", 0, 4, 0);
    expect(readHole(diary.write(5, "clear", "day").log[4], 1)).not.toBeNull();
  });

  it("have an end", () => {
    diary.open([], 0);
    for (let i = 0; i <= MOST; i++) diary.note("putter", Surf.Green, "rest", Surf.Green, 1, 0);
    expect(diary.write(1, "clear", "day").log).toEqual([""]);
  });
});

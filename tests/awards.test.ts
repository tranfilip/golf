/** Statistics and achievements: what follows from the rounds that have been played. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import index from "../src/game/course/index.json";
import { Surf } from "../src/game/surface.ts";
import { AWARDS, awardById, catchUp, emptyTally, type AwardId } from "../src/lib/awards.ts";
import { inRegulation, statsOf } from "../src/lib/stats.ts";
import { readHole } from "../src/game/log.ts";
import { loadPlayed, type Played } from "../src/lib/played.ts";
import { fileRounds, loadAwards, loadFinished, loadHistory, recordRound, saveRound } from "../src/lib/storage.ts";
import { takeStock, trophies, useNews } from "../src/lib/trophies.ts";
import { newRound } from "../src/game/rules.ts";
import cs from "../src/i18n/cs.json";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const b36 = (n: number, long: number) => Math.round(n).toString(36).padStart(long, "0");
const CLUB = { driver: 0, iron7: 7, pw: 10, sw: 12, putter: 14 };
type S = [club: keyof typeof CLUB, from: number, end: number | "h" | "w" | "x", metres: number];
const text = (strokes: S[], { weather = 0, time = 1, wind = 2 } = {}) =>
  b36(weather, 1) + b36(time, 1) + b36(wind * 10, 2) + strokes.map(([c, from, end, m]) => b36(CLUB[c], 1) + b36(from, 1) + (typeof end === "string" ? end : b36(end, 1)) + b36(m * 10, 3)).join("");
const { Tee, Fairway, Green, Rough, Bunker } = Surf;
const PAR4 = text([["driver", Tee, Fairway, 210], ["iron7", Fairway, Green, 120], ["putter", Green, Green, 6], ["putter", Green, "h", 1]]);
const BIRDIE4 = text([["driver", Tee, Fairway, 210], ["iron7", Fairway, Green, 120], ["putter", Green, "h", 3]]);
let n = 0;
const round = (scores: number[], part: Partial<Played> = {}): Played => ({ id: `r${n++}`, courseId: "hodkovicky", scores, pars: scores.map(() => 4), at: NOW, whole: true, ...part });
const nine = <T>(v: T): T[] => Array(9).fill(v);
const found = (rounds: Played[], courses: string[] = [], has: AwardId[] = []) => catchUp(rounds, courses, (id) => has.includes(id), null, NOW).found;

describe("statistics", () => {
  const all = [
    round(nine(4), { log: nine(PAR4), at: NOW - 40 * DAY }),
    round([3, 5, ...Array(7).fill(4)], { log: [BIRDIE4, text([["driver", Tee, "w", 150], ["driver", Tee, Rough, 240], ["pw", Rough, Green, 60], ["putter", Green, "h", 12]]), ...Array(7).fill("")], courseId: "usti" }),
    round([1, 6], { pars: [3, 5], whole: false }),
  ];

  it("count rounds, holes and results", () => {
    const s = statsOf(all, null);
    expect([s.rounds, s.holes, s.logged, s.aces]).toEqual([2, 20, 11, 1]);
    expect(s.results).toEqual({ eagle: 1, birdie: 1, par: 16, bogey: 2, worse: 0 });
    expect(s.best).toMatchObject({ strokes: 36, toPar: 0 });
    expect(s.mean).toEqual({ strokes: 36, toPar: 0 });
    expect(s.byPar).toEqual({ 3: { sum: 1, n: 1 }, 4: { sum: 72, n: 18 }, 5: { sum: 6, n: 1 } });
  });

  it("know the strokes", () => {
    const s = statsOf(all, null);
    expect(s.fairways).toEqual({ n: 10, of: 11 });
    expect(s.greens).toEqual({ n: 10, of: 11 });
    expect(s.putts).toEqual({ sum: 20, n: 11 });
    // Neither the one that has got lost nor the second one from the tee is the drive of that hole.
    expect([s.drive, s.putt]).toEqual([210, 12]);
    expect([s.water, s.out]).toEqual([{ n: 1, of: 43 }, { n: 0, of: 43 }]);
  });

  it("can be about one course", () => {
    expect(statsOf(all, "usti")).toMatchObject({ rounds: 1, holes: 9 });
    expect(statsOf([], null)).toMatchObject({ rounds: 0, best: null, mean: null, trend: [] });
  });

  it("count a green only when two putts for a par are left", () => {
    const h = (strokes: S[], score: number) => readHole(text(strokes), score)!;
    expect(inRegulation(h([["iron7", Tee, Green, 120], ["putter", Green, "h", 5]], 2), 3)).toBe(true);
    expect(inRegulation(h([["iron7", Tee, Bunker, 120], ["sw", Bunker, Green, 5], ["putter", Green, "h", 5]], 3), 3)).toBe(false);
    expect(inRegulation(h([["driver", Tee, "x", 120], ["driver", Tee, Green, 250], ["putter", Green, "h", 5]], 4), 4)).toBe(false);
    expect(inRegulation(h([["iron7", Tee, "h", 120]], 1), 3)).toBe(true);
  });
});

describe("achievements", () => {
  it("are about thirty in three tiers, each with its texts", () => {
    expect(AWARDS.length).toBe(33);
    expect(new Set(AWARDS.map((a) => a.tier)).size).toBe(3);
    for (const { id } of AWARDS) expect(id).toMatch(/^[a-z][a-z0-9-]{1,29}$/);
    expect(awardById("nonsense")).toBeUndefined();
    for (const a of AWARDS) {
      const [value, goal] = a.progress(emptyTally());
      expect([value, goal >= 1], a.id).toEqual([0, true]);
    }
    expect(Object.keys(cs).filter((key) => /^award\.[^.]+$/.test(key))).toEqual(AWARDS.map((a) => `award.${a.id}`));
  });

  it("follow from a round", () => {
    expect(Object.keys(found([round(nine(4), { log: nine(PAR4) })]))).toEqual(["par", "round", "pars-3", "dry", "no-bogey", "pars-9"]);
    expect(found([round([...Array(8).fill(4), 3], { log: [...Array(8).fill(PAR4), BIRDIE4] })])).toMatchObject({ birdie: NOW, "under-par": NOW });
    expect(Object.keys(found([round([6, 6], { whole: false })]))).toEqual([]);
    // Six holes are not enough for a whole round without a bogey.
    expect(Object.keys(found([round([3, 3, 3], { pars: [3, 3, 3] })]))).toEqual(["par", "round", "pars-3"]);
  });

  it("follow from single strokes", () => {
    const one = (strokes: S[], score: number, par = 4, sky = {}) => Object.keys(found([round([score], { pars: [par], log: [text(strokes, sky)], whole: false })]));
    expect(one([["driver", Tee, Fairway, 281], ["pw", Fairway, "h", 101]], 2)).toEqual(expect.arrayContaining(["eagle", "drive-220", "drive-250", "drive-280", "chip-in", "shot-100"]));
    expect(one([["iron7", Tee, "h", 120]], 1, 3)).toEqual(["par", "birdie", "eagle", "ace"]);
    expect(one([["driver", Tee, "h", 250]], 1)).toEqual(expect.arrayContaining(["ace", "albatross", "drive-250"]));
    expect(one([["iron7", Tee, Bunker, 120], ["sw", Bunker, Green, 10], ["putter", Green, "h", 10]], 3, 3)).toEqual(["par", "putt-5", "sand", "putt-10"]);
    expect(one([["iron7", Tee, Bunker, 120], ["sw", Bunker, Green, 10], ["putter", Green, Green, 10], ["putter", Green, "h", 1]], 4, 3)).toEqual([]);
    expect(one([["iron7", Tee, Green, 120], ["putter", Green, Green, 10], ["putter", Green, "h", 1]], 3, 3, { wind: 8 })).toEqual(["par", "wind"]);
    expect(one([["iron7", Tee, Green, 120], ["putter", Green, Green, 10], ["putter", Green, "h", 1]], 3, 3, { wind: 7.9 })).toEqual(["par"]);
    // Off the fringe with the putter is a long putt and no chip.
    expect(one([["iron7", Tee, Surf.Fringe, 120], ["putter", Surf.Fringe, "h", 21]], 2, 3)).toEqual(expect.arrayContaining(["putt-20"]));
    expect(one([["iron7", Tee, Surf.Fringe, 120], ["putter", Surf.Fringe, "h", 21]], 2, 3)).not.toContain("chip-in");
  });

  it("remember the day, and are given once", () => {
    const rounds = [round([6, 4], { at: 5, whole: false }), round([4, 3], { at: 9, whole: false })];
    expect(found(rounds)).toMatchObject({ par: 5, birdie: 9 });
    expect(found(rounds, [], ["par"])).not.toHaveProperty("par");
  });

  it("collect weathers and courses", () => {
    const sky = (weather: number) => text([["iron7", Tee, "h", 120]], { weather });
    const run = (...kinds: number[]) => awardById("weathers")!.progress(catchUp([round(kinds.map(() => 1), { log: kinds.map(sky), whole: false })], [], () => false).tally);
    expect(run(0, 1)).toEqual([1, 5]);
    expect(run(1, 2, 3, 4, 5)).toEqual([5, 5]);
    const czech = index.filter((c) => c.country === "CZ" && !("series" in c)).map((c) => c.id);
    expect(found([], czech)).toEqual({ czech: NOW });
    expect(found([], czech.slice(1))).toEqual({});
    expect(found([], ["kinsale", "carnoustie"])).toEqual({});
    expect(found([], ["kinsale", "ballybunion"])).toEqual({ country: NOW });
    expect(found([], index.filter((c) => "series" in c).map((c) => c.id))).toEqual({ originals: NOW });
  });
});

describe("the player on this device", () => {
  const disk = new Map<string, string>();
  beforeEach(() => {
    disk.clear();
    vi.useFakeTimers();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k),
        key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; },
      },
    });
  });
  const pars = index.find((c) => c.id === "hodkovicky")!.pars;

  it("gets what has been reached before without a word", () => {
    recordRound("hodkovicky", pars, pars);
    trophies.begin("hodkovicky");
    expect(loadAwards()).toHaveProperty("no-bogey");
    expect(useNews.getState().waiting).toEqual([]);
  });

  it("keeps the award for the made up courses when one more of them comes", () => {
    const made = index.filter((c) => "series" in c);
    for (const c of made.slice(0, -1)) recordRound(c.id, c.pars, c.pars);
    expect(takeStock().awards).not.toHaveProperty("originals");
    // Got when there were only six of them.
    disk.set("golfingers.awards", JSON.stringify({ originals: { at: 5 } }));
    trophies.begin("hodkovicky");
    expect(loadAwards()).toMatchObject({ originals: { at: 5 } });
  });

  it("is told of new ones a moment after the hole, and each of them comes once", () => {
    trophies.begin("hodkovicky");
    const first = { ...newRound("hodkovicky"), scores: [pars[0]] };
    trophies.hole(first, pars, [""]);
    expect(useNews.getState().waiting).toEqual([]);
    vi.runAllTimers();
    expect(useNews.getState().waiting).toEqual(["par"]);
    expect(loadAwards()).toHaveProperty("par");
    trophies.hole({ ...first, scores: [pars[0], pars[1] - 1] }, pars, ["", ""]);
    trophies.now();
    expect(useNews.getState().round).toEqual(["par", "birdie"]);
    // The rarest of those that come together goes first.
    trophies.hole({ ...first, scores: [pars[0], pars[1] - 1, 1] }, pars, ["", "", ""]);
    trophies.now();
    expect(useNews.getState().round.slice(2)).toEqual(["ace", "albatross", "eagle", "birdies-2", "pars-3"]);
    trophies.anew();
    expect(useNews.getState().round).toEqual([]);
    trophies.hole(first, pars, [""]);
    trophies.now();
    expect(useNews.getState().round).toEqual([]);
  });

  it("goes on with an open round, and holes of a round that was begun anew count too", () => {
    saveRound({ ...newRound("hodkovicky"), scores: [pars[0], pars[1]] });
    recordRound("usti", [4, 4], [4, 4], undefined, true);
    expect(loadPlayed().map((r) => [r.courseId, r.whole])).toEqual([["usti", false], ["hodkovicky", false]]);
    trophies.begin("hodkovicky");
    trophies.hole({ ...newRound("hodkovicky"), scores: pars.slice(0, 3) }, pars, ["", "", ""]);
    trophies.now();
    // Three in a row, two of them from before.
    expect(useNews.getState().waiting).toEqual(["pars-3"]);
    expect(takeStock().tally).toMatchObject({ rounds: 0, pars: 4 });
  });

  it("has new rounds in a small list until there are more of them", () => {
    for (let i = 0; i < 5; i++) recordRound("a", [4], [4]);
    fileRounds();
    expect(loadFinished()).toHaveLength(5);
    recordRound("a", [4], [4]);
    fileRounds();
    expect(loadFinished()).toHaveLength(0);
    expect(loadHistory()).toHaveLength(6);
  });
});

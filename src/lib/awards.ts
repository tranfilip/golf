/**
 * The achievements: which there are and what somebody has to do for them. All of them follow from the rounds that have been
 * played, so they can be worked out at any time, also for rounds from before there were any. What a player has once stays.
 */
import index from "@/game/course/index.json";
import type { CourseSummary } from "@/game/course/types";
import { readHole } from "@/game/log";
import { Surf } from "@/game/surface";
import { WEATHER_KINDS, type WeatherKind } from "@/game/weather";
import type { Played } from "./played";
import { driveOn, inRegulation, lastPutt } from "./stats";

export const TIERS = ["bronze", "silver", "gold"] as const;
export type Tier = (typeof TIERS)[number];

/** What is counted for the achievements. Holes and rounds are put to it one after the other, in the order they were played in. */
export type Tally = {
  pars: number; birdies: number; eagles: number; albatrosses: number; aces: number;
  rounds: number; underPar: number; clean: number; dry: number;
  /** Holes. */
  rain: number; night: number;
  chips: number; sand: number;
  /** The best there has been, in metres or m/s. */
  drive: number; putt: number; shot: number; wind: number;
  /** Most of them in a row within a round, and most of them in a round. */
  parRun: number; birdieRun: number; greens: number;
  weathers: Set<WeatherKind>; courses: Set<string>;
  /** The round that is being played. */
  now: { holes: number; toPar: number; pars: number; birdies: number; greens: number; bogeys: number; dry: boolean };
};
const begun = (): Tally["now"] => ({ holes: 0, toPar: 0, pars: 0, birdies: 0, greens: 0, bogeys: 0, dry: true });
export const emptyTally = (): Tally => ({
  pars: 0, birdies: 0, eagles: 0, albatrosses: 0, aces: 0, rounds: 0, underPar: 0, clean: 0, dry: 0, rain: 0, night: 0, chips: 0, sand: 0,
  drive: 0, putt: 0, shot: 0, wind: 0, parRun: 0, birdieRun: 0, greens: 0, weathers: new Set(), courses: new Set(), now: begun(),
});

/** A round on a course with fewer holes is not enough for what has to be kept up for a whole round. */
const ROUND = 9;

export function startRound(t: Tally): void {
  t.now = begun();
}
export function addHole(t: Tally, score: number, par: number, text: string | undefined): void {
  const { now } = t;
  const d = score - par;
  now.holes++;
  now.toPar += d;
  if (d <= 0) t.pars++;
  if (d <= -1) t.birdies++;
  if (d <= -2) t.eagles++;
  if (d <= -3) t.albatrosses++;
  if (score === 1) t.aces++;
  if (d > 0) now.bogeys++;
  now.pars = d <= 0 ? now.pars + 1 : 0;
  now.birdies = d <= -1 ? now.birdies + 1 : 0;
  t.parRun = Math.max(t.parRun, now.pars);
  t.birdieRun = Math.max(t.birdieRun, now.birdies);
  const hole = readHole(text, score);
  if (!hole) {
    // Nobody knows where the ball has been.
    now.dry = false;
    return;
  }
  const last = hole.strokes[hole.strokes.length - 1];
  t.weathers.add(hole.weather);
  if (hole.weather === "rain") t.rain++;
  if (hole.time === "night") t.night++;
  t.wind = Math.max(t.wind, hole.wind);
  t.drive = Math.max(t.drive, driveOn(hole, par) ?? 0);
  t.putt = Math.max(t.putt, lastPutt(hole) ?? 0);
  if (last.end === "holed" && last.club !== "putter" && last.from !== Surf.Green && last.from !== Surf.Tee) {
    t.chips++;
    t.shot = Math.max(t.shot, last.length);
  }
  if (d <= 0 && hole.strokes.some((s) => s.from === Surf.Bunker)) t.sand++;
  if (hole.strokes.some((s) => s.end === "water")) now.dry = false;
  if (inRegulation(hole, par)) t.greens = Math.max(t.greens, ++now.greens);
}
/** All holes of the course are over. */
export function endRound(t: Tally, courseId: string): void {
  const { now } = t;
  t.rounds++;
  t.courses.add(courseId);
  if (now.holes < ROUND) return;
  if (now.toPar < 0) t.underPar++;
  if (!now.bogeys) t.clean++;
  if (now.dry) t.dry++;
}

const COURSES = index as CourseSummary[];
const idsOf = (is: (c: CourseSummary) => boolean) => COURSES.filter(is).map((c) => c.id);
/** Most of the made-up courses are in Czechia too, but they are a series of their own. */
const CZECH = idsOf((c) => c.country === "CZ" && !c.series);
const ORIGINALS = idsOf((c) => c.series === "originals");
/** Countries abroad with more than one course: with a single one there would be nothing to collect. */
const ABROAD = [...new Set(COURSES.map((c) => c.country))].filter((country) => country && country !== "CZ").map((country) => idsOf((c) => c.country === country)).filter((ids) => ids.length > 1);
/** The game shows a clear and a partly cloudy sky as two weathers, for a collection they are one. */
const SKIES = WEATHER_KINDS.filter((k) => k !== "partly");

type Progress = [value: number, goal: number];
const played = (t: Tally, ids: string[]): Progress => [ids.filter((id) => t.courses.has(id)).length, ids.length];

export type Award = {
  id: AwardId; tier: Tier;
  /** How far somebody has got. It is done when the value has reached the goal. */
  progress(t: Tally): Progress;
  /** The numbers are lengths in metres or speeds of the wind. Without it they are counted. */
  unit?: "metres" | "wind";
};
type Row = [tier: Tier, value: (t: Tally) => number | Progress, goal?: number, unit?: Award["unit"]];
/** The names are stored on the devices and in the accounts, so they must never change. */
const ALL = {
  par: ["bronze", (t) => t.pars],
  birdie: ["bronze", (t) => t.birdies],
  round: ["bronze", (t) => t.rounds],
  "drive-220": ["bronze", (t) => t.drive, 220, "metres"],
  "putt-5": ["bronze", (t) => t.putt, 5, "metres"],
  "pars-3": ["bronze", (t) => t.parRun, 3],
  dry: ["bronze", (t) => t.dry],
  rain: ["bronze", (t) => t.rain, 9],
  night: ["bronze", (t) => t.night, 9],
  wind: ["bronze", (t) => t.wind, 8, "wind"],
  eagle: ["silver", (t) => t.eagles],
  "under-par": ["silver", (t) => t.underPar],
  "rounds-10": ["silver", (t) => t.rounds, 10],
  "birdies-2": ["silver", (t) => t.birdieRun, 2],
  "chip-in": ["silver", (t) => t.chips],
  sand: ["silver", (t) => t.sand],
  "drive-250": ["silver", (t) => t.drive, 250, "metres"],
  "putt-10": ["silver", (t) => t.putt, 10, "metres"],
  "greens-10": ["silver", (t) => t.greens, 10],
  weathers: ["silver", (t) => [SKIES.filter((k) => t.weathers.has(k) || (k === "clear" && t.weathers.has("partly"))).length, SKIES.length]],
  originals: ["silver", (t) => played(t, ORIGINALS)],
  // The country that is the closest to being complete.
  country: ["silver", (t) => ABROAD.map((ids) => played(t, ids)).reduce((a, b) => (b[0] / b[1] > a[0] / a[1] ? b : a))],
  ace: ["gold", (t) => t.aces],
  albatross: ["gold", (t) => t.albatrosses],
  "no-bogey": ["gold", (t) => t.clean],
  "pars-9": ["gold", (t) => t.parRun, 9],
  "birdies-3": ["gold", (t) => t.birdieRun, 3],
  "birdies-100": ["gold", (t) => t.birdies, 100],
  "drive-280": ["gold", (t) => t.drive, 280, "metres"],
  "putt-20": ["gold", (t) => t.putt, 20, "metres"],
  "shot-100": ["gold", (t) => t.shot, 100, "metres"],
  "rounds-100": ["gold", (t) => t.rounds, 100],
  czech: ["gold", (t) => played(t, CZECH)],
} satisfies Record<string, Row>;
export type AwardId = keyof typeof ALL;

export const AWARDS: readonly Award[] = (Object.entries(ALL) as [AwardId, Row][]).map(([id, [tier, value, goal = 1, unit]]) => ({
  id, tier, unit,
  progress(t) {
    const v = value(t);
    return typeof v === "number" ? [v, goal] : v;
  },
}));
const BY_ID = new Map<string, Award>(AWARDS.map((a) => [a.id, a]));
/** Undefined for one that only a newer version of the game knows. */
export const awardById = (id: string): Award | undefined => BY_ID.get(id);
/** Lengths and the wind are kept in tenths, so that is how exactly they are compared. */
export const reached = ([value, goal]: Progress): boolean => value + 1e-6 >= goal;

/** Achievements that somebody has reached and is not known to have. */
export const earned = (t: Tally, has: (id: AwardId) => boolean): AwardId[] => AWARDS.filter((a) => !has(a.id) && reached(a.progress(t))).map((a) => a.id);

/**
 * Goes through all that has been played.
 * @param rounds the oldest first
 * @param courses courses that must have been played because there is a best score, even if the round itself is not known any more
 * @param has achievements that the player has already
 * @param open the round that will go on, it counts as the last one
 * @returns the tally, and new achievements with the day of the round they were reached in
 */
export function catchUp(rounds: readonly Played[], courses: readonly string[], has: (id: AwardId) => boolean, open?: Played | null, now = Date.now()): { tally: Tally; found: Partial<Record<AwardId, number>> } {
  const tally = emptyTally();
  const found: Partial<Record<AwardId, number>> = {};
  const look = (at: number) => {
    for (const id of earned(tally, (id) => has(id) || id in found)) found[id] = at;
  };
  const add = (r: Played) => {
    startRound(tally);
    r.scores.forEach((score, i) => addHole(tally, score, r.pars[i], r.log?.[i]));
    if (r.whole) endRound(tally, r.courseId);
    look(r.at);
  };
  for (const r of rounds) if (r.id !== open?.id) add(r);
  for (const id of courses) tally.courses.add(id);
  look(now);
  startRound(tally);
  if (open) add(open);
  return { tally, found };
}

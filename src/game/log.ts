/**
 * What happened on a hole, stroke by stroke, in as few letters as possible: this is what statistics, achievements and one day
 * the tables of the best players are made of. It is stored on the device and in the account, see supabase/migrations.
 *
 * A hole is one text of letters and digits. All numbers have the base 36:
 *
 *   weather, time of the day, strongest wind in tenths of m/s (2)     for the hole
 *   club, ground it was played from, end, length in decimetres (3)    for every stroke
 *
 * The end is the ground on which the ball has come to rest, or h for holed, w for water and x for out of bounds. The last two cost
 * a penalty stroke. So "110s0521s0a2h0m8" is an eagle on a partly cloudy day: a drive of 230 m to the fairway, and a pitching
 * wedge from there into the hole. Whether the fairway or the green was hit and how many putts there were follows from that and
 * is not stored. An empty text is a hole of which only the score is known.
 *
 * Clubs, grounds, weathers and times go by their place in CLUBS, Surf, WEATHER_KINDS and DAYTIMES. What is stored must always
 * mean the same, so new ones may only be added at the end of those, see tests/log.test.ts.
 */
import { CLUBS, type ClubId } from "./clubs.ts";
import { DAYTIMES, type Daytime } from "./daylight.ts";
import type { Outcome } from "./rules.ts";
import { Surf, type SurfId } from "./surface.ts";
import { WEATHER_KINDS, type WeatherKind } from "./weather.ts";

export type Stroke = { club: ClubId; from: SurfId; /** Null when the ball did not come to rest on the course. */ to: SurfId | null; end: Outcome; /** Metres. */ length: number };
export type HoleLog = { weather: WeatherKind; time: Daytime; /** m/s */ wind: number; strokes: Stroke[] };

const BASE = 36;
/** Digits for the ends that are not a ground. */
const HOLED = parseInt("h", BASE);
const WATER = parseInt("w", BASE);
const OUT = parseInt("x", BASE);
const HEAD = 4;
const EACH = 6;
/** Whoever needs more strokes than this for a hole has only the score of it kept. The database takes no more either. */
export const MOST = 40;
const SHAPE = new RegExp(`^[0-9a-z]{${HEAD}}(?:[0-9a-z]{${EACH}}){1,${MOST}}$`);
const digits = (n: number, long: number) => Math.min(BASE ** long - 1, Math.max(0, Math.round(n))).toString(BASE).padStart(long, "0");

/** What the database takes as the strokes of a hole. */
export const isLog = (text: unknown): text is string => text === "" || (typeof text === "string" && SHAPE.test(text));

/** What a stroke costs. */
export const costOf = (s: Stroke): number => (s.end === "water" || s.end === "out" ? 2 : 1);

const GROUNDS = new Set<number>(Object.values(Surf));

/** A number out of a text that is known to have only digits. Hundreds of rounds have tens of thousands of them, and this is quicker than `parseInt`. */
function numberIn(text: string, at: number, long: number): number {
  let n = 0;
  for (let i = at; i < at + long; i++) {
    const c = text.charCodeAt(i);
    n = n * BASE + (c > 96 ? c - 87 : c - 48);
  }
  return n;
}

/** @param strokes the score, so that a log that belongs to something else is never believed. Null where nothing is known. */
export function readHole(text: unknown, strokes: number): HoleLog | null {
  if (typeof text !== "string" || !SHAPE.test(text)) return null;
  const [weather, time] = [WEATHER_KINDS[numberIn(text, 0, 1)], DAYTIMES[numberIn(text, 1, 1)]];
  if (!weather || !time) return null;
  const all: Stroke[] = [];
  let sum = 0;
  for (let at = HEAD; at < text.length; at += EACH) {
    const club = CLUBS[numberIn(text, at, 1)]?.id;
    const [from, to] = [numberIn(text, at + 1, 1), numberIn(text, at + 2, 1)];
    const end: Outcome = to === HOLED ? "holed" : to === WATER ? "water" : to === OUT ? "out" : "rest";
    if (!club || !GROUNDS.has(from) || (end === "rest" && !GROUNDS.has(to))) return null;
    const stroke: Stroke = { club, from: from as SurfId, to: end === "rest" ? (to as SurfId) : null, end, length: numberIn(text, at + 3, 3) / 10 };
    all.push(stroke);
    sum += costOf(stroke);
  }
  return sum === strokes ? { weather, time, wind: numberIn(text, 2, 2) / 10, strokes: all } : null;
}

/** What is saved with a round: all holes that are over, and the one that is being played as far as it is known. */
export type Written = { log: string[]; hole?: string };

const PLACE = Object.fromEntries(CLUBS.map((c, i) => [c.id, i])) as Record<ClubId, number>;

/**
 * The round that is being played. A stroke only leaves a few numbers here, in places that have been there from the start, so that
 * nothing is made while the ball is on its way. They become a text when the round is saved, a moment after the ball has stopped.
 */
const pad = { n: 0, /** Whether nothing is missing. */ whole: true, wind: 0, club: new Uint8Array(MOST), from: new Uint8Array(MOST), end: new Uint8Array(MOST), length: new Uint16Array(MOST) };
let over: string[] = [];
let last: Written = { log: over };
let fresh = false;

function clean(whole = true): void {
  pad.n = pad.wind = 0;
  pad.whole = whole;
}
function hole(weather: WeatherKind, time: Daytime): string {
  if (!pad.whole || !pad.n) return "";
  let text = digits(WEATHER_KINDS.indexOf(weather), 1) + digits(DAYTIMES.indexOf(time), 1) + digits(pad.wind * 10, 2);
  for (let i = 0; i < pad.n; i++) text += digits(pad.club[i], 1) + digits(pad.from[i], 1) + digits(pad.end[i], 1) + digits(pad.length[i], 3);
  return text;
}

export const diary = {
  /** Goes on with a round. What does not fit to its scores is left out. */
  open(scores: readonly number[], strokes: number, saved?: Partial<Written> | null): void {
    over = scores.map((score, i) => (readHole(saved?.log?.[i], score) ? saved!.log![i] : ""));
    const now = strokes ? readHole(saved?.hole, strokes) : null;
    clean(!strokes || !!now);
    for (const s of now?.strokes ?? []) diary.note(s.club, s.from, s.end, s.to ?? 0, s.length, now!.wind);
    last = { log: over, ...(now && { hole: saved!.hole }) };
    fresh = false;
  },

  /** A stroke is over. */
  note(club: ClubId, from: SurfId, end: Outcome, to: SurfId | 0, metres: number, wind: number): void {
    fresh = true;
    const i = pad.n;
    if (i >= MOST) pad.whole = false;
    if (!pad.whole) return;
    pad.club[i] = PLACE[club];
    pad.from[i] = from;
    pad.end[i] = end === "holed" ? HOLED : end === "water" ? WATER : end === "out" ? OUT : to;
    pad.length[i] = Math.round(metres * 10);
    if (wind > pad.wind) pad.wind = wind;
    pad.n++;
  },

  /** There has been a stroke that nobody knows anything about. */
  miss(): void {
    fresh = true;
    pad.whole = false;
  },

  /**
   * The round as it is saved. Without a new stroke it is the very same thing as before.
   * @param holes how many of them are over
   */
  write(holes: number, weather: WeatherKind, time: Daytime): Written {
    if (!fresh && over.length === holes) return last;
    fresh = false;
    if (over.length !== holes) {
      // The hole that has just been finished comes last. If there are gaps before it, nothing is known about them.
      over = Array.from({ length: holes }, (_, i) => over[i] ?? (i === holes - 1 ? hole(weather, time) : ""));
      clean();
      return (last = { log: over });
    }
    const text = hole(weather, time);
    return (last = text ? { log: over, hole: text } : { log: over });
  },
};

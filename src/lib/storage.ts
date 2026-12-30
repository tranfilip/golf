/**
 * Everything the game remembers lives in localStorage, with an account or without one. What belongs to the player and not to the
 * device carries `at`, the moment of its last change in milliseconds, so that account/merge.ts knows what is newer.
 */
import { DAYTIMES, type Daytime } from "@/game/daylight";
import { CLUBS } from "@/game/clubs";
import type { Written } from "@/game/log";
import { mend, type Keys, type Outfit } from "@/game/outfit";
import type { Round, Shot } from "@/game/rules";
import { WEATHER_CHOICE, WEATHER_KINDS, type Weather, type WeatherChoice } from "@/game/weather";
import { langOf } from "./address";
import { timed } from "./watcher";

const PREFIX = "golfingers.";
/** The game used to have another name. Rounds and best scores saved under it are still found. */
const OLD_PREFIX = "odpal.";
export const KEY = {
  settings: "settings",
  best: "best",
  outfit: "outfit",
  last: "last",
  tutorial: "tutorial",
  // What was saved as "level" and "budget" belongs to other levels than those there are now.
  level: "tier",
  pixels: "allowance",
  modest: "modest",
  rounds: "rounds",
  history: "history",
  // Rounds that have just been finished and wait to be put to all others, see `recordRound`.
  finished: "finished",
  awards: "awards",
  owner: "owner",
  away: "away",
  round: (courseId: string) => `round.${courseId}`,
  weather: (courseId: string) => `weather.${courseId}`,
};

export type Lang = "cs" | "en";
export type Units = "m" | "yd";
/** The main volume and the groups of sounds below it. */
export const CHANNELS = ["master", "music", "effects", "ambience"] as const;
export type Channel = (typeof CHANNELS)[number];
/** `level` goes from 0 to 100. A channel that is switched off remembers where its slider was. */
export type Volumes = Record<Channel, { on: boolean; level: number }>;
export const VOLUMES: Volumes = {
  master: { on: true, level: 100 },
  music: { on: true, level: 40 },
  effects: { on: true, level: 80 },
  ambience: { on: true, level: 30 },
};

/** Levels of the graphics, from the simplest to the finest one. With "auto" the game finds out what the device can do. */
export const LEVELS = ["low", "medium", "high"] as const;
export type Level = (typeof LEVELS)[number];
export const QUALITIES = ["auto", ...LEVELS] as const;
export type Quality = (typeof QUALITIES)[number];

export type Settings = {
  lang: Lang;
  units: Units;
  volumes: Volumes;
  /** A ball that stops right next to the hole is tapped in without asking. */
  gimme: boolean;
  /** Nobody is seen walking or driving, neither to the ball nor to the next tee. */
  skipMoves: boolean;
  /** Ribbon along the way of a flying ball. */
  tracer: boolean;
  /** Weather and light as they are at the course right now. Without it the two below hold. */
  realWeather: boolean;
  daytime: Daytime;
  weather: WeatherChoice;
  quality: Quality;
};
export type Best = { strokes: number; date: string };

export function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + key) ?? window.localStorage.getItem(OLD_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** @returns whether it has been saved */
export function write(key: string, value: unknown): boolean {
  try {
    timed("save", () => {
      if (value === null) window.localStorage.removeItem(PREFIX + key);
      else window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
      window.localStorage.removeItem(OLD_PREFIX + key);
    });
    return true;
  } catch {
    // Private mode or a full disk: the game goes on, it just will not remember.
    return false;
  }
}

/** Endings of all names in the storage that begin like this. */
export function namesOf(start: string): string[] {
  const names = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i) ?? "");
  return [...new Set(names.flatMap((name) => [PREFIX, OLD_PREFIX].filter((p) => name.startsWith(p + start)).map((p) => name.slice(p.length + start.length))))];
}

/** Something the player has changed, with the moment of it. What was saved before there were accounts has none. */
export type Dated<T> = T & { at?: number };
const dated = <T extends object>(value: T): Dated<T> => ({ ...value, at: Date.now() });

/**
 * What a slider that has been moved to `level` leaves. At 0 the group is off, and like after its button the volume from before is kept for later.
 * @param before the volume when the hand took hold of the slider, not the last one on the way down
 */
export const slideTo = (level: number, before: number): { on: boolean; level: number } => (level > 0 ? { on: true, level } : { on: false, level: before });

/** There used to be a single switch for all sounds. Whoever had it off still has the main volume off. */
function loadVolumes(saved: Partial<Settings> & { sound?: boolean }): Volumes {
  const one = (c: Channel) => {
    const { on, level } = saved.volumes?.[c] ?? { on: c !== "master" || saved.sound !== false, level: NaN };
    return { on: on !== false, level: Number.isFinite(level) ? Math.min(100, Math.max(0, level)) : VOLUMES[c].level };
  };
  return Object.fromEntries(CHANNELS.map((c) => [c, one(c)])) as Volumes;
}

export function loadSettings(): Settings {
  const own = read<Partial<Settings>>(KEY.settings);
  const saved = own ?? {};
  // The English address is for whoever wants English, the other one asks the browser. A search engine gets what the address promises.
  const page = langOf(globalThis.location?.pathname ?? "/");
  const plain = page === "en" || /bot|crawl|spider/i.test(navigator.userAgent ?? "");
  const browser: Lang = plain ? page : navigator.language.toLowerCase().match(/^(cs|sk)/) ? "cs" : "en";
  return {
    lang: saved.lang === "cs" || saved.lang === "en" ? saved.lang : browser,
    units: saved.units === "yd" ? "yd" : "m",
    volumes: loadVolumes(saved),
    gimme: saved.gimme !== false,
    // It used to be off unless somebody turned it on. Whoever has saved settings from then keeps it that way.
    skipMoves: own ? own.skipMoves === true : true,
    tracer: saved.tracer !== false,
    realWeather: saved.realWeather !== false,
    daytime: DAYTIMES.find((t) => t === saved.daytime) ?? "day",
    weather: WEATHER_CHOICE.find((w) => w === saved.weather) ?? "clear",
    quality: QUALITIES.find((q) => q === saved.quality) ?? "auto",
  };
}
export const saveSettings = (s: Settings) => write(KEY.settings, dated(s));

/** The level that was right for this device the last time, the next visit begins with it. */
export const loadLevel = (): Level | null => LEVELS.find((l) => l === read(KEY.level)) ?? null;
export const saveLevel = (l: Level) => write(KEY.level, l);

/** Whether this device has once been given the finest level by the game and could not keep up with it after all. */
export const loadModest = (): boolean => read(KEY.modest) === true;
export const saveModest = (modest: boolean) => write(KEY.modest, modest || null);

/** How many pixels the graphics chip has been able to keep up with at each of the levels. Those without a number may have all of them. */
export type Budgets = Partial<Record<Level, number>>;
export function loadBudgets(): Budgets {
  const saved = read<Budgets>(KEY.pixels);
  return Object.fromEntries(LEVELS.flatMap((l) => (Number.isFinite(saved?.[l]) && saved![l]! > 0 ? [[l, saved![l]]] : [])));
}
export const saveBudgets = (b: Budgets) => write(KEY.pixels, b);

export const loadOutfit = (earned?: Keys): Outfit => mend(read(KEY.outfit), earned);
export const saveOutfit = (o: Outfit) => write(KEY.outfit, dated(o));

export const loadBest = (): Record<string, Best> =>
  Object.fromEntries(Object.entries(read<Record<string, Best>>(KEY.best) ?? {}).filter(([, b]) => Number.isInteger(b?.strokes)));

/** Returns true when the round beats the stored best score. */
export function recordBest(courseId: string, strokes: number): boolean {
  const all = loadBest();
  if (all[courseId] && all[courseId].strokes <= strokes) return false;
  all[courseId] = { strokes, date: new Date().toISOString().slice(0, 10) };
  write(KEY.best, all);
  return true;
}

function isShot(s: Shot | undefined): s is Shot {
  const { launch: l, wind: w } = s ?? {};
  return (
    !!s && !!l && !!w && (s.club === undefined || CLUBS.some((c) => c.id === s.club)) && WEATHER_KINDS.includes(s.weather) && typeof l.rolling === "boolean" &&
    [l.vx, l.vy, l.vz, l.spin, l.curve, w.speed, w.to].every(Number.isFinite)
  );
}

/** The strokes are kept next to the round, whoever plays it has nothing to do with them. See game/log.ts. */
type Saved = Dated<Round> & Partial<Written>;
export function loadRound(courseId: string, holes: number): Round | null {
  const r = read<Saved>(KEY.round(courseId));
  const ok =
    r?.v === 1 &&
    r.courseId === courseId &&
    Array.isArray(r.scores) &&
    r.scores.length < holes &&
    r.scores.every((s) => Number.isInteger(s) && s > 0) &&
    Number.isInteger(r.strokes) &&
    (r.seed === undefined || Number.isInteger(r.seed)) &&
    (r.ball === null || (Array.isArray(r.ball) && r.ball.length === 2 && r.ball.every(Number.isFinite)));
  if (!ok) return null;
  const { shot, at: _, log: _log, hole: _hole, ...round } = r;
  return isShot(shot) ? { ...round, shot } : round;
}
export const saveRound = (r: Round, strokes?: Written) => write(KEY.round(r.courseId), dated({ ...r, ...strokes }));
/** What is known about the strokes of a round that is being played. `diary` finds out itself what can be believed. */
export function loadWritten(courseId: string): Partial<Written> {
  const { log, hole } = read<Saved>(KEY.round(courseId)) ?? {};
  return { log: Array.isArray(log) ? log : undefined, hole };
}
/** What is left of a round that is over: nothing but when that was. Otherwise it would come back from another device that has not heard of it. */
export const clearRound = (courseId: string) => read(KEY.round(courseId)) && write(KEY.round(courseId), dated({ v: 0 }));

/** A round that nobody goes on with any more. */
export type Finished = {
  id: string; courseId: string;
  /** Strokes and par of every hole. The par is the one of that day, the data of a course may change. */
  scores: number[]; pars: number[];
  /** The strokes of every hole, see game/log.ts. Rounds from before there were statistics do not have it. */
  log?: string[];
  /** The player has begun anew before the last hole. Its holes count, the round does not. */
  cut?: true;
  /** When, in milliseconds. */
  at: number;
  /** The account has it already. */
  sent?: true;
};
/** So many of them stay on the device. */
export const HISTORY = 500;
const roundsIn = (key: string): Finished[] => {
  const all = read<Finished[]>(key);
  return Array.isArray(all) ? all.filter((r) => r && typeof r.id === "string" && Array.isArray(r.scores) && Array.isArray(r.pars) && Number.isFinite(r.at)) : [];
};
/** Those that have been finished since the last time all of them were put together. */
export const loadFinished = (): Finished[] => roundsIn(KEY.finished);
export const loadHistory = (): Finished[] => [...new Map([...roundsIn(KEY.history), ...loadFinished()].map((r) => [r.id, r])).values()];
/** The oldest go first when there are too many, but those that are in the account go before all others. */
export function saveHistory(all: Finished[]): void {
  let over = all.length - HISTORY;
  const left = over > 0 ? all.filter((r) => !(r.sent && over > 0 && over--)) : all;
  if (write(KEY.history, left.slice(-HISTORY)) && read(KEY.finished)) write(KEY.finished, null);
}
/** Only pages with https have the short way to such a name. */
function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return [...b].map((v) => v.toString(16).padStart(2, "0")).join("").replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
}
/**
 * Hundreds of rounds with all of their strokes are half a megabyte, too much to be read and written while the ball is still in
 * the cup. So a new one waits in a small list of its own until nobody plays, see `fileRounds`.
 */
export const recordRound = (courseId: string, scores: number[], pars: number[], log?: string[], cut = false) =>
  write(KEY.finished, [...loadFinished(), { id: newId(), courseId, scores, pars, ...(log?.some(Boolean) && { log }), ...(cut && { cut }), at: Date.now() }]);
/** Rounds that may wait. */
const WAITING = 5;
/** Puts the new rounds to all others. Only for when nobody plays. */
export const fileRounds = (): void => void (loadFinished().length > WAITING && saveHistory(loadHistory()));

/** Achievements that the player has, by name: when that was, and whether the account knows. */
export type Awards = Record<string, { at: number; sent?: true }>;
export const loadAwards = (): Awards => {
  const all = read<Awards>(KEY.awards);
  return all && typeof all === "object" ? Object.fromEntries(Object.entries(all).filter(([, a]) => Number.isFinite(a?.at))) : {};
};
export const saveAwards = (all: Awards) => write(KEY.awards, all);

/** Course that was opened last, the home page begins with it. */
export const loadLast = (): string | null => read<string>(KEY.last);
export const saveLast = (courseId: string) => write(KEY.last, courseId);

/** Course in front when the player left the page to sign in elsewhere. The home page begins with it once, when that player is back. */
export const saveAway = (courseId: string | null) => write(KEY.away, courseId);
export function takeAway(): string | null {
  const courseId = read<string>(KEY.away);
  if (courseId) write(KEY.away, null);
  return courseId;
}
/** Whether nothing says that somebody has ever played here, and the tutorial has not been seen either. */
export function isNewPlayer(): boolean {
  // It has been offered, but the page was closed before the first ball was reached.
  if (read(KEY.tutorial) === false) return true;
  try {
    const names = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i) ?? "");
    const traces = [KEY.best, KEY.last, KEY.tutorial, KEY.round("")];
    return !names.some((name) => [PREFIX, OLD_PREFIX].some((p) => traces.some((t) => name.startsWith(p + t))));
  } catch {
    // Where nothing can be remembered, the tutorial would come back every time.
    return false;
  }
}
/** Once the tutorial has been shown, it does not come again by itself. Until then a new player stays one, although a course has been opened. */
export const saveTutorial = (shown = true) => write(KEY.tutorial, shown);

/** A round counts as started after the first stroke, also when nobody has seen where that one ended. */
export const isStarted = (r: Round | null): r is Round => !!r && (r.scores.length > 0 || r.strokes > 0 || !!r.shot);
/**
 * How many rounds have been started here so far. Whoever played before the game counted them has at least those that
 * can still be seen: one for each best score and for each round that waits to be finished.
 */
export function loadRounds(): number {
  const n = read<number>(KEY.rounds);
  if (Number.isInteger(n)) return n!;
  try {
    const names = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i) ?? "");
    return Object.keys(loadBest()).length + names.filter((name) => [PREFIX, OLD_PREFIX].some((p) => name.startsWith(p + KEY.round("")))).length;
  } catch {
    return 0;
  }
}
export const countRound = () => write(KEY.rounds, loadRounds() + 1);
/** Rounds in which the game explains itself while somebody plays. */
const EXPLAINED = 3;
/** Whether this is one of the first rounds. It has been counted itself once it is started. */
export const isLearning = (r: Round): boolean => loadRounds() - (isStarted(r) ? 1 : 0) < EXPLAINED;

export type SavedWeather = { at: number; weather: Weather };
/** The last answer about the weather at a course, however old. */
export function loadWeather(courseId: string): SavedWeather | null {
  const s = read<SavedWeather>(KEY.weather(courseId));
  const w = s?.weather;
  const ok =
    !!s && !!w && Number.isFinite(s.at) && WEATHER_KINDS.includes(w.kind) &&
    [w.cover, w.rain, w.snow, w.fog].every(Number.isFinite) &&
    (w.temperature === null || Number.isFinite(w.temperature)) &&
    (w.wind === null || (Number.isFinite(w.wind?.speed) && Number.isFinite(w.wind?.to)));
  return ok ? s : null;
}
export const saveWeather = (courseId: string, s: SavedWeather) => write(KEY.weather(courseId), s);

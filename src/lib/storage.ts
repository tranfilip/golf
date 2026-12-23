/** Everything the game remembers lives in localStorage, there are no accounts. */
import type { Round } from "@/game/rules";

const KEY = {
  settings: "odpal.settings",
  best: "odpal.best",
  round: (courseId: string) => `odpal.round.${courseId}`,
};

export type Lang = "cs" | "en";
export type Units = "m" | "yd";
export type Settings = { lang: Lang; units: Units; sound: boolean };
export type Best = { strokes: number; date: string };

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or a full disk: the game goes on, it just will not remember.
  }
}

export function loadSettings(): Settings {
  const saved = read<Partial<Settings>>(KEY.settings) ?? {};
  const browser: Lang = navigator.language.toLowerCase().match(/^(cs|sk)/) ? "cs" : "en";
  return {
    lang: saved.lang === "cs" || saved.lang === "en" ? saved.lang : browser,
    units: saved.units === "yd" ? "yd" : "m",
    sound: saved.sound !== false,
  };
}
export const saveSettings = (s: Settings) => write(KEY.settings, s);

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

export function loadRound(courseId: string, holes: number): Round | null {
  const r = read<Round>(KEY.round(courseId));
  const ok =
    r?.v === 1 &&
    r.courseId === courseId &&
    Array.isArray(r.scores) &&
    r.scores.length < holes &&
    r.scores.every((s) => Number.isInteger(s) && s > 0) &&
    Number.isInteger(r.strokes) &&
    (r.ball === null || (Array.isArray(r.ball) && r.ball.length === 2 && r.ball.every(Number.isFinite)));
  return ok ? r : null;
}
export const saveRound = (r: Round) => write(KEY.round(r.courseId), r);
export const clearRound = (courseId: string) => write(KEY.round(courseId), null);
/** A round counts as started after the first stroke. */
export const isStarted = (r: Round | null): r is Round => !!r && (r.scores.length > 0 || r.strokes > 0);

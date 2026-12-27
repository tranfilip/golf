/**
 * How much of everything is drawn. There are three levels, and whoever leaves the choice to the game gets the best one
 * their device can keep up with. All numbers can change in the middle of a round without a single shader being made again.
 */
import { create } from "zustand";
import { smoothstep } from "@/game/geom";
import { APPLE, WEBKIT } from "@/lib/engine";
import { useSettings } from "@/lib/settings";
import { LEVELS, loadBudgets, loadLevel, loadModest, saveBudgets, saveLevel, saveModest, type Budgets, type Level } from "@/lib/storage";

export type Detail = {
  /** Pixels of the picture for one pixel of the page, at most, and how many millions of them there may be on a large screen. */
  sharp: number; millions: number;
  /**
   * Side of the shadow map, metres around the line of the hole it covers, metres from the line in which trees throw a shadow, and how soft its edges are: 0 takes a single sample.
   * All of it is drawn only once for each place of the sun, so a wide one costs nothing afterwards. Behind it there are plainer shadows, see Ground.tsx.
   */
  shadow: { size: number; around: number; trees: number; soft: number };
  /** Metres to which the first three models of a tree reach, the last one goes on to the horizon. */
  reach: readonly [number, number, number];
  /** Share of the woods that nobody can play from, of the clumps of long grass, and of flowers, ferns and reeds. */
  woods: number; grass: number; plants: number;
  /** Metres at which clumps of grass and other plants begin to shrink and at which they are gone. */
  tufts: readonly [number, number]; flora: readonly [number, number];
  /** Layers of the grass that the ground paints. The blades that stand on it: how many there are in a square metre, up to where there are that many, and where they are gone. The same for the stalks of the tall grass. */
  shells: number; blades: readonly [many: number, near: number, far: number]; stalks: readonly [many: number, near: number, far: number];
  /** Share of the way from which on benches, stones and whatever lies in the water are left out. */
  small: number;
  /** Which model of the ground is drawn, 0 is the finest one. See coarser.ts. */
  ground: 0 | 1 | 2;
  /** Share of drops, flakes and flying turf. */
  bits: number;
  /** Flocks of birds and the butterflies over the flowers. */
  flocks: number; butterflies: number;
  /** Patterns on the ground and on trees: 0 leaves out the finest blades of grass, waves in the sand and bark. */
  pattern: number;
  /** What water throws back: 0 only the light of the sky, 0.5 also the glints of the sun and rings of drops, 1 clouds as well. */
  mirror: number;
};

/** One for both upper levels, so that the map stays as it is on the way from one to the other. */
const SHADOW = { size: 2048, around: 70, trees: 140, soft: 2.4 };
export const DETAIL: Record<Level, Detail> = {
  low: {
    sharp: 1, millions: 1, shadow: { size: 1024, around: 44, trees: 80, soft: 0 }, reach: [0, 26, 80], woods: 0.5, grass: 0.45, plants: 0.45,
    tufts: [22, 38], flora: [26, 44], shells: 2, blades: [30, 4, 18], stalks: [5, 6, 36], small: 0.45, ground: 2, bits: 0.3, flocks: 1, butterflies: 5, pattern: 0, mirror: 0,
  },
  // Looks almost like the finest one. Colours, light, shadows and the grass that the ground paints are the same, it only saves
  // where nobody sees it: pixels between the finest ones, blades a little further away, the finest models of far trees.
  medium: {
    sharp: 1.75, millions: 4.7, shadow: SHADOW, reach: [34, 100, 205], woods: 1, grass: 0.9, plants: 0.85,
    tufts: [36, 60], flora: [46, 74], shells: 4, blades: [42, 4.8, 24], stalks: [7.5, 7.5, 60], small: 0.9, ground: 1, bits: 0.8, flocks: 2, butterflies: 11, pattern: 1, mirror: 1,
  },
  high: {
    sharp: 2, millions: 9, shadow: SHADOW, reach: [46, 120, 240], woods: 1, grass: 1, plants: 1,
    tufts: [40, 66], flora: [52, 84], shells: 4, blades: [46, 6.5, 32], stalks: [8, 9, 80], small: 1, ground: 0, bits: 1, flocks: 3, butterflies: 14, pattern: 1, mirror: 1,
  },
};
/** The softest picture anybody gets, however large the screen, and the sharpest one. A phone could show three pixels for one of the page, but nobody sees more than two and its chip would have to paint twice as many. */
const [BLURRED, SHARPEST] = [0.7, 2];

/** A fine screen has two pixels or more for one of the page. On one of those a picture that has less than one looks like seen through milk. */
const FINE = 2;
/** Pixels of the picture for one pixel of the page. `area` is the size of the picture on the page, `screen` what the screen could show. */
export function sharpnessOf({ sharp, millions }: Detail, area: number, screen: number): number {
  const most = area > 0 ? Math.sqrt((millions * 1e6) / area) : sharp;
  return Math.min(sharp, SHARPEST, Math.max(1, screen), Math.max(screen >= FINE ? 1 : BLURRED, most));
}
/** Pixels of the page that a phone has at most. */
const HANDY = 6e5;
/**
 * Pixels for one of the page: how many there are, and how many have to be left when the device does not keep up. The chips
 * of Apple can always draw a sharp picture. What holds them up is something else, and their screens show every pixel that
 * is missing. Elsewhere it is up to pace.ts.
 */
export function sizeOf(level: Level, area: number, screen: number, apple = APPLE): { sharp: number; least: number } {
  const sharp = sharpnessOf(DETAIL[level], area, screen);
  if (!apple || screen < FINE) return { sharp, least: 0 };
  if (area < HANDY) return { sharp: Math.max(1.5, sharp), least: 1.5 };
  return { sharp, least: level === "low" ? 1 : Math.min(1.5, sharp) };
}

// ---- measuring -----------------------------------------------------------------

/** Seconds that are not looked at: at the start of a scene, and right after a change. */
const SETTLE = { start: 0.8, change: 0.3 };
/** One measurement: this many pictures, or on a slow device as many as there are in so many seconds. A few hiccups say nothing, so only a share of them counts. */
const WINDOW = { pictures: 45, seconds: 1.2, least: 10 };
const COUNTED = 0.85;
/** Pictures a second that are good enough to try the next level, and those that need no better one below them. */
const SMOOTH = 50;
/** This slow means two levels at once. */
const CRAWLING = 18;
/** A lower level has to save this share of the time. If it does not, drawing was not what took so long: some phones simply show 30 pictures to save power. */
const GAIN = 0.07;
/** Fewer pictures than this for so many seconds in a row, and the level is lowered in the middle of the game. A steady 30 is not too slow. */
const TOO_SLOW = { rate: 29, look: 2, long: 8 };
/** Longer than this is no slow picture but a pause, it counts no more than this. */
const PAUSE = 0.4;

/** Milliseconds a picture may take behind the loading screen, where it is waited for to the very end. */
const FITS = 900 / SMOOTH;
/**
 * Finds the level to begin with before anybody sees the scene, from what a picture really costs. What it settles on may
 * be lowered by the `Judge` later on, but details never have to be added in front of everybody's eyes.
 */
export async function fitting(start: Level, cost: (level: Level) => Promise<number>, best: Level = "high"): Promise<Level> {
  const top = LEVELS.indexOf(best);
  let at = Math.min(top, LEVELS.indexOf(start));
  let time = await cost(LEVELS[at]);
  if (time <= FITS) {
    while (at < top && (await cost(LEVELS[at + 1])) <= FITS) at++;
    return LEVELS[at];
  }
  while (at > 0 && time > FITS) {
    // Far too slow means the lowest one, there is no use in measuring what lies between.
    if (time > 1000 / CRAWLING) return LEVELS[0];
    time = await cost(LEVELS[--at]);
  }
  return LEVELS[at];
}

/** Listens to how long each picture takes, first to find the right level, then to see whether it is still the right one. */
export class Judge {
  private level: number;
  private measuring: boolean;
  private readonly best: number;
  private skip = SETTLE.start;
  private times: number[] = [];
  /** The level before the last change, with the time its pictures took. */
  private from: { level: number; time: number } | null = null;
  private seconds = 0;
  private pictures = 0;
  private slow = 0;

  /** @param best the highest level it may try. The scene passes the one it begins with, so that nothing is added later on. */
  constructor(level: Level, measuring: boolean, best: Level = "high") {
    this.level = LEVELS.indexOf(level);
    this.measuring = measuring;
    this.best = Math.max(this.level, LEVELS.indexOf(best));
  }

  /** The level it is listening to. */
  get at(): Level {
    return LEVELS[this.level];
  }
  /** True once the level has been found. */
  get settled(): boolean {
    return !this.measuring;
  }

  /** Takes note of one picture. Whatever comes back is the level to go on with. */
  look(dt: number): Level {
    const time = Math.min(dt, PAUSE);
    if (this.skip > 0) this.skip -= time;
    else if (this.measuring) this.measure(time);
    else this.watch(time);
    return LEVELS[this.level];
  }

  private measure(dt: number): void {
    this.seconds += dt;
    const n = this.times.push(dt);
    if (n < WINDOW.pictures && (n < WINDOW.least || this.seconds < WINDOW.seconds)) return;
    const counted = this.times.sort((a, b) => a - b).slice(0, Math.floor(n * COUNTED));
    const time = counted.reduce((a, b) => a + b, 0) / counted.length;
    this.times = [];
    this.seconds = 0;
    const { from, level } = this;
    const smooth = time <= 1 / SMOOTH;
    if (from && from.level > level) {
      // One step down has been taken already. Without any use for it, it is taken back.
      if (time > from.time * (1 - GAIN)) return this.end(from.level);
      if (smooth || level === 0) return this.end(level);
    } else if (from && from.level < level) return this.end(smooth ? level : from.level, smooth && level < this.best ? time : 0);
    else if (smooth && level === this.best) return this.end(level);
    else if (!smooth && level === 0) return this.end(level);
    this.go(smooth ? level + 1 : time > 1 / CRAWLING ? 0 : level - 1, time);
  }

  /** @param time of the pictures when there is still a better level to be tried */
  private end(level: number, time = 0): void {
    if (time) return this.go(level + 1, time);
    if (level !== this.level) this.skip = SETTLE.change;
    this.level = level;
    this.measuring = false;
  }

  private go(level: number, time: number): void {
    this.from = { level: this.level, time };
    this.level = level;
    this.skip = SETTLE.change;
  }

  private watch(dt: number): void {
    this.seconds += dt;
    this.pictures++;
    if (this.seconds < TOO_SLOW.look) return;
    this.slow = this.pictures / this.seconds < TOO_SLOW.rate ? this.slow + this.seconds : 0;
    this.seconds = this.pictures = 0;
    if (this.slow < TOO_SLOW.long || this.level === 0) return;
    this.slow = 0;
    this.level--;
    this.skip = SETTLE.change;
  }
}

// ---- the finest level in Safari ------------------------------------------------------

/**
 * In Safari a picture that comes in time says little about the next one, and a chip that has just a little too much to do
 * makes the whole page stand still. So there the game always begins with the level in the middle, which looks almost like
 * the finest one. That one is tried only behind the curtain between two holes, and only if a whole hole went by without
 * trouble: so many seconds of pictures, of which no more than this share were late, that is longer than so many seconds.
 */
const PROOF = { seconds: 40, share: 0.004, late: 0.025 };
/** Milliseconds that a picture of the finest level may take then, waited for to its very end. That leaves half of the time as a reserve. */
const ROOMY = 9;
/** The highest level that is tried before the first picture. */
export const bestAtFirst = (webkit = WEBKIT): Level => (webkit ? "medium" : "high");

/** Watches the pictures of one hole and knows whether the device has had an easy time with them. */
export class Proof {
  private seconds = 0;
  private pictures = 0;
  private late = 0;
  private less = false;

  /** @param whole whether the picture has all of its pixels */
  look(dt: number, whole: boolean): void {
    if (dt > PAUSE) return;
    this.seconds += dt;
    this.pictures++;
    if (dt > PROOF.late) this.late++;
    if (!whole) this.less = true;
  }
  /** A new hole, or a new level. */
  clear(): void {
    this.seconds = this.pictures = this.late = 0;
    this.less = false;
  }
  get easy(): boolean {
    return this.seconds >= PROOF.seconds && !this.less && this.late <= this.pictures * PROOF.share;
  }
  /** Whether it was more than the device can do: pixels had to go, or late pictures came again and again. */
  get hard(): boolean {
    return this.less || (this.seconds >= PROOF.seconds / 2 && this.late > this.pictures * PROOF.share * 5);
  }
}
export const proof = new Proof();
/** Whether the finest level has been tried on this visit, whatever came of it. */
let climbed = false;

/**
 * Behind the curtain: whether the next hole gets the finest level, see `PROOF`.
 * @param cost milliseconds of a picture at a level
 */
export async function climbs(now: Level, cost: (level: Level) => Promise<number>, webkit = WEBKIT): Promise<boolean> {
  const { easy } = proof;
  proof.clear();
  if (!webkit || useSettings.getState().quality !== "auto" || now !== "medium" || !easy || climbed || loadModest()) return false;
  climbed = true;
  return (await cost("high")) <= ROOMY;
}
/**
 * Called for every picture of the game that came right after another one. Gives back the level to go on with: the finest
 * one goes as soon as it turns out to be too much, and never comes back.
 * @param free false while a bar runs or a ball is in the air, then the level has to stay
 */
export function prove(now: Level, dt: number, whole: boolean, free: boolean, webkit = WEBKIT): Level {
  proof.look(dt, whole);
  if (!webkit || !free || now !== "high" || !proof.hard) return now;
  proof.clear();
  saveModest(true);
  return "medium";
}

// ---- the level right now -----------------------------------------------------------

/** Where the measuring begins: with whatever was right the last time, or with a guess. */
export function firstLevel(webkit = WEBKIT): Level {
  if (typeof window === "undefined") return "high";
  if (webkit) return loadLevel() === "low" ? "low" : "medium";
  const weak = (navigator.hardwareConcurrency ?? 8) <= 4 || window.matchMedia("(pointer: coarse)").matches;
  return loadLevel() ?? (weak ? "medium" : "high");
}

type Store = {
  /** What is right for this device as far as the game knows. */
  own: Level | null;
  /** Whether that has been measured during this visit. */
  measured: boolean;
  found(level: Level, measured: boolean): void;
};
export const useQuality = create<Store>((set, get) => ({
  own: null,
  measured: false,
  found(own, measured) {
    measured ||= get().measured;
    // What is only being tried out is nothing to begin with the next time.
    if (measured) saveLevel(own);
    if (own !== get().own) proof.clear();
    set({ own, measured });
  },
}));
/** The choice may be left to the game again at any time, then it takes a fresh look. */
useSettings.subscribe((now, before) => {
  if (!before.ready || now.quality !== "auto" || before.quality === "auto") return;
  useQuality.setState({ measured: false });
  climbed = false;
  saveModest(false);
});

let first: Level | null = null;
export function levelNow(): Level {
  const { quality } = useSettings.getState();
  return quality !== "auto" ? quality : (useQuality.getState().own ?? (first ??= firstLevel()));
}

/** Pixels this device can draw in time at each level, see pace.ts. Known from the last visit, so the first picture is no larger than that. */
let budgets: Budgets | null = null;
export const budgetFor = (level: Level): number => (budgets ??= loadBudgets())[level] ?? Infinity;
export function setBudget(level: Level, pixels: number): void {
  budgets = { ...(budgets ?? loadBudgets()), [level]: Number.isFinite(pixels) ? pixels : undefined };
  saveBudgets(budgets);
}

/** Seconds in which one level turns into another while somebody is looking. */
const SOFT = 0.9;
/** True while nobody can see the scene: behind the loading screen, the curtain or the still of the home page. */
let covered = true;
export const cover = (on: boolean): void => void (covered = on);
export const isCovered = (): boolean => covered;

/** The level the picture runs with, null while nothing is drawn, and the way from one to the other. */
let shown: Level | null = null;
let way: { from: Detail; k: number; now: Detail } | null = null;

const mixed = (a: number, b: number, k: number) => a + (b - a) * k;
/** Something between two levels. Whatever has no middle, such as the size of the shadow map, is already that of `b`. */
function between(a: Detail, b: Detail, k: number): Detail {
  const both = <T extends readonly number[]>(from: T, to: T) => to.map((v, i) => mixed(from[i], v, k)) as unknown as T;
  const now: Detail = { ...b, reach: both(a.reach, b.reach), tufts: both(a.tufts, b.tufts), flora: both(a.flora, b.flora), blades: both(a.blades, b.blades), stalks: both(a.stalks, b.stalks) };
  for (const key of ["woods", "grass", "plants", "small", "shells", "pattern", "mirror"] as const) now[key] = mixed(a[key], b[key], k);
  return now;
}

/** Called once for every picture. `dt` is 0 while the scene rests, then the new level is there at once. */
export function soften(dt: number): void {
  const level = levelNow();
  if (shown === null || covered || dt === 0) way = null;
  else if (level !== shown) way = { from: way?.now ?? DETAIL[shown], k: 0, now: DETAIL[shown] };
  shown = level;
  if (!way) return;
  way.k += Math.min(dt, 0.1) / SOFT;
  if (way.k >= 1) way = null;
  else way.now = between(way.from, DETAIL[level], smoothstep(way.k));
}
/** The scene is gone. */
export function forgetLevel(): void {
  shown = way = null;
}

/** What the hidden panel wants to have otherwise, see trial.ts, and the last level that has been bent that way. */
let wish: Partial<Detail> | null = null;
let bent: { from: Detail; to: Detail } | null = null;
export function bend(by: Partial<Detail> | null): void {
  wish = by;
  bent = null;
}

/** Everything that is drawn asks here, picture by picture. */
export function detail(): Detail {
  const now = way?.now ?? DETAIL[shown ?? levelNow()];
  if (!wish) return now;
  if (bent?.from !== now) bent = { from: now, to: { ...now, ...wish } };
  return bent.to;
}
/** The same for components, they are told when the level changes. */
export function useLevel(): Level {
  useQuality((q) => q.own);
  useSettings((s) => s.quality);
  return levelNow();
}

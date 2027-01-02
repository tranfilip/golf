/**
 * What is special about the courses that the game has made up itself: the trees that grow there and the one thing the
 * ball does differently. Real courses in a landscape other than the Czech one have rules here as well: links, cliffs and
 * the Mediterranean. All other courses have no theme and nothing here applies to them.
 */
import type { CourseData, Theme } from "./course/types.ts";
import { clamp, lerp, smoothstep } from "./geom.ts";
import { Surf, type SurfaceProps, type SurfId } from "./surface.ts";
import type { Weather, Wind } from "./weather.ts";

export type ThemeRules = {
  /** Share of the groves that would grow between the holes of any other course. */
  groves: number;
  /** Shares of spruce or pine, broadleaf and birch among those trees. */
  wood: readonly [number, number, number];
  /** Share of those trees that are bushes, a fifth on any other course. */
  bushes?: number;
  /** Share of the woods on the horizon. */
  horizon?: number;
  /** Depth of the bunkers in metres. */
  pots?: number;
  /** The weakest wind by the sea in metres per second as long as nobody knows the real one. */
  breeze?: number;
  /** Surfaces that differ from those of all other courses, for every weather. */
  ground?: Partial<Record<SurfId, Partial<SurfaceProps>>>;
  /** Snow lies and falls in any weather, ponds are frozen. */
  winter?: true;
  /** All water but the sea is lava. */
  lava?: true;
  /** The land floats in the air and the sea is one of clouds: the ground is level up to its edge and ends there. */
  airy?: true;
  /** Shares of the wind on the lowest and on the highest ground, and the speed it never falls below. */
  wind?: { low: number; high: number; least: number };
};

export const THEMES: Record<Theme, ThemeRules> = {
  // Blind shots between towers of sandstone, they throw the ball back.
  rocks: { groves: 0.8, wood: [0.62, 0.12, 0.26] },
  // Greens on islands.
  ponds: { groves: 0.75, wood: [0.12, 0.72, 0.16] },
  // Hard dry ground on slopes, the ball runs on downhill.
  vines: {
    groves: 0.16, wood: [0, 0.95, 0.05],
    ground: {
      [Surf.Fairway]: { roll: 1.35, bounce: 0.36, grip: 0.62 },
      [Surf.Semi]: { roll: 1.9, bounce: 0.32, grip: 0.56 },
      [Surf.Rough]: { roll: 3.4, bounce: 0.26 },
      [Surf.Tall]: { roll: 7.5 },
    },
  },
  // The ball slides over the ice and runs on icy greens, deep snow holds it.
  winter: {
    groves: 1, wood: [0.9, 0.02, 0.08], winter: true,
    ground: {
      [Surf.Green]: { roll: 0.48 },
      [Surf.Fringe]: { roll: 1.1 },
      [Surf.Rough]: { roll: 7.5, bounce: 0.14, grip: 0.36 },
      [Surf.Semi]: { roll: 5, bounce: 0.22 },
      [Surf.Forest]: { roll: 8, bounce: 0.12 },
    },
  },
  // It blows hard on the top of the heap and hardly at all at its foot.
  heap: { groves: 0.45, wood: [0.06, 0.24, 0.7], wind: { low: 0.4, high: 1.3, least: 4.5 } },
  // Shots over the walls and the moat.
  castle: { groves: 0.85, wood: [0.1, 0.8, 0.1] },
  // Rivers and lakes of lava, hot air from the vents holds up the ball. What grew there has burnt.
  volcano: { groves: 0.42, wood: [0.5, 0.4, 0.1], bushes: 0.42, horizon: 0.4, lava: true },
  // Islands in the air. Whoever misses them falls into the clouds, firm ones in between throw the ball on.
  sky: { groves: 0.6, wood: [0.36, 0.34, 0.3], bushes: 0.34, horizon: 0, airy: true, breeze: 2 },
  // Gorse instead of trees, deep bunkers, firm ground on sand and a wind from the sea.
  links: {
    groves: 0.4, wood: [0.6, 0.3, 0.1], bushes: 0.94, horizon: 0.12, pots: 1.35, breeze: 4,
    ground: { [Surf.Fairway]: { roll: 2.6, bounce: 0.34, grip: 0.54 }, [Surf.Semi]: { roll: 3.8, bounce: 0.29 } },
  },
  // Meadows high above the sea, hardly anything grows higher than the wind lets it.
  cliffs: { groves: 0.3, wood: [0.4, 0.6, 0], bushes: 0.98, horizon: 0.05, pots: 0.95, breeze: 4.5 },
  // Cork oaks, olives and pines.
  maquis: { groves: 0.85, wood: [0.3, 0.7, 0], bushes: 0.24, horizon: 0.8 },
};

export const rulesOf = (course: Pick<CourseData, "theme"> | null | undefined): ThemeRules | null => (course?.theme ? THEMES[course.theme] : null);

/** Flakes that fall on a course in winter under any sky, and at least when the weather follows the real one. */
const FLURRY = 0.32;
const SNOWFALL = 0.6;
const wintry = new WeakMap<Weather, [picked: Weather, real: Weather]>();
/**
 * Weather over a course as the player sees it. In winter it never rains, and some snow falls under any sky.
 * @param real  whether it comes from the weather service: nobody has asked for that sky, so it may as well snow
 */
export function weatherOver(rules: ThemeRules | null, weather: Weather, real: boolean): Weather {
  if (!rules?.winter) return weather;
  let made = wintry.get(weather);
  if (!made) {
    const snows = weather.kind === "rain" || weather.kind === "snow";
    const cold = { ...weather, rain: 0, temperature: weather.temperature === null ? null : Math.min(-2, weather.temperature) };
    made = [
      { ...cold, kind: snows ? "snow" : weather.kind, snow: Math.max(FLURRY, weather.snow, weather.rain) },
      { ...cold, kind: "snow", cover: Math.max(0.8, weather.cover), snow: Math.max(SNOWFALL, weather.snow, weather.rain) },
    ];
    // One and the same sky for as long as nothing changes.
    wintry.set(weather, made);
  }
  return made[real ? 1 : 0];
}

/** Wind over a hole as the course bends it: a windy heap never has a calm day. */
export const windOver = (rules: ThemeRules | null, wind: Wind): Wind => {
  if (!rules?.wind) return wind;
  const { least } = rules.wind;
  return { ...wind, speed: least + clamp(wind.speed, 0, 8) * (1 - least / 8) };
};

/** Wind of a round when nobody knows the real one. By the sea it hardly ever drops. */
export function inventedWind(course: Pick<CourseData, "theme" | "areas">, wind: Wind): Wind {
  const least = rulesOf(course)?.breeze;
  return least && course.areas.some((a) => a.k === "water" && a.z !== undefined) ? { ...wind, speed: Math.max(least, wind.speed) } : wind;
}

/** Share of that wind at some height above the lowest ground, `top` is the height of the highest one. */
export const windUp = (rules: ThemeRules | null, height: number, top: number): number =>
  rules?.wind ? lerp(rules.wind.low, rules.wind.high, smoothstep(height / Math.max(1, top))) : 1;

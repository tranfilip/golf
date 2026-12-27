/** Weather of a hole: its wind, what falls from the sky and what that does to the ground. */
import { hash2, type Vec2 } from "./geom.ts";
import { Surf, SURFACES, type SurfaceProps, type SurfId } from "./surface.ts";
import { THEMES } from "./themes.ts";
import { FOG_BELOW, GROUND_EFFECT, WIND_MAX } from "./weatherconfig.ts";
import type { Theme } from "./course/types.ts";

export type Wind = {
  /** Metres a second, high above the ground. */
  speed: number;
  /** Direction the air moves to in radians, 0 is east, counter-clockwise. */
  to: number;
};
export const CALM: Wind = { speed: 0, to: 0 };

/**
 * Wind made up by the game, for whenever the real one is not known or not wanted. It follows from the round alone, so
 * coming back to a saved round does not change it. Mostly a breeze that has to be taken into account, now and then a
 * calm or a really windy hole.
 */
export function windFor(seed: number, hole: number): Wind {
  const a = hash2(seed, hole, 41);
  const b = hash2(seed, hole, 42);
  return { speed: 0.5 + 7.5 * (0.7 * a + 0.3 * b * b), to: hash2(seed, hole, 43) * Math.PI * 2 };
}

/** Wind as weather stations report it: metres a second and the compass direction it comes from in degrees. */
export function windFrom(speed: number, from: number): Wind {
  const to = ((270 - from) * Math.PI) / 180;
  return { speed: Math.min(WIND_MAX, Math.max(0, speed)), to: ((to % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) };
}

export function windVector(w: Wind, out: Vec2 = [0, 0]): Vec2 {
  out[0] = Math.cos(w.to) * w.speed;
  out[1] = Math.sin(w.to) * w.speed;
  return out;
}

/** Close to the ground trees and grass hold the wind back, high up it blows with full strength and more. */
export const windShare = (height: number) => Math.min(1.25, 0.35 + Math.max(0, height) / 22);

// ---- sky --------------------------------------------------------------------

export const WEATHER_KINDS = ["clear", "partly", "cloudy", "rain", "fog", "snow"] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];
/** What can be picked by hand. */
export const WEATHER_CHOICE = ["clear", "cloudy", "rain", "fog", "snow"] as const;
export type WeatherChoice = (typeof WEATHER_CHOICE)[number];

/** All shares go from 0 to 1. */
export type Weather = {
  kind: WeatherKind;
  /** Share of the sky covered by clouds. */
  cover: number;
  rain: number;
  snow: number;
  fog: number;
  /** Degrees Celsius, null when nobody has measured them. */
  temperature: number | null;
  /** Null leaves the wind to the game. */
  wind: Wind | null;
};

const made = (kind: WeatherKind, cover: number, rest: Partial<Weather> = {}): Weather => ({ kind, cover, rain: 0, snow: 0, fog: 0, temperature: null, wind: null, ...rest });
export const PRESETS: Record<WeatherKind, Weather> = {
  clear: made("clear", 0.1),
  partly: made("partly", 0.5),
  cloudy: made("cloudy", 1),
  rain: made("rain", 0.95, { rain: 0.75 }),
  fog: made("fog", 0.8, { fog: 0.7 }),
  snow: made("snow", 0.9, { snow: 0.75 }),
};

const share = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Turns the `current` part of an answer of Open-Meteo into weather for the game. Throws when there is nothing to use.
 * Amounts of rain in millimetres and of snow in centimetres belong to the last `interval` seconds.
 */
export function readForecast(answer: unknown): Weather {
  const now = (answer as { current?: Record<string, unknown> } | null)?.current;
  if (!now || typeof now !== "object") throw new Error("No current weather");
  const get = (key: string): number | null => (typeof now[key] === "number" && Number.isFinite(now[key]) ? (now[key] as number) : null);
  const code = get("weather_code");
  const clouds = get("cloud_cover");
  if (code === null && clouds === null) throw new Error("No sky in the answer");
  const perHour = 3600 / Math.max(60, get("interval") ?? 900);
  const temperature = get("temperature_2m");
  const wet = Math.max(get("precipitation") ?? 0, (get("rain") ?? 0) + (get("showers") ?? 0)) * perHour;
  const flakes = (get("snowfall") ?? 0) * perHour;
  const visibility = get("visibility");
  const cover = share((clouds ?? (code! >= 3 ? 100 : code! * 25)) / 100);
  const [speed, from] = [get("wind_speed_10m"), get("wind_direction_10m")];
  const rest = { temperature, wind: speed === null ? null : windFrom(speed, from ?? 0) };

  const is = (...ranges: [number, number][]) => code !== null && ranges.some(([a, b]) => code >= a && code <= b);
  const snowing = is([71, 77], [85, 86]) || flakes > 0.02;
  // Now and then a millimetre is reported without a word about what it is. Below zero it is snow.
  const raining = is([51, 67], [80, 82], [95, 99]) || wet > 0.1;
  const mist = visibility === null ? 0 : share(1.05 - visibility / 6000) * 0.35;
  if (snowing || (raining && !is([56, 57], [66, 67]) && temperature !== null && temperature < -0.5))
    return { ...made("snow", Math.max(0.85, cover)), snow: share(0.45 + Math.max(flakes, wet) / 3), fog: mist, ...rest };
  if (raining) return { ...made("rain", Math.max(0.8, cover)), rain: share(0.4 + wet / 6), fog: mist, ...rest };
  if (is([45, 48]) || (visibility !== null && visibility < FOG_BELOW))
    return { ...made("fog", Math.max(0.6, cover)), fog: share(1 - (visibility ?? 400) / 2400), ...rest };
  return { ...made(cover < 0.25 ? "clear" : cover < 0.75 ? "partly" : "cloudy", cover), ...rest };
}

// ---- ground -----------------------------------------------------------------

/** `puddles` is only there while it rains: then the ground holds water where `HoleWorld.puddleAt` says so. */
export type Grounds = Record<SurfId, SurfaceProps> & { puddles?: boolean };
const grounds = new Map<string, Grounds>();

/** How the ball behaves on each kind of ground in some weather. A course with a theme has some ground of its own. */
export function groundIn(kind: WeatherKind, theme?: Theme): Grounds {
  const key = `${kind} ${theme ?? ""}`;
  let made = grounds.get(key);
  if (!made) {
    const own = theme && THEMES[theme];
    // Where it is always winter, a little more snow makes no difference.
    const { roll, green, bounce, grip } = GROUND_EFFECT[own?.winter ? "clear" : kind];
    made = Object.fromEntries(
      Object.entries(SURFACES).map(([id, usual]) => {
        const surf = Number(id) as SurfId;
        const p = { ...usual, ...own?.ground?.[surf] };
        if (surf === Surf.Water || surf === Surf.Bunker || surf === Surf.Path || surf === Surf.Ice) return [id, p];
        const slow = surf === Surf.Green || surf === Surf.Fringe ? green : roll;
        return [id, { ...p, roll: p.roll * slow, bounce: p.bounce * bounce, grip: p.grip * grip }];
      }),
    ) as Record<SurfId, SurfaceProps>;
    if (kind === "rain" && !own?.winter) made.puddles = true;
    grounds.set(key, made);
  }
  return made;
}

/** How many times harder than usual a putt has to be hit on this ground. */
export const greenDrag = (ground: Grounds): number => ground[Surf.Green].roll / SURFACES[Surf.Green].roll;

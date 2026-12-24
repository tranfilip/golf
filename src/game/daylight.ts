/** Sunrise and sunset at any place, worked out right here, and the light that belongs to a moment of the day. */
import { smoothstep } from "./geom.ts";
import { TWILIGHT } from "./weatherconfig.ts";

export const DAYTIMES = ["sunrise", "day", "sunset", "night"] as const;
export type Daytime = (typeof DAYTIMES)[number];
/** Shares of the four lights, together 1. Between two times of the day both of them have some. */
export type Light = Record<Daytime, number>;

export const lightOf = (time: Daytime): Light => ({ sunrise: 0, day: 0, sunset: 0, night: 0, [time]: 1 });
export const DAYLIGHT = lightOf("day");
/** The time of the day most of the light belongs to. */
export const timeOf = (l: Light): Daytime => DAYTIMES.reduce((best, t) => (l[t] > l[best] ? t : best), "day");

const RAD = Math.PI / 180;
const DAY = 86_400_000;
const MINUTE = 60_000;
/** Noon of 1 January 2000 in universal time. */
const EPOCH = Date.UTC(2000, 0, 1, 12);

const prague = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Prague", year: "numeric", month: "numeric", day: "numeric" });

/** Days since the epoch for the date a calendar in Prague shows, whatever the clock of the device is set to. */
function pragueDay(now: Date): number {
  const part = Object.fromEntries(prague.formatToParts(now).map((p) => [p.type, Number(p.value)]));
  return Math.round((Date.UTC(part.year, part.month - 1, part.day, 12) - EPOCH) / DAY);
}

/** Moments when the upper rim of the sun crosses the horizon on the current day in Prague. Exact to a minute or two. */
export function sunTimes(now: Date, lat: number, lon: number): { rise: Date; set: Date } {
  const mean = pragueDay(now) - lon / 360;
  const anomaly = (357.5291 + 0.98560028 * mean) * RAD;
  const centre = 1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly);
  const along = anomaly + (centre + 180 + 102.9372) * RAD;
  const noon = mean + 0.0053 * Math.sin(anomaly) - 0.0069 * Math.sin(2 * along);
  const tilt = Math.asin(Math.sin(along) * Math.sin(23.4397 * RAD));
  const cos = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * Math.sin(tilt)) / (Math.cos(lat * RAD) * Math.cos(tilt));
  // Beyond the polar circle the sun may stay up or down all day.
  const half = Math.acos(Math.min(1, Math.max(-1, cos))) / (2 * Math.PI);
  return { rise: new Date(EPOCH + (noon - half) * DAY), set: new Date(EPOCH + (noon + half) * DAY) };
}

/** Light at a moment. One time of the day runs softly into the next. */
export function lightAt(now: Date, lat: number, lon: number): Light {
  const { rise, set } = sunTimes(now, lat, lon);
  const { dawn, day } = TWILIGHT;
  const passed = (since: number, [from, to]: readonly [number, number]) => smoothstep((since / MINUTE - from) / (to - from));
  const after = now.getTime() - rise.getTime();
  const before = set.getTime() - now.getTime();
  // Whichever end of the day is closer decides about the light.
  const near = Math.min(after, before);
  const up = passed(near, dawn);
  const full = passed(near, day);
  const low = up - full;
  return { night: 1 - up, day: full, sunrise: after <= before ? low : 0, sunset: after <= before ? 0 : low };
}

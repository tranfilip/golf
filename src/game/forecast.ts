/** Current weather at a course from Open-Meteo.com. The service is free, needs no key and answers browsers directly. */
import { loadWeather, saveWeather } from "@/lib/storage";
import { readForecast, type Weather } from "./weather";
import { FRESH_MINUTES, RETRY_MINUTES, TIMEOUT_SECONDS } from "./weatherconfig";

const ASKED = ["temperature_2m", "precipitation", "rain", "showers", "snowfall", "weather_code", "cloud_cover", "visibility", "wind_speed_10m", "wind_direction_10m"];

export function forecastUrl(lat: number, lon: number): string {
  const q = new URLSearchParams({ latitude: lat.toFixed(3), longitude: lon.toFixed(3), current: ASKED.join(","), wind_speed_unit: "ms", timezone: "Europe/Prague" });
  // Commas may stand in an address as they are, it is easier to read that way.
  return `https://api.open-meteo.com/v1/forecast?${q.toString().replaceAll("%2C", ",")}`;
}

const failed = new Map<string, number>();
const running = new Map<string, Promise<Weather | null>>();

/** Whatever is known about the weather without asking anybody. */
export function knownWeather(courseId: string, now = Date.now()): Weather | null {
  const saved = loadWeather(courseId);
  return saved && now >= saved.at && now - saved.at < FRESH_MINUTES * 60_000 ? saved.weather : null;
}

/** Weather at a course, null when it cannot be found out. Never throws and never asks more often than it has to. */
export function weatherAt(courseId: string, [lon, lat]: readonly [number, number]): Promise<Weather | null> {
  const known = knownWeather(courseId);
  if (known) return Promise.resolve(known);
  // Without a connection there is nobody to ask. The next hole tries again.
  if (globalThis.navigator?.onLine === false) return Promise.resolve(null);
  if (Date.now() - (failed.get(courseId) ?? -Infinity) < RETRY_MINUTES * 60_000) return Promise.resolve(null);
  let ask = running.get(courseId);
  if (!ask) {
    ask = (async () => {
      const stop = new AbortController();
      const late = setTimeout(() => stop.abort(), TIMEOUT_SECONDS * 1000);
      try {
        const res = await fetch(forecastUrl(lat, lon), { signal: stop.signal, credentials: "omit", referrerPolicy: "origin" });
        if (!res.ok) throw new Error(String(res.status));
        const weather = readForecast(await res.json());
        saveWeather(courseId, { at: Date.now(), weather });
        return weather;
      } catch {
        failed.set(courseId, Date.now());
        return null;
      } finally {
        clearTimeout(late);
        running.delete(courseId);
      }
    })();
    running.set(courseId, ask);
  }
  return ask;
}

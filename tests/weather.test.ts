import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CourseData } from "../src/game/course/types.ts";
import { clubById, type ClubId } from "../src/game/clubs.ts";
import { DAYTIMES, lightAt, lightOf, sunTimes, timeOf, type Daytime } from "../src/game/daylight.ts";
import { dist } from "../src/game/geom.ts";
import { BallSim, launch } from "../src/game/physics.ts";
import { cupPower, strike } from "../src/game/rules.ts";
import { Surf, SURFACES } from "../src/game/surface.ts";
import { CALM, greenDrag, groundIn, PRESETS, readForecast, WEATHER_KINDS, windFor, windFrom, windVector, type WeatherKind } from "../src/game/weather.ts";
import { FRESH_MINUTES, GROUND_EFFECT, RETRY_MINUTES, WIND_MAX } from "../src/game/weatherconfig.ts";
import { HoleWorld } from "../src/game/world.ts";

const PRAGUE = [50.02, 14.41] as const;
/** Minutes after midnight on a clock in Prague. */
const clock = (d: Date) => {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Prague", hour: "2-digit", minute: "2-digit" }).format(d).split(":").map(Number);
  return h * 60 + m;
};

describe("daylight", () => {
  // Times from the almanac for Prague, summer time included.
  it.each([
    ["2026-06-21", 4 * 60 + 52, 21 * 60 + 15],
    ["2026-12-21", 7 * 60 + 58, 16 * 60 + 2],
    ["2026-03-20", 6 * 60 + 6, 18 * 60 + 14],
    ["2026-09-23", 6 * 60 + 49, 19 * 60],
  ])("knows when the sun rises and sets on %s", (day, rise, set) => {
    // Late in the evening and early in the morning it has to be the same day.
    for (const at of ["00:30", "12:00", "21:30"]) {
      const sun = sunTimes(new Date(`${day}T${at}:00+01:00`), ...PRAGUE);
      expect(Math.abs(clock(sun.rise) - rise), `rise ${at}`).toBeLessThan(4);
      expect(Math.abs(clock(sun.set) - set), `set ${at}`).toBeLessThan(4);
    }
  });

  // Times in UTC, worked out by hand from the solstice and the longitude. The day is the one at the course, not the one in Prague.
  it.each([
    ["Bandon", 43.19, -124.39, "2026-06-21T05:00Z", "2026-06-20T12:38Z", "2026-06-21T04:01Z"],
    ["Bandon", 43.19, -124.39, "2026-06-21T18:00Z", "2026-06-21T12:38Z", "2026-06-22T04:01Z"],
    ["Te Awanga", -39.64, 177.05, "2026-12-20T20:00Z", "2026-12-20T16:41Z", "2026-12-21T07:39Z"],
    ["Te Awanga", -39.64, 177.05, "2026-12-21T09:00Z", "2026-12-20T16:41Z", "2026-12-21T07:39Z"],
  ])("goes by the day at the course in %s", (_, lat, lon, now, rise, set) => {
    const sun = sunTimes(new Date(now), lat, lon);
    const off = (d: Date, at: string) => Math.abs(d.getTime() - Date.parse(at)) / 60_000;
    expect(off(sun.rise, rise), sun.rise.toISOString()).toBeLessThan(4);
    expect(off(sun.set, set), sun.set.toISOString()).toBeLessThan(4);
  });

  it("goes through the day in the right order and without jumps", () => {
    for (const day of ["2026-06-21", "2026-12-21"]) {
      const seen: Daytime[] = [];
      let was = lightAt(new Date(`${day}T00:00:00+01:00`), ...PRAGUE);
      for (let m = 0; m < 23 * 60; m++) {
        const light = lightAt(new Date(Date.parse(`${day}T00:00:00+01:00`) + m * 60_000), ...PRAGUE);
        expect(DAYTIMES.reduce((sum, t) => sum + light[t], 0)).toBeCloseTo(1, 6);
        for (const t of DAYTIMES) {
          expect(light[t]).toBeGreaterThanOrEqual(0);
          expect(Math.abs(light[t] - was[t]), `${day} ${m} ${t}`).toBeLessThan(0.06);
        }
        if (seen.at(-1) !== timeOf(light)) seen.push(timeOf(light));
        was = light;
      }
      expect(seen).toEqual(["night", "sunrise", "day", "sunset", "night"]);
    }
  });

  it("names the light picked by hand", () => {
    for (const t of DAYTIMES) expect(timeOf(lightOf(t))).toBe(t);
  });
});

describe("forecast", () => {
  const answer = (current: Record<string, unknown>) => ({
    current: {
      time: "2026-12-24T12:00", interval: 900, temperature_2m: 8, precipitation: 0, rain: 0, showers: 0, snowfall: 0,
      weather_code: 0, cloud_cover: 0, visibility: 24_000, wind_speed_10m: 3, wind_direction_10m: 270, ...current,
    },
  });
  it.each<[string, Record<string, unknown>, WeatherKind]>([
    ["a blue sky", {}, "clear"],
    ["some clouds", { weather_code: 2, cloud_cover: 55 }, "partly"],
    ["a grey sky", { weather_code: 3, cloud_cover: 100 }, "cloudy"],
    ["drizzle", { weather_code: 51, cloud_cover: 90, precipitation: 0.1, rain: 0.1 }, "rain"],
    ["a thunderstorm", { weather_code: 95, cloud_cover: 100, precipitation: 3, showers: 3 }, "rain"],
    ["freezing rain", { weather_code: 66, cloud_cover: 100, precipitation: 0.3, temperature_2m: -2 }, "rain"],
    ["rain the code does not mention", { weather_code: 3, cloud_cover: 100, precipitation: 0.4 }, "rain"],
    ["snowfall", { weather_code: 73, cloud_cover: 100, snowfall: 0.35, precipitation: 0.5, temperature_2m: -1 }, "snow"],
    ["snow showers", { weather_code: 85, cloud_cover: 80, snowfall: 0.1, temperature_2m: 1 }, "snow"],
    ["something falling in the frost", { weather_code: 3, cloud_cover: 100, precipitation: 0.4, temperature_2m: -6 }, "snow"],
    ["fog", { weather_code: 45, cloud_cover: 100, visibility: 180 }, "fog"],
    ["a poor view", { weather_code: 3, cloud_cover: 100, visibility: 600 }, "fog"],
  ])("recognises %s", (_, current, kind) => {
    const w = readForecast(answer(current));
    expect(w.kind).toBe(kind);
    for (const k of ["cover", "rain", "snow", "fog"] as const) {
      expect(w[k]).toBeGreaterThanOrEqual(0);
      expect(w[k]).toBeLessThanOrEqual(1);
    }
    expect(w.rain > 0).toBe(kind === "rain");
    expect(w.snow > 0).toBe(kind === "snow");
    if (kind === "fog") expect(w.fog).toBeGreaterThan(0.6);
    expect(w.temperature).toBe(current.temperature_2m ?? 8);
  });

  it("rains harder the more water falls", () => {
    const rain = (mm: number) => readForecast(answer({ weather_code: 61, precipitation: mm })).rain;
    expect(rain(1)).toBeGreaterThan(rain(0.1));
  });
  it("gets by without the less important numbers", () => {
    const w = readForecast({ current: { weather_code: 3 } });
    expect(w).toMatchObject({ kind: "cloudy", temperature: null, wind: null });
    expect(readForecast(answer({ visibility: null })).kind).toBe("clear");
  });
  it("refuses an answer without any weather in it", () => {
    for (const bad of [null, undefined, {}, "no", { current: null }, { current: { time: "x" } }, { error: true, reason: "x" }]) expect(() => readForecast(bad)).toThrow();
  });
});

describe("real wind", () => {
  it("blows away from where it comes from", () => {
    const blows = (from: number) => windVector(windFrom(5, from)).map((v) => Math.round(v * 10) / 10 + 0);
    expect(blows(0)).toEqual([0, -5]);
    expect(blows(90)).toEqual([-5, 0]);
    expect(blows(180)).toEqual([0, 5]);
    expect(blows(270)).toEqual([5, 0]);
  });
  it("never gets stronger than the game can take", () => {
    expect(windFrom(30, 10).speed).toBe(WIND_MAX);
    expect(windFrom(2.5, 10).speed).toBe(2.5);
    // The wind of the game itself keeps the same limit.
    for (let hole = 1; hole <= 18; hole++) expect(windFor(7, hole).speed).toBeLessThanOrEqual(WIND_MAX);
  });
});

describe("weather in the game", () => {
  const square = (x: number, y: number, r: number) => [x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r];
  const range: CourseData = {
    format: 1, id: "range", name: "", city: "", country: "CZ", region: "", layout: "osm", estimated: [], origin: [14, 50], attribution: "", source: "", relief: 0,
    outline: [[-60, -30, 60, -30, 60, 340, -60, 340]],
    areas: [{ k: "tee", r: [square(0, 0, 4)] }, { k: "fairway", r: [[-20, 20, 20, 20, 20, 280, -20, 280]] }, { k: "green", r: [square(0, 300, 14)] }],
    lines: [], trees: [], buildings: [],
    holes: [{ n: 1, par: 4, line: [[0, 0], [0, 300]], pin: [0, 300], length: 300 }],
  };
  const world = new HoleWorld(range, range.holes[0]);
  afterEach(() => { world.ground = SURFACES; });
  const runOut = (kind: WeatherKind, club: ClubId) => {
    world.ground = groundIn(kind);
    const sim = new BallSim(world, [0, 0], launch(clubById(club), Math.PI / 2, 1), { wind: CALM });
    while (!sim.done) sim.step();
    return { carry: sim.landed![1], run: sim.y - sim.landed![1] };
  };

  it("changes nothing on a dry day", () => {
    for (const kind of ["clear", "partly", "cloudy", "fog"] as const) {
      for (const id of Object.values(Surf)) expect(groundIn(kind)[id]).toEqual(SURFACES[id]);
      expect(greenDrag(groundIn(kind))).toBe(1);
    }
  });
  it.each(["driver", "iron5", "pw"] as const)("shortens the run of the %s on wet and snowy ground, but not much", (club) => {
    const dry = runOut("clear", club);
    for (const kind of ["rain", "snow"] as const) {
      const wet = runOut(kind, club);
      expect(wet.carry, kind).toBeCloseTo(dry.carry, 6);
      expect(wet.run, kind).toBeLessThan(dry.run);
      // Less than a tenth of the whole shot is lost.
      expect(dry.run - wet.run, kind).toBeLessThan((dry.carry + dry.run) * 0.1);
    }
    expect(runOut("snow", club).run).toBeLessThan(runOut("rain", club).run);
  });
  it("slows the green down, and the gauge counts with that", () => {
    const { pin } = world.hole;
    const from: [number, number] = [pin[0] - 6, pin[1]];
    // A little past the hole, so that the ball does not fall in.
    const yaw = 0.35;
    const length = (kind: WeatherKind) => {
      world.ground = groundIn(kind);
      const sim = new BallSim(world, from, strike(world, from, Surf.Green, "putter", yaw, 1), { wind: CALM });
      while (!sim.done) sim.step();
      return dist([sim.x, sim.y], from);
    };
    const dry = length("clear");
    const speed = () => { const l = strike(world, from, Surf.Green, "putter", yaw, 1); return Math.hypot(l.vx, l.vy); };
    const usual = speed();
    for (const kind of ["rain", "snow"] as const) {
      expect(Math.abs(length(kind) - dry), kind).toBeLessThan(dry * 0.05);
      expect(speed() / usual, kind).toBeCloseTo(Math.sqrt(greenDrag(groundIn(kind))), 1);
      expect(cupPower(world, from), kind).toBe(1);
    }
  });
  it("keeps the effects small", () => {
    for (const kind of WEATHER_KINDS) {
      const { roll, green, bounce, grip } = GROUND_EFFECT[kind];
      for (const v of [roll, green]) { expect(v).toBeGreaterThanOrEqual(1); expect(v).toBeLessThanOrEqual(1.5); }
      for (const v of [bounce, grip]) { expect(v).toBeGreaterThanOrEqual(0.7); expect(v).toBeLessThanOrEqual(1); }
      expect(PRESETS[kind].wind, "the game makes the wind up itself").toBeNull();
    }
  });
});

describe("weather service", () => {
  const NOW = Date.UTC(2026, 11, 24, 12);
  const good = { current: { weather_code: 61, precipitation: 0.5, cloud_cover: 100, temperature_2m: 6, wind_speed_10m: 4, wind_direction_10m: 200 } };
  const store = new Map<string, string>();
  const ask = vi.fn();
  beforeEach(() => {
    store.clear();
    ask.mockReset();
    vi.resetModules();
    vi.useFakeTimers({ now: NOW });
    vi.stubGlobal("window", { localStorage: {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
    } });
    vi.stubGlobal("fetch", ask);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const load = () => import("../src/game/forecast.ts");

  it("is asked for the place of the course", async () => {
    const { forecastUrl } = await load();
    const url = new URL(forecastUrl(50.0212, 14.4099));
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(url.searchParams.get("latitude")).toBe("50.021");
    expect(url.searchParams.get("longitude")).toBe("14.410");
    for (const key of ["temperature_2m", "cloud_cover", "precipitation", "snowfall", "visibility", "wind_speed_10m", "wind_direction_10m"]) expect(url.searchParams.get("current")!.split(",")).toContain(key);
    expect(url.searchParams.get("wind_speed_unit")).toBe("ms");
  });
  it("is asked once in a quarter of an hour, even after the page is opened again", async () => {
    ask.mockImplementation(async () => new Response(JSON.stringify(good)));
    expect(FRESH_MINUTES).toBeGreaterThanOrEqual(15);
    let { weatherAt } = await load();
    const [a, b] = await Promise.all([weatherAt("x", [14, 50]), weatherAt("x", [14, 50])]);
    expect(a).toEqual(b);
    expect(a!.kind).toBe("rain");
    vi.setSystemTime(NOW + (FRESH_MINUTES - 1) * 60_000);
    vi.resetModules();
    ({ weatherAt } = await load());
    expect(await weatherAt("x", [14, 50])).toEqual(a);
    expect(ask).toHaveBeenCalledTimes(1);
    await weatherAt("y", [15, 50]);
    expect(ask).toHaveBeenCalledTimes(2);
    vi.setSystemTime(NOW + (FRESH_MINUTES + 1) * 60_000);
    await weatherAt("x", [14, 50]);
    expect(ask).toHaveBeenCalledTimes(3);
  });
  it.each<[string, () => Promise<unknown>]>([
    ["cannot be reached", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["is broken", async () => new Response("oops", { status: 500 })],
    ["talks nonsense", async () => new Response("<html>")],
    ["knows nothing", async () => new Response(JSON.stringify({ error: true }))],
  ])("is left alone for a while when it %s", async (_, reply) => {
    ask.mockImplementation(reply);
    const { weatherAt } = await load();
    expect(await weatherAt("x", [14, 50])).toBeNull();
    expect(await weatherAt("x", [14, 50])).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
    vi.setSystemTime(NOW + (RETRY_MINUTES + 1) * 60_000);
    ask.mockImplementation(async () => new Response(JSON.stringify(good)));
    expect((await weatherAt("x", [14, 50]))!.kind).toBe("rain");
  });
  it("does not trust a saved forecast that is damaged", async () => {
    ask.mockImplementation(async () => new Response(JSON.stringify(good)));
    store.set("golfingers.weather.x", JSON.stringify({ at: NOW, weather: { kind: "lava" } }));
    const { weatherAt } = await load();
    expect((await weatherAt("x", [14, 50]))!.kind).toBe("rain");
  });
});

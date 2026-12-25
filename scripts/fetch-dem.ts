/**
 * Downloads the heights of the land around the courses and turns them into light grids.
 *
 *   npm run courses:heights                 all courses
 *   npm run courses:heights -- hostivar     a single one
 *
 * Writes data/dem/<source>.json with three grids: `near` covers the course, `mid` and `far` the country around it, so that
 * the hills on the horizon are the real ones. Run `npm run courses:build` afterwards. Behind a proxy set NODE_USE_ENV_PROXY=1.
 *
 * Czechia: Digital terrain model of the 5th generation (DMR 5G) by ČÚZK, the bare ground scanned from a plane, 2 m apart,
 * CC BY 4.0. Everywhere else, and beyond the Czech border: Copernicus DEM GLO-30, a surface model with one height for about
 * 30 m, which still has the woods and the houses on it. The build takes them off as well as it can, see lib-heights.ts.
 */
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { pack } from "../src/game/land.ts";
import type { Grid } from "../src/game/course/types.ts";
import { openTiff, type Tiff } from "./lib-tiff.ts";

export type Heights = {
  source: "DMR 5G" | "GLO-30";
  /** Metres between the measured heights. */
  resolution: number;
  attribution: string;
  /** Day of the download. */
  fetchedAt: string;
  /** Longitude and latitude of the zero point of the grids, the same as in the config of the course. */
  origin: [number, number];
  near: Grid;
  mid: Grid;
  far: Grid;
};

const DMR = process.env.DMR_URL ?? "https://ags.cuzk.gov.cz/arcgis2/rest/services/dmr5g/ImageServer/exportImage";
const GLO = "https://copernicus-dem-30m.s3.amazonaws.com";
const CREDIT = {
  "DMR 5G": "© ČÚZK, DMR 5G, CC BY 4.0",
  "GLO-30": "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved",
};

/** Metres around the area of the config that `near` covers: as far as the build draws anything. */
const PAD = 340;
const MID = { step: 30, reach: 2100 };
const FAR = { step: 120, reach: 8400 };
/** Metres between two heights of `near`. The Czech model has much more to tell than the other one. */
const NEAR = { "DMR 5G": 5, "GLO-30": 10 } as const;
/** Heights are kept in steps of this many metres. */
const UNIT = { near: 0.05, mid: 0.1, far: 0.5 };

const pause = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
async function load(url: string, headers: Record<string, string> = {}): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": "golf-course-builder", ...headers }, signal: AbortSignal.timeout(120_000) });
      if (res.ok || res.status === 404) return res;
      throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (attempt === 5) throw err;
      console.warn(`  ${new URL(url).host}: ${(err as Error).message}, again`);
      await pause(attempt * 4);
    }
  }
}

type Frame = { x: number; y: number; step: number; w: number; h: number };
type Place = { lon: number; lat: number; kx: number; ky: number };

/** Corners of a grid that covers a box, on whole multiples of its step. */
const frameOf = ([x0, y0, x1, y1]: readonly number[], step: number): Frame => {
  const [x, y] = [Math.floor(x0 / step) * step, Math.floor(y0 / step) * step];
  return { x, y, step, w: Math.ceil((x1 - x) / step) + 1, h: Math.ceil((y1 - y) / step) + 1 };
};

/** Mean of the four pixels around each corner of the grid. Row by row from the south, NaN where the model ends. */
async function dmr({ x, y, step, w, h }: Frame, at: Place): Promise<Float64Array> {
  const lon = (v: number) => at.lon + v / at.kx;
  const lat = (v: number) => at.lat + v / at.ky;
  const [x0, y0, x1, y1] = [x - step / 2, y - step / 2, x + (w - 0.5) * step, y + (h - 0.5) * step];
  const query = new URLSearchParams({
    bbox: [lon(x0), lat(y0), lon(x1), lat(y1)].map((v) => v.toFixed(8)).join(","), bboxSR: "4326", imageSR: "4326", size: `${2 * w},${2 * h}`,
    format: "tiff", pixelType: "F32", interpolation: "RSP_BilinearInterpolation", compression: "None", f: "image",
    // Otherwise the server makes the box higher or wider until its pixels are square in degrees, and says nothing.
    adjustAspectRatio: "false",
  });
  const file = new Uint8Array(await (await load(`${DMR}?${query}`)).arrayBuffer());
  const tiff = await openTiff(async (from, bytes) => file.subarray(from, from + bytes));
  if (tiff.w !== 2 * w || tiff.h !== 2 * h) throw new Error(`asked for ${2 * w} x ${2 * h} pixels, got ${tiff.w} x ${tiff.h}`);
  const off = Math.max(Math.abs(tiff.west - lon(x0)) * at.kx, Math.abs(tiff.west + tiff.dx * tiff.w - lon(x1)) * at.kx, Math.abs(tiff.north - lat(y1)) * at.ky, Math.abs(tiff.north - tiff.dy * tiff.h - lat(y0)) * at.ky);
  if (!(off < step / 10)) throw new Error(`the picture lies ${off.toFixed(1)} m off the box that was asked for`);
  const out = new Float64Array(w * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let sum = 0;
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const v = await tiff.at(2 * i + a, 2 * (h - 1 - j) + b);
        // Nothing in Czechia lies lower than 100 m or higher than 1610 m.
        sum += v === tiff.nodata || v < 60 || v > 1700 ? NaN : v;
      }
      out[j * w + i] = sum / 4;
    }
  return out;
}

const tiles = new Map<string, Promise<Tiff | null>>();
/** Tile of the Copernicus model whose south west corner is given, null over the open sea, where there is none. */
function tile(lat: number, lon: number): Promise<Tiff | null> {
  const name = `Copernicus_DSM_COG_10_${lat < 0 ? "S" : "N"}${String(Math.abs(lat)).padStart(2, "0")}_00_${lon < 0 ? "W" : "E"}${String(Math.abs(lon)).padStart(3, "0")}_00_DEM`;
  let t = tiles.get(name);
  if (!t) {
    const url = `${GLO}/${name}/${name}.tif`;
    const read = async (from: number, bytes: number) => new Uint8Array(await (await load(url, { range: `bytes=${from}-${from + bytes - 1}` })).arrayBuffer());
    t = load(url, { range: "bytes=0-0" }).then((res) => (res.status === 404 ? null : openTiff(read)));
    tiles.set(name, t);
  }
  return t;
}

/** Catmull-Rom: runs through all heights and flattens nothing. */
const spline = (t: number) => [((2 - t) * t - 1) * t * 0.5, ((3 * t - 5) * t * t + 2) * 0.5, (((4 - 3 * t) * t + 1) * t) * 0.5, ((t - 1) * t * t) * 0.5];

async function glo({ x, y, step, w, h }: Frame, at: Place): Promise<Float64Array> {
  /** Height of a pixel counted from the corner of the tile of the middle, whichever tile it lies in. */
  const [lat0, lon0] = [Math.floor(at.lat), Math.floor(at.lon)];
  const home = await tile(lat0, lon0);
  if (!home) throw new Error("no heights here");
  const { w: tw, h: th, dx, dy, west, north } = home;
  const pixel = async (px: number, py: number): Promise<number> => {
    const [tx, ty] = [Math.floor(px / tw), Math.floor(py / th)];
    const t = await tile(lat0 - ty, lon0 + tx);
    return t ? t.at(px - tx * tw, py - ty * th) : 0;
  };
  /** Wide grids take the mean of what lies between their corners. */
  const n = Math.max(1, Math.round(step / 30));
  const out = new Float64Array(w * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let sum = 0;
      for (let b = 0; b < n; b++)
        for (let a = 0; a < n; a++) {
          const lon = at.lon + (x + (i + (a + 0.5) / n - 0.5) * step) / at.kx;
          const lat = at.lat + (y + (j + (b + 0.5) / n - 0.5) * step) / at.ky;
          const [u, v] = [(lon - west) / dx - 0.5, (north - lat) / dy - 0.5];
          const [pu, pv] = [Math.floor(u), Math.floor(v)];
          const [cx, cy] = [spline(u - pu), spline(v - pv)];
          for (let q = 0; q < 4; q++) for (let p = 0; p < 4; p++) sum += cx[p] * cy[q] * (await pixel(pu + p - 1, pv + q - 1));
        }
      out[j * w + i] = sum / (n * n);
    }
  return out;
}

/** Cells next to the border that the Czech model knows only in part. */
const RIM = 2;
/**
 * Fills the part beyond the border from the other model. That one has the woods on it and counts from another sea, so it is
 * moved by the usual difference near the border. Returns the share that was filled.
 */
function join(z: Float64Array, other: Float64Array, w: number): number {
  const h = z.length / w;
  const near = (from: Uint8Array, reach: number) =>
    Uint8Array.from(from, (_, i) => {
      for (let b = Math.max(0, Math.floor(i / w) - reach); b <= Math.min(h - 1, Math.floor(i / w) + reach); b++)
        for (let a = Math.max(0, (i % w) - reach); a <= Math.min(w - 1, (i % w) + reach); a++) if (from[b * w + a]) return 1;
      return 0;
    });
  const abroad = near(Uint8Array.from(z, (v) => (Number.isNaN(v) ? 1 : 0)), RIM);
  const border = near(abroad, 6);
  const steps = Array.from(z, (v, i) => v - other[i]).filter((_, i) => border[i] && !abroad[i]).sort((a, b) => a - b);
  const move = steps[steps.length >> 1] ?? 0;
  let n = 0;
  for (let i = 0; i < z.length; i++) if (abroad[i]) (z[i] = other[i] + move), n++;
  return n / z.length;
}

const root = new URL("../data/", import.meta.url);
const only = process.argv.slice(2);
type Config = { id: string; source?: string; country: string; bbox: [number, number, number, number]; origin: [number, number] };
const configs: Config[] = [];
for (const file of (await readdir(new URL("config/", root))).sort()) configs.push(JSON.parse(await readFile(new URL(`config/${file}`, root), "utf8")));
await mkdir(new URL("dem/", root), { recursive: true });
for (const cfg of configs) {
  // Two courses of one resort share the data of the first one.
  if (cfg.source || (only.length && !only.includes(cfg.id))) continue;
  const [lon, lat] = cfg.origin;
  // The same plain projection as in build-courses.ts.
  const at: Place = { lon, lat, kx: 111320 * Math.cos((lat * Math.PI) / 180), ky: 111200 };
  const source = cfg.country === "CZ" ? "DMR 5G" : "GLO-30";
  const [w, s, e, n] = cfg.bbox;
  const box = [(w - lon) * at.kx - PAD, (s - lat) * at.ky - PAD, (e - lon) * at.kx + PAD, (n - lat) * at.ky + PAD];
  const wide = (r: number) => [-r, -r, r, r];
  const frames = { near: frameOf(box, NEAR[source]), mid: frameOf(wide(MID.reach), MID.step), far: frameOf(wide(FAR.reach), FAR.step) };
  const grids = {} as Record<"near" | "mid" | "far", Grid>;
  /** Share of each grid that lies beyond the border. */
  const foreign: Partial<Record<keyof typeof frames, number>> = {};
  for (const k of ["near", "mid", "far"] as const) {
    const f = frames[k];
    const z = source === "DMR 5G" ? await dmr(f, at) : await glo(f, at);
    if (z.some(Number.isNaN)) foreign[k] = join(z, await glo(f, at), f.w);
    grids[k] = { x: f.x, y: f.y, step: f.step, w: f.w, unit: UNIT[k], z: pack(Int32Array.from(z, (v) => Math.round(v / UNIT[k])), f.w) };
  }
  const share = foreign.far ?? 0;
  const data: Heights = {
    source, resolution: source === "DMR 5G" ? 2 : 30, attribution: share ? `${CREDIT[source]}. Beyond the border: ${CREDIT["GLO-30"]}` : CREDIT[source],
    fetchedAt: new Date().toISOString().slice(0, 10), origin: cfg.origin, ...grids,
  };
  await writeFile(new URL(`dem/${cfg.id}.json`, root), JSON.stringify(data));
  console.log(`${cfg.id}: ${source}, ${frames.near.w} x ${frames.near.h} heights ${frames.near.step} m apart${share ? `, ${Math.round(share * 100)} % of the wide view from GLO-30` : ""}`);
}

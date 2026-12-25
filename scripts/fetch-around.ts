/**
 * Downloads what stands around the courses and is not in data/osm: fences, walls and hedges, the clubhouse, and where the
 * woods and the waters lie on the hills as far as the horizon.
 *
 *   npm run courses:around                 all courses
 *   npm run courses:around -- hostivar     a single one
 *
 * Writes data/around/<source>.json. The wide country is kept as a raster on the grids of data/dem, so run
 * `npm run courses:heights` first and `npm run courses:build` afterwards. Behind a proxy set NODE_USE_ENV_PROXY=1.
 */
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { packCover } from "../src/game/land.ts";
import type { Grid } from "../src/game/course/types.ts";
import type { Heights } from "./fetch-dem.ts";
import { live, overpass, pause } from "./lib-fetch.ts";
import { overpassToFeatures, type Feature, type Pos } from "./lib-osm.ts";

export type Around = {
  attribution: string;
  source: string;
  /** Lines and closed lines with a "barrier" tag. */
  barriers: Feature[];
  /** Whatever may be the clubhouse, houses as well as points. */
  clubs: Feature[];
  /** The coast as far as the horizon, in metres from the zero point of the grids. */
  coast?: Pos[][];
  /** What covers the country at each corner of the grids: 0 open land, 1 woods, 2 water. */
  mid: string;
  far: string;
};

const BARRIER = /^(fence|wall|hedge|retaining_wall|city_wall|guard_rail|handrail)$/;
const PLACE = /^(restaurant|cafe|bar|pub)$/;
/** Fences and whatever may be the clubhouse. */
const isClose: Parameters<typeof live>[1] = ({ type, tags: t }) =>
  !!t && t.leisure !== "golf_course" && ((type === "way" && BARRIER.test(t.barrier)) || t.golf === "clubhouse" || t.building === "clubhouse" || "club" in t ||
    t.shop === "golf" || (t.sport === "golf" && !t.golf) || (/golf/i.test(t.name ?? "") && !t.highway) || PLACE.test(t.amenity) || t.tourism === "hotel");

const wide = ([w, s, e, n]: number[]) => {
  const b = `${s},${w},${n},${e}`;
  return `[out:json][timeout:170];
(
  wr["natural"~"^(wood|water)$"](${b});
  wr["landuse"~"^(forest|reservoir|basin)$"](${b});
  way["waterway"="riverbank"](${b});
  way["natural"="coastline"](${b});
);
out body geom;`;
};

/** Marks all corners of a grid that lie in a shape. Along each row the edges of all rings are crossed one after the other. */
function fill(on: Uint8Array, g: Grid, rings: Pos[][], value: number): void {
  const h = on.length / g.w;
  const edges = rings.flatMap((r) => r.slice(1).map((p, i) => [r[i], p] as const));
  const ys = edges.map(([a]) => a[1]);
  const [low, high] = [ys.reduce((a, b) => Math.min(a, b)), ys.reduce((a, b) => Math.max(a, b))];
  for (let j = Math.max(0, Math.ceil((low - g.y) / g.step)); j < h && g.y + j * g.step <= high; j++) {
    const y = g.y + j * g.step;
    const cuts = edges.filter(([a, b]) => a[1] > y !== b[1] > y).map(([a, b]) => a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])).sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2)
      for (let i = Math.max(0, Math.ceil((cuts[k] - g.x) / g.step)); i < g.w && g.x + i * g.step < cuts[k + 1]; i++) on[j * g.w + i] = value;
  }
}

/** Telephone numbers and the like stay in the map. */
const TAGS = ["name", "golf", "building", "building:levels", "height", "amenity", "tourism", "club", "sport", "shop", "barrier", "fence_type", "wall"];
const plain = (f: Feature): Feature => ({ ...f, properties: Object.fromEntries(TAGS.flatMap((k) => (f.properties[k] ? [[k, f.properties[k]]] : []))) });

const root = new URL("../data/", import.meta.url);
const only = process.argv.slice(2);
await mkdir(new URL("around/", root), { recursive: true });
for (const file of (await readdir(new URL("config/", root))).sort()) {
  const cfg = JSON.parse(await readFile(new URL(`config/${file}`, root), "utf8"));
  if (cfg.source || (only.length && !only.includes(cfg.id))) continue;
  const dem = JSON.parse(await readFile(new URL(`dem/${cfg.id}.json`, root), "utf8")) as Heights;
  const [lon, lat] = cfg.origin;
  const [kx, ky] = [111320 * Math.cos((lat * Math.PI) / 180), 111200];
  const near = await live(cfg.bbox, isClose);
  const close = overpassToFeatures(near.elements);
  const reach = -dem.far.x;
  const country = overpassToFeatures((await overpass(wide([lon - reach / kx, lat - reach / ky, lon + reach / kx, lat + reach / ky]), 40)).elements);
  const local = (r: Pos[]) => r.map((p): Pos => [(p[0] - lon) * kx, (p[1] - lat) * ky]);
  const isWater = (f: Feature) => f.properties.natural === "water" || "waterway" in f.properties || /^(reservoir|basin)$/.test(f.properties.landuse ?? "");
  const shapes = country.filter((f) => f.properties.natural !== "coastline").flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : []).map((r) => ({ rings: r.map(local), water: isWater(f) })));
  const raster = (g: Grid): string => {
    const on = new Uint8Array(g.w * g.w);
    for (const water of [false, true]) for (const s of shapes) if (s.water === water) fill(on, g, s.rings, water ? 2 : 1);
    return packCover(on);
  };
  const coast = country.flatMap((f) => (f.properties.natural !== "coastline" ? [] : f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.type === "Polygon" ? f.geometry.coordinates : []));
  const isBarrier = (f: Feature) => "barrier" in f.properties && f.geometry.type !== "Point";
  const data: Around = {
    attribution: "© OpenStreetMap contributors, ODbL 1.0", source: `OSM as of ${near.date}`,
    barriers: close.filter(isBarrier).map(plain), clubs: close.filter((f) => !isBarrier(f)).map(plain), mid: raster(dem.mid), far: raster(dem.far),
    ...(coast.length && { coast: coast.map((l) => local(l).map(([x, y]): Pos => [Math.round(x * 10) / 10, Math.round(y * 10) / 10])) }),
  };
  await writeFile(new URL(`around/${cfg.id}.json`, root), JSON.stringify(data));
  console.log(`${cfg.id}: ${data.barriers.length} fences and walls, ${data.clubs.length} places, ${shapes.length} woods and waters in the wide country`);
  await pause(2);
}

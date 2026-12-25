/**
 * Downloads raw course data from OpenStreetMap through the Overpass API.
 *
 *   npm run courses:fetch                 all courses
 *   npm run courses:fetch -- hostivar     a single one
 *   npm run courses:fetch -- --live kynzvart   straight from the main OpenStreetMap API
 *
 * Writes data/osm/<id>.geojson. Run `npm run courses:build` afterwards.
 * Behind a proxy set NODE_USE_ENV_PROXY=1, otherwise Node ignores HTTPS_PROXY.
 * When no Overpass server answers, the same objects come from the main OpenStreetMap API.
 * If that is out of reach too, scripts/fetch-overture.py writes the same files
 * from the Overture Maps release (which carries the original OSM tags).
 */
import { readFile, readdir, writeFile } from "node:fs/promises";
import {
  addGeometry, isWanted, overpassToFeatures, type ApiElement, type FeatureCollection, type OverpassElement,
} from "./lib-osm.ts";

const ENDPOINTS = process.env.OVERPASS_URL
  ? [process.env.OVERPASS_URL]
  : [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
      "https://overpass.private.coffee/api/interpreter",
    ];

/** Kilometre or so of surroundings, so that forests and rivers next to the course are complete. */
const PAD = 0.003;

/** What to ask for. `isWanted` in lib-osm.ts makes the same choice for the main API, keep them alike. */
function query([w, s, e, n]: number[]): string {
  const b = `${s - PAD},${w - PAD},${n + PAD},${e + PAD}`;
  return `[out:json][timeout:90];
(
  nwr["golf"](${b});
  wr["leisure"="golf_course"](${b});
  nwr["natural"~"^(water|wood|scrub|tree|tree_row|wetland|sand|beach|grassland|heath|coastline)$"](${b});
  way["waterway"](${b});
  wr["landuse"~"^(forest|farmland|meadow|grass|basin|reservoir)$"](${b});
  way["highway"](${b});
  way["railway"="rail"](${b});
  wr["building"](${b});
  wr["amenity"="parking"](${b});
);
out body geom;`;
}

const pause = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

/** The servers are free and often busy, so ask politely and more than once. */
async function overpass(q: string): Promise<{ elements: OverpassElement[]; date: string }> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await pause(attempt * 10);
    for (const url of ENDPOINTS) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "golf-course-builder" },
          body: new URLSearchParams({ data: q }),
          signal: AbortSignal.timeout(100_000),
        });
        const text = await res.text();
        // Overpass reports many of its errors as a web page, some even with status 200.
        if (!res.ok || !text.trimStart().startsWith("{"))
          throw new Error(/Error<\/strong>:([^<]+)/.exec(text)?.[1].trim() ?? `HTTP ${res.status}, not JSON`);
        const json = JSON.parse(text) as {
          elements: OverpassElement[]; remark?: string; osm3s?: { timestamp_osm_base?: string };
        };
        if (json.remark?.includes("error")) throw new Error(json.remark);
        return { elements: json.elements, date: json.osm3s?.timestamp_osm_base?.slice(0, 10) ?? "unknown" };
      } catch (err) {
        last = err;
        console.warn(`  ${new URL(url).host}: ${(err as Error).message}`);
      }
    }
  }
  throw new Error(`Overpass is not reachable (${(last as Error).message})`);
}

const API = "https://api.openstreetmap.org/api/0.6";
async function api(path: string): Promise<ApiElement[] | null> {
  const res = await fetch(`${API}/${path}`, { headers: { "user-agent": "golf-course-builder" }, signal: AbortSignal.timeout(100_000) });
  if (res.status === 400) return null; // More than 50 000 nodes in one piece.
  if (!res.ok) throw new Error(`OpenStreetMap API: HTTP ${res.status}`);
  return ((await res.json()) as { elements: ApiElement[] }).elements;
}

/** The live database. It has no filter by tags, so everything in the box is loaded and sorted out here. */
async function live([w, s, e, n]: number[]): Promise<{ elements: OverpassElement[]; date: string }> {
  const all = new Map<string, ApiElement>();
  const add = (list: ApiElement[]) => list.forEach((el) => all.set(`${el.type}/${el.id}`, el));
  const boxes = [[w - PAD, s - PAD, e + PAD, n + PAD]];
  while (boxes.length) {
    const b = boxes.pop()!;
    const got = await api(`map.json?bbox=${b.map((v) => v.toFixed(5)).join(",")}`);
    if (got) add(got);
    else {
      const [x, y] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
      boxes.push([b[0], b[1], x, y], [x, b[1], b[2], y], [b[0], y, x, b[3]], [x, y, b[2], b[3]]);
    }
    await pause(1);
  }
  // Forests and rivers reach far beyond the box, their rings close only with all the pieces.
  const inside = new Set(all.keys());
  const torn = [...all.values()].filter(
    (el) => el.type === "relation" && el.tags?.type === "multipolygon" && isWanted(el) &&
      el.members!.some((m) => m.type === "way" && !all.has(`way/${m.ref}`)),
  );
  for (const el of torn) {
    add((await api(`relation/${el.id}/full.json`)) ?? []);
    await pause(1);
  }
  return {
    elements: addGeometry([...all.values()]).filter((el) => inside.has(`${el.type}/${el.id}`) && isWanted(el)),
    date: new Date().toISOString().slice(0, 10),
  };
}

const args = process.argv.slice(2);
const direct = args.includes("--live");
const only = args.filter((a) => a !== "--live");
const root = new URL("../data/", import.meta.url);
for (const file of (await readdir(new URL("config/", root))).sort()) {
  const cfg = JSON.parse(await readFile(new URL(`config/${file}`, root), "utf8"));
  // Two courses of one resort share the data of the first one.
  if ((only.length && !only.includes(cfg.id)) || cfg.source) continue;
  console.log(`${cfg.id}: querying ${direct ? "the OpenStreetMap API" : "Overpass"}`);
  let from = direct ? "OpenStreetMap API" : "Overpass API";
  const { elements, date } = direct
    ? await live(cfg.bbox)
    : await overpass(query(cfg.bbox)).catch((err: Error) => {
        console.warn(`  ${err.message}, asking the OpenStreetMap API instead`);
        from = "OpenStreetMap API";
        return live(cfg.bbox);
      });
  const features = overpassToFeatures(elements);
  if (!features.some((f) => f.properties.leisure === "golf_course"))
    throw new Error(`${cfg.id}: the answer holds no golf course, keeping the old file`);
  const fc: FeatureCollection = {
    type: "FeatureCollection",
    attribution: "© OpenStreetMap contributors, ODbL 1.0",
    source: `${from}, OSM as of ${date}`,
    fetchedAt: new Date().toISOString().slice(0, 10),
    features,
  };
  await writeFile(new URL(`osm/${cfg.id}.geojson`, root), JSON.stringify(fc));
  console.log(`${cfg.id}: ${features.length} features, OSM as of ${date}`);
}

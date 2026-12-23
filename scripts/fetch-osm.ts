/**
 * Downloads raw course data from OpenStreetMap through the Overpass API.
 *
 *   npm run courses:fetch                 all courses
 *   npm run courses:fetch -- hostivar     a single one
 *
 * Writes data/osm/<id>.geojson. Run `npm run courses:build` afterwards.
 * Behind a proxy set NODE_USE_ENV_PROXY=1, otherwise Node ignores HTTPS_PROXY.
 * If Overpass is not reachable, scripts/fetch-overture.py writes the same files
 * from the Overture Maps release (which carries the original OSM tags).
 */
import { readFile, readdir, writeFile } from "node:fs/promises";
import { overpassToFeatures, type FeatureCollection, type OverpassElement } from "./lib-osm.ts";

const ENDPOINTS = process.env.OVERPASS_URL
  ? [process.env.OVERPASS_URL]
  : [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
      "https://overpass.private.coffee/api/interpreter",
    ];

/** Kilometre or so of surroundings, so that forests and rivers next to the course are complete. */
const PAD = 0.003;

function query([w, s, e, n]: number[]): string {
  const b = `${s - PAD},${w - PAD},${n + PAD},${e + PAD}`;
  return `[out:json][timeout:90];
(
  nwr["golf"](${b});
  wr["leisure"="golf_course"](${b});
  nwr["natural"~"^(water|wood|scrub|tree|tree_row|wetland|sand|beach|grassland|heath)$"](${b});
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
  throw new Error(`Overpass is not reachable (${(last as Error).message}). Try scripts/fetch-overture.py.`);
}

const only = process.argv.slice(2);
const root = new URL("../data/", import.meta.url);
for (const file of (await readdir(new URL("config/", root))).sort()) {
  const cfg = JSON.parse(await readFile(new URL(`config/${file}`, root), "utf8"));
  if (only.length && !only.includes(cfg.id)) continue;
  console.log(`${cfg.id}: querying Overpass`);
  const { elements, date } = await overpass(query(cfg.bbox));
  const features = overpassToFeatures(elements);
  if (!features.some((f) => f.properties.leisure === "golf_course"))
    throw new Error(`${cfg.id}: the answer holds no golf course, keeping the old file`);
  const fc: FeatureCollection = {
    type: "FeatureCollection",
    attribution: "© OpenStreetMap contributors, ODbL 1.0",
    source: `Overpass API, OSM as of ${date}`,
    fetchedAt: new Date().toISOString().slice(0, 10),
    features,
  };
  await writeFile(new URL(`osm/${cfg.id}.geojson`, root), JSON.stringify(fc));
  console.log(`${cfg.id}: ${features.length} features, OSM as of ${date}`);
}

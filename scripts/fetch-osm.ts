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
import { live, overpass, PAD } from "./lib-fetch.ts";
import { isWanted, overpassToFeatures, type FeatureCollection } from "./lib-osm.ts";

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
    ? await live(cfg.bbox, isWanted)
    : await overpass(query(cfg.bbox)).catch((err: Error) => {
        console.warn(`  ${err.message}, asking the OpenStreetMap API instead`);
        from = "OpenStreetMap API";
        return live(cfg.bbox, isWanted);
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

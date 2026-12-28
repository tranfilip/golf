/**
 * Looks for the places from which a course looks best on the home page: over every green, from all sides and from two distances. Nothing is drawn,
 * it only counts what there would be to see, see `look` and `worth` in src/scene/shots.ts. The best ones go into src/scene/album.ts by hand.
 *
 *   node scripts/find-views.mjs karlstejn [more courses]          takes about half a minute for each course
 */
import { readFile } from "node:fs/promises";
import { HoleWorld } from "../src/game/world.ts";
import { fileUrl } from "../src/lib/files.ts";
import { CARD, CUTS } from "../src/lib/pictures.ts";
import { lensOf } from "../src/scene/album.ts";
import { look, viewOf, worth } from "../src/scene/shots.ts";

const TURNS = [-150, -110, -75, -45, -20, 0, 20, 45, 75, 110, 150];
const DISTANCES = [85, 120];
const SHOWN = 6;

for (const id of process.argv.slice(2)) {
  const course = JSON.parse(await readFile(new URL(`../public${fileUrl(`/courses/${id}.json`)}`, import.meta.url), "utf8"));
  const found = { tall: [], wide: [], card: [] };
  for (const hole of course.holes) {
    const world = new HoleWorld(course, hole);
    for (const [kind, all] of Object.entries(found)) {
      const { lens, pitch } = lensOf(kind, kind === "card" ? CARD.page : CUTS[kind].page);
      for (const turn of TURNS)
        for (const dist of DISTANCES) {
          const seen = look(world, viewOf(world, { turn, dist, pitch }), lens);
          all.push({ view: [hole.n, turn, dist], worth: worth(seen), seen });
        }
    }
  }
  for (const [kind, all] of Object.entries(found)) {
    console.log(`\n${id} ${kind}: [hole, turn, metres]`);
    for (const { view, worth, seen } of all.sort((a, b) => b.worth - a.worth).slice(0, SHOWN)) {
      const parts = ["tree", "water", "sand", "lawn", "open", "house", "sky"].map((key) => `${key} ${(seen[key] * 100).toFixed(0)} %`);
      console.log(`  ${JSON.stringify(view).padEnd(16)} ${worth.toFixed(2)}   ${parts.join("  ")}`);
    }
  }
}

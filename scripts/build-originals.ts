/**
 * Draws the series Golfingers Originals: eight courses of nine holes that do not exist anywhere. Their plans are in
 * scripts/originals, one file for each of them.
 *
 *   public/courses/<id>.json        full geometry
 *   src/game/course/index.json      their summaries, behind those of the real courses
 *
 *   npm run courses:originals
 */
import { readFile, writeFile } from "node:fs/promises";
import type { CourseSummary } from "../src/game/course/types.ts";
import { ORIGINALS } from "./originals/index.ts";
import { summaryOf } from "./lib-summary.ts";
import { stamp } from "./stamp.ts";

const root = new URL("../", import.meta.url);
const list = new URL("src/game/course/index.json", root);
const index: CourseSummary[] = JSON.parse(await readFile(list, "utf8"));
const made: CourseSummary[] = [];
for (const plan of ORIGINALS) {
  const course = plan();
  await writeFile(new URL(`public/courses/${course.id}.json`, root), JSON.stringify(course));
  const summary = summaryOf(course);
  made.push(summary);
  console.log(`${course.id}: par ${summary.par}, ${summary.length} m, ${course.landmarks?.length ?? 0} landmarks, holes ${course.holes.map((h) => `${h.par}/${h.length}`).join(" ")}`);
}
await writeFile(list, `${JSON.stringify([...index.filter((c) => !c.series), ...made], null, 2)}\n`);
await stamp();

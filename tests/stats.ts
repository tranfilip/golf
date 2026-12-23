/** `node tests/stats.ts [course] [rounds]`: scores of three imagined players, for tuning the difficulty. */
import index from "../src/game/course/index.json" with { type: "json" };
import { HoleWorld } from "../src/game/world.ts";
import { AVERAGE, EXPERT, loadCourse, NOVICE, playHole } from "./helpers.ts";

const [only, rounds = "12"] = process.argv.slice(2);
const PLAYERS = { expert: EXPERT, average: AVERAGE, novice: NOVICE };
for (const { id } of index) {
  if (only && only !== id) continue;
  const course = loadCourse(id);
  const par = course.holes.reduce((s, h) => s + h.par, 0);
  const n = Number(rounds);
  const total = Object.fromEntries(Object.keys(PLAYERS).map((k) => [k, Array<number>(n).fill(0)]));
  const tally = Object.fromEntries(Object.keys(PLAYERS).map((k) => [k, { putts: 0, under: 0, aces: 0 }]));
  for (const hole of course.holes) {
    const world = new HoleWorld(course, hole);
    const line = Object.entries(PLAYERS).map(([name, skill]) => {
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const r = playHole(world, i * 17 + 3, skill);
        sum += r.strokes;
        total[name][i] += r.strokes;
        tally[name].putts += r.putts;
        if (r.strokes < hole.par) tally[name].under++;
        if (r.strokes === 1) tally[name].aces++;
      }
      return `${name} ${(sum / n).toFixed(1)}`;
    });
    if (process.env.VERBOSE) console.log(`${id} ${hole.n} par ${hole.par} ${hole.length} m: ${line.join(", ")}`);
  }
  for (const [name, list] of Object.entries(total)) {
    const avg = list.reduce((a, b) => a + b, 0) / n;
    const t = tally[name];
    console.log(`${id} ${name}: ${(avg - par).toFixed(1)} to par (best ${Math.min(...list) - par}, worst ${Math.max(...list) - par}), ` +
      `${(t.putts / n / course.holes.length).toFixed(2)} putts, ${(t.under / n).toFixed(1)} birdies or better, ${t.aces} aces`);
  }
}

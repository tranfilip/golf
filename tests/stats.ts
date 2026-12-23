/** `node tests/stats.ts [course]`: bot averages per hole and roll-out per club, for tuning. */
import { CLUBS } from "../src/game/clubs.ts";
import index from "../src/game/course/index.json" with { type: "json" };
import { BallSim, launch } from "../src/game/physics.ts";
import { HoleWorld } from "../src/game/world.ts";
import { loadCourse, playHole } from "./helpers.ts";

const only = process.argv[2];
for (const { id } of index) {
  if (only && only !== id) continue;
  const course = loadCourse(id);
  let sum = 0;
  for (const hole of course.holes) {
    const t0 = performance.now();
    const world = new HoleWorld(course, hole);
    const built = performance.now() - t0;
    const runs = Array.from({ length: 6 }, (_, i) => playHole(world, i * 17 + hole.n));
    const avg = runs.reduce((s, r) => s + r.strokes, 0) / runs.length;
    sum += avg;
    console.log(`${id} ${hole.n} par ${hole.par} avg ${avg.toFixed(1)} build ${built.toFixed(0)}ms trees ${world.trees.length} | ${runs[0].log.join(" | ")}`);
    if (hole.n === 1) {
      const [a, b] = hole.line;
      const yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (const c of CLUBS.slice(0, -1)) {
        const s = new BallSim(world, a, launch(c, yaw, 1), false);
        while (!s.done) s.step();
        console.log(`   ${c.id} lands ${Math.hypot(s.landed![0] - a[0], s.landed![1] - a[1]).toFixed(0)} runs ${Math.hypot(s.x - s.landed![0], s.y - s.landed![1]).toFixed(1)} in ${s.time.toFixed(1)}s`);
      }
    }
  }
  console.log(`${id}: total ${sum.toFixed(1)} vs par ${course.holes.reduce((s, h) => s + h.par, 0)}`);
}

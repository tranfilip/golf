import { readFileSync } from "node:fs";
import type { CourseData } from "../src/game/course/types.ts";
import { clubById } from "../src/game/clubs.ts";
import { rng, type Vec2 } from "../src/game/geom.ts";
import { BallSim, preview } from "../src/game/physics.ts";
import { advise, settle, strike, targetPower } from "../src/game/rules.ts";
import type { HoleWorld } from "../src/game/world.ts";

export const loadCourse = (id: string): CourseData =>
  JSON.parse(readFileSync(new URL(`../public/courses/${id}.json`, import.meta.url), "utf8"));

/** Plays a hole the way a decent player follows the on-screen help. */
export function playHole(world: HoleWorld, seed: number, sloppy = 0.05): { strokes: number; log: string[] } {
  const rand = rng(seed);
  const luck = () => rand() * 2 - 1;
  let ball: Vec2 = world.hole.line[0];
  let strokes = 0;
  const log: string[] = [];
  while (strokes < 25) {
    const lie = world.surfaceAt(ball[0], ball[1]);
    const a = advise(world, ball, lie);
    let yaw = a.yaw;
    const power = targetPower(world, ball, lie, clubById(a.club), a.target);
    if (a.club === "putter") {
      // Turn against the break, as the drawn line lets the player do.
      for (let i = 0; i < 6; i++) {
        const end = preview(world, ball, strike(world, ball, lie, a.club, yaw, power)).end;
        const miss = Math.atan2(end[1] - ball[1], end[0] - ball[0]) - a.yaw;
        if (Math.hypot(end[0] - world.hole.pin[0], end[1] - world.hole.pin[1]) < 0.02) break;
        yaw -= Math.atan2(Math.sin(miss), Math.cos(miss)) * 0.8;
      }
    }
    const hit = Math.min(1, power * (1 + luck() * sloppy));
    const sim = new BallSim(world, ball, strike(world, ball, lie, a.club, yaw + luck() * 0.012, hit, luck()));
    while (!sim.done) sim.step();
    const r = settle(world, sim, ball);
    log.push(`${a.club}@${hit.toFixed(2)} lie ${lie} -> ${r.outcome} ${Math.hypot(r.ball[0] - world.hole.pin[0], r.ball[1] - world.hole.pin[1]).toFixed(1)}`);
    strokes += r.strokes;
    ball = r.ball;
    if (r.outcome === "holed") break;
  }
  return { strokes, log };
}

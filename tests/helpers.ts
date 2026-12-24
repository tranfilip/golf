import { readFileSync } from "node:fs";
import type { CourseData } from "../src/game/course/types.ts";
import { clubById, isPutter, type ClubId } from "../src/game/clubs.ts";
import { dist, rng, type Vec2 } from "../src/game/geom.ts";
import { BallSim } from "../src/game/physics.ts";
import { advise, isGimme, NO_LUCK, puttAim, rollLuck, settle, strike, targetPower, type Luck } from "../src/game/rules.ts";
import { rhythmOf } from "../src/game/stroke.ts";
import { POWER_MAX } from "../src/game/strokeconfig.ts";
import type { SurfId } from "../src/game/surface.ts";
import { windOver } from "../src/game/themes.ts";
import { windFor } from "../src/game/weather.ts";
import type { HoleWorld } from "../src/game/world.ts";

export const loadCourse = (id: string): CourseData =>
  JSON.parse(readFileSync(new URL(`../public/courses/${id}.json`, import.meta.url), "utf8"));

/**
 * What tells one player from another.
 * `timing` is the usual error of a tap in seconds, `reading` the usual share of wind and slope they get wrong.
 */
export type Skill = { timing: number; reading: number };
export const NOVICE: Skill = { timing: 0.08, reading: 0.8 };
export const AVERAGE: Skill = { timing: 0.05, reading: 0.5 };
export const EXPERT: Skill = { timing: 0.028, reading: 0.2 };
export const PERFECT: Skill = { timing: 0, reading: 0 };

/** `aim` is how far away the point of a putt is, other clubs do not use it. */
export type Plan = { club: ClubId; yaw: number; power: number; aim: number };

/** A putt that would only just get there never drops with the smallest error, so everybody aims this many metres past the hole. */
const PAST = 0.35;

/** Direction and power that bring the ball to the target in this wind and on this slope. A putt is hit with 100 % at a point that lies closer or farther. */
function solve(world: HoleWorld, ball: Vec2, lie: SurfId, plan: Plan, target: Vec2): Plan {
  const { club } = plan;
  let { yaw, power, aim } = plan;
  const putt = isPutter(clubById(club));
  const want = dist(ball, target) + (putt ? PAST : 0);
  for (let i = 0; i < 4; i++) {
    const sim = new BallSim(world, ball, strike(world, ball, lie, club, yaw, power, 0, undefined, aim), { obstacles: false });
    while (!sim.done) sim.step();
    const got = dist([sim.x, sim.y], ball);
    if (sim.captured || got < want * 0.3) break;
    const miss = Math.atan2(sim.y - ball[1], sim.x - ball[0]) - plan.yaw;
    yaw -= Math.atan2(Math.sin(miss), Math.cos(miss)) * 0.9;
    const more = 1 + (want / got - 1) * 0.8;
    if (putt) aim = Math.max(0.1, aim * more);
    else power = Math.min(1, Math.max(0.03, power * more));
  }
  return { club, yaw, power, aim };
}

export type Stroke = Plan & { sway: number; luck: Luck };

/** One stroke of a player who follows the help on the screen and has to judge wind and slope alone. */
export function playStroke(world: HoleWorld, ball: Vec2, lie: SurfId, skill: Skill, random: () => number): Stroke {
  /** Roughly a bell curve with a spread of 1. */
  const noise = () => (random() + random() + random() + random() - 2) * 1.73;
  const a = advise(world, ball, lie);
  const plain: Plan = { club: a.club, yaw: a.yaw, power: targetPower(world, ball, lie, clubById(a.club), dist(ball, a.target)), aim: puttAim(ball, world.hole.pin) + PAST };
  const right = solve(world, ball, lie, plain, a.target);
  const [e1, e2] = [1 - skill.reading * noise(), 1 - skill.reading * noise()];
  const r = rhythmOf(a.club, lie, random());
  // Now and then everybody taps far too early or too late.
  const tap = () => noise() * skill.timing * (random() < 0.07 ? 3 : 1);
  const sway = Math.sin((Math.PI * tap()) / r.cross);
  const power = plain.power + (right.power - plain.power) * e2 + (tap() * POWER_MAX) / r.cross;
  return {
    club: a.club, yaw: plain.yaw + (right.yaw - plain.yaw) * e1, power: Math.min(POWER_MAX, Math.max(0.03, power)), aim: plain.aim + (right.aim - plain.aim) * e2,
    sway, luck: skill.timing ? rollLuck(random) : NO_LUCK,
  };
}

export function playHole(world: HoleWorld, seed: number, skill: Skill = AVERAGE): { strokes: number; putts: number; first: Vec2; log: string[] } {
  const random = rng(seed * 7919 + world.hole.n);
  world.wind = windOver(world.rules, windFor(seed, world.hole.n));
  let ball: Vec2 = world.hole.line[0];
  let first = ball;
  let strokes = 0;
  let putts = 0;
  const log: string[] = [];
  while (strokes < 25) {
    const lie = world.surfaceAt(ball[0], ball[1]);
    const s = playStroke(world, ball, lie, skill, random);
    const sim = new BallSim(world, ball, strike(world, ball, lie, s.club, s.yaw, s.power, s.sway, s.luck, s.aim));
    while (!sim.done) sim.step();
    const r = settle(world, sim, ball);
    log.push(`${s.club}@${s.power.toFixed(2)} lie ${lie} -> ${r.outcome} ${dist(r.ball, world.hole.pin).toFixed(1)}`);
    if (!strokes) first = r.ball;
    strokes += r.strokes;
    if (s.club === "putter") putts++;
    ball = r.ball;
    if (r.outcome === "holed") break;
    if (r.outcome === "rest" && isGimme(world, ball)) {
      strokes++;
      putts++;
      break;
    }
  }
  return { strokes, putts, first, log };
}

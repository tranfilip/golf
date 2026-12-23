/** Scoring, penalties and the little bit of caddie help: aim, club and target power. */
import { CLUBS, clubById, isPutter, liePower, putterRange, runOut, suggestClub, type Club, type ClubId } from "./clubs.ts";
import { dist, lineLength, pointOnLine, projectOnLine, type Vec2 } from "./geom.ts";
import { launch, type BallSim, type Launch } from "./physics.ts";
import { Surf, SURFACES, type SurfId } from "./surface.ts";
import type { HoleWorld } from "./world.ts";

export type Round = {
  v: 1;
  courseId: string;
  /** Strokes of every finished hole, penalties included. */
  scores: number[];
  /** Strokes on the hole being played. */
  strokes: number;
  /** Ball position on the hole being played, null on the tee. */
  ball: Vec2 | null;
};

export const newRound = (courseId: string): Round => ({ v: 1, courseId, scores: [], strokes: 0, ball: null });

export type Outcome = "holed" | "rest" | "water" | "out";

/** Applies a finished shot. Water costs a stroke and a drop at the bank, out of bounds a stroke and a replay. */
export function settle(world: HoleWorld, sim: BallSim, from: Vec2): { outcome: Outcome; strokes: number; ball: Vec2 } {
  const last = sim.events[sim.events.length - 1];
  if (last?.type === "holed") return { outcome: "holed", strokes: 1, ball: world.hole.pin };
  if (last?.type === "splash") return { outcome: "water", strokes: 2, ball: world.dropPoint(last.entry, from) };
  if (last?.type === "rest" && last.out) return { outcome: "out", strokes: 2, ball: from };
  return { outcome: "rest", strokes: 1, ball: [sim.x, sim.y] };
}

/** How the golfer feels about a shot that did not go in: 2 great, 1 good, 0 calm, −1 bad. */
export function reactionTo(world: HoleWorld, outcome: Outcome, ball: Vec2, from: SurfId, lipped: boolean): 2 | 1 | 0 | -1 {
  if (outcome !== "rest" || lipped) return -1;
  const lie = world.surfaceAt(ball[0], ball[1]);
  const left = dist(ball, world.hole.pin);
  if (lie === Surf.Bunker) return -1;
  if (from === Surf.Green) return left < 3.5 ? 0 : -1;
  if (lie === Surf.Green) return left < 4 ? 2 : 1;
  if (from === Surf.Tee) return lie === Surf.Fairway ? 1 : 0;
  return 0;
}

export type ScoreKey = "ace" | "albatross" | "eagle" | "birdie" | "par" | "bogey" | "double" | "triple" | "over";
export function scoreKey(strokes: number, par: number): ScoreKey {
  if (strokes === 1) return "ace";
  const d = strokes - par;
  if (d <= -3) return "albatross";
  return (["eagle", "birdie", "par", "bogey", "double", "triple"] as const)[d + 2] ?? "over";
}

export const toPar = (scores: readonly number[], pars: readonly number[]) =>
  scores.reduce((sum, s, i) => sum + s - pars[i], 0);

/** Plus sign for scores over par, "E" for level. */
export const formatToPar = (d: number) => (d === 0 ? "E" : d > 0 ? `+${d}` : `−${-d}`);

// ---- caddie ----------------------------------------------------------------

export const reachOf = (club: Club, lie: SurfId) => (club.carry + runOut(club)) * liePower(club, lie);

/** Point the player probably wants to hit: the pin, or a safe spot down the fairway. */
export function suggestTarget(world: HoleWorld, ball: Vec2, lie: SurfId): Vec2 {
  const pin = world.hole.pin;
  const longest = CLUBS[lie === Surf.Tee ? 0 : 1];
  const max = reachOf(longest, lie);
  if (dist(ball, pin) <= max * 1.02) return pin;
  const line = world.hole.line;
  const total = lineLength(line);
  const at = projectOnLine(ball, line);
  let fallback: Vec2 | null = null;
  for (let s = Math.min(total, at + max * 1.25); s > at + max * 0.4; s -= 4) {
    const p = pointOnLine(line, s);
    const d = dist(ball, p);
    if (d > max) continue;
    fallback ??= p;
    // Where the ball first lands matters as much as where it stops.
    const back = 1 - 0.1;
    const l: Vec2 = [ball[0] + (p[0] - ball[0]) * back, ball[1] + (p[1] - ball[1]) * back];
    const good = (q: Vec2) => {
      const k = world.surfaceAt(q[0], q[1]);
      return (k === Surf.Fairway || k === Surf.Semi || k === Surf.Green || k === Surf.Fringe) && world.waterDistance(q[0], q[1]) > 6;
    };
    if (good(p) && good(l)) return p;
  }
  return fallback ?? pin;
}

export type Advice = { target: Vec2; yaw: number; club: ClubId };
export function advise(world: HoleWorld, ball: Vec2, lie: SurfId): Advice {
  const target = suggestTarget(world, ball, lie);
  const yaw = Math.atan2(target[1] - ball[1], target[0] - ball[0]);
  return { target, yaw, club: suggestClub(dist(ball, target), lie) };
}

/** Meter reading (0 to 1) that covers the distance to the target, 1 when the club is too short. */
export function targetPower(world: HoleWorld, ball: Vec2, lie: SurfId, club: Club, target: Vec2): number {
  const d = dist(ball, target);
  if (isPutter(club)) {
    // Uphill costs length, downhill gives it back; a little extra carries the ball to the cup.
    const climb = world.height(target[0], target[1]) - world.height(ball[0], ball[1]);
    const need = d + 0.35 + (climb * 9.81 * 5) / 7 / SURFACES[Surf.Green].roll;
    return Math.min(1, Math.max(0.04, need / putterRange(dist(ball, world.hole.pin))));
  }
  return Math.min(1, Math.max(0.05, d / reachOf(club, lie)));
}

/** Turns a stopped meter into a launch. `luck` is a random number from -1 to 1. */
export function strike(world: HoleWorld, ball: Vec2, lie: SurfId, clubId: ClubId, yaw: number, power: number, luck = 0): Launch {
  const club = clubById(clubId);
  if (isPutter(club)) return launch(club, yaw, power * putterRange(dist(ball, world.hole.pin)));
  const spray = (SURFACES[lie].spray * Math.PI) / 180;
  // The same roll of the dice decides direction and, less visibly, length.
  const length = 1 + 0.35 * spray * Math.sin(luck * 7);
  return launch(club, yaw + luck * spray, power * length * liePower(club, lie));
}

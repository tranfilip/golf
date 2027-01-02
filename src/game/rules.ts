/** Scoring, penalties and the little bit of caddie help: aim, club and target power. */
import { clubById, clubChoice, isPutter, PUTT_MAX, type Club, type ClubId } from "./clubs.ts";
import { clamp, dist, lineLength, pointOnLine, projectOnLine, stringSeed, type Vec2 } from "./geom.ts";
import { BallSim, foresee, fullLength, launch, seekSpeed, type Launch } from "./physics.ts";
import { cloudClub, cupPutt, pinPower, playsLike, puttLimit, reachOf, suggestClub } from "./reach.ts";
import { drift, overswing, sidespin } from "./stroke.ts";
import { SPREAD_FULL_AT } from "./strokeconfig.ts";
import { Surf, SURFACES, type SurfId } from "./surface.ts";
import { greenDrag, groundIn, windFor, type WeatherKind, type Wind } from "./weather.ts";
import type { HoleWorld } from "./world.ts";

const RAD = Math.PI / 180;
/** More sidespin than this no stroke gives, the ball would fly back to the player. A stroke at the end of the bar has 1.3. */
const SPIN_MAX = 1.6;

/** All that decides where a struck ball ends up, besides the hole and the place it is struck from. */
export type Shot = {
  launch: Launch;
  /** Wind over the hole and the weather that the ground was in. */
  wind: Wind;
  weather: WeatherKind;
  /** Only for the statistics. A shot that was saved before there were any does not have it. */
  club?: ClubId;
};

export type Round = {
  v: 1;
  courseId: string;
  /** Strokes of every finished hole, penalties included. */
  scores: number[];
  /** Strokes on the hole being played. */
  strokes: number;
  /** Ball position on the hole being played, null on the tee. */
  ball: Vec2 | null;
  /** Decides the weather of the whole round. Rounds saved before there was any wind do not have it. */
  seed?: number;
  /** Only in a saved round: the ball that was on its way. If the page is closed before it stops, `playOut` finds out what has become of it. */
  shot?: Shot;
};

export const newRound = (courseId: string, seed = Math.floor(Math.random() * 1e6)): Round => ({ v: 1, courseId, scores: [], strokes: 0, ball: null, seed });

/** Wind the game makes up for the hole that is being played. */
export const roundWind = (r: Round): Wind => windFor(r.seed ?? stringSeed(r.courseId) % 1e6, r.scores.length);

export type Outcome = "holed" | "rest" | "water" | "out";

/**
 * Applies a finished shot. Water costs a stroke and a drop at the bank, out of bounds a stroke and a replay.
 * A ball that nobody could stand next to is moved a few steps for free, see `HoleWorld.relief`.
 */
export function settle(world: HoleWorld, sim: BallSim, from: Vec2): { outcome: Outcome; strokes: number; ball: Vec2 } {
  const last = sim.events[sim.events.length - 1];
  if (last?.type === "holed") return { outcome: "holed", strokes: 1, ball: world.hole.pin };
  if (last?.type === "splash") return { outcome: "water", strokes: 2, ball: world.relief(world.dropPoint(last.entry, from)) };
  if (last?.type === "rest" && last.out) return { outcome: "out", strokes: 2, ball: from };
  return { outcome: "rest", strokes: 1, ball: world.relief([sim.x, sim.y]) };
}

/** Counts a finished shot. `ball` is where the round goes on from, null once the hole is finished. */
export function count(round: Round, r: ReturnType<typeof settle>): Round {
  const strokes = round.strokes + r.strokes;
  return r.outcome === "holed" ? { ...round, scores: [...round.scores, strokes], strokes: 0, ball: null } : { ...round, strokes, ball: r.ball };
}

/** Brings a shot to its end that was cut short, by the very same rules as if somebody had watched it. */
export function playOut(world: HoleWorld, round: Round, shot: Shot): { sim: BallSim; outcome: Outcome; round: Round } {
  const from = round.ball ?? world.hole.line[0];
  world.ground = groundIn(shot.weather, world.course.theme);
  world.wind = shot.wind;
  const sim = new BallSim(world, from, shot.launch);
  while (!sim.done) sim.step();
  const r = settle(world, sim, from);
  return { sim, outcome: r.outcome, round: count(round, r) };
}

/** A ball that stops this close to the hole, in metres, is tapped in without asking. It costs the one stroke it would take. */
export const GIMME = 2;
export const isGimme = (world: HoleWorld, ball: Vec2): boolean => dist(ball, world.hole.pin) <= GIMME;

/**
 * The stroke that finishes a hole from a short distance. Tries a few lines and speeds until one of them really drops,
 * so the ball rolls by the same rules as any other putt. Null where the slope allows none of them.
 */
export function tapIn(world: HoleWorld, ball: Vec2): Launch | null {
  const { pin } = world.hole;
  const d = dist(ball, pin);
  const yaw = Math.atan2(pin[1] - ball[1], pin[0] - ball[0]);
  const club = clubById("putter");
  const drag = greenDrag(world.ground);
  for (const extra of [0.45, 0.9, 0.25, 1.5, 2.2])
    for (let i = 0; i < 25; i++) {
      // Straight at the hole first, then a little more to either side.
      const off = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.6 * RAD;
      const l = launch(club, yaw + off, (d + extra) * drag);
      if (foresee(world, ball, l).holed) return l;
    }
  return null;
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

/** Results that deserve more than a dance: an ace and anything at least two under par. */
export const isFeat = (key: ScoreKey) => key === "ace" || key === "albatross" || key === "eagle";

/** Plus sign for scores over par, "E" for level. */
export const formatToPar = (d: number) => (d === 0 ? "E" : d > 0 ? `+${d}` : `−${-d}`);

// ---- caddie ----------------------------------------------------------------

/** Point the player probably wants to hit: the pin, or a safe spot down the fairway. */
export function suggestTarget(world: HoleWorld, ball: Vec2, lie: SurfId): Vec2 {
  const pin = world.hole.pin;
  const max = Math.max(...clubChoice(lie).map((id) => reachOf(clubById(id), lie, world.ground)));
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
      return (k === Surf.Fairway || k === Surf.Semi || k === Surf.Green || k === Surf.Fringe) && world.firmDistance(q[0], q[1]) > 6;
    };
    if (good(p) && good(l)) return p;
  }
  // Nobody is sent into the air between two islands on purpose: rather a short stroke to the last solid ground.
  if (world.airy)
    for (const room of [7, 4])
      for (let s = Math.min(total, at + max * 1.25); s > at + 12; s -= 3) {
        const p = pointOnLine(line, s);
        if (dist(ball, p) <= max && world.firmDistance(p[0], p[1]) > room && !world.beyond(p[0], p[1])) return p;
      }
  return fallback ?? pin;
}

export type Advice = { target: Vec2; yaw: number; club: ClubId };
export function advise(world: HoleWorld, ball: Vec2, lie: SurfId): Advice {
  const target = suggestTarget(world, ball, lie);
  const yaw = Math.atan2(target[1] - ball[1], target[0] - ball[0]);
  return { target, yaw, club: cloudClub(world, ball, lie, target, suggestClub(playsLike(world, ball, target), lie, world.ground)) };
}

/**
 * Gauge reading (0 to 1) that covers `far` metres, 1 when the club is too short. It counts with level ground and still
 * air, slope and wind are up to the player. Only at the hole it knows the hills of a real course, see `pinPower`. The gauge of a putt is made for its way to the hole, so that is always 1.
 */
export function targetPower(world: HoleWorld, ball: Vec2, lie: SurfId, club: Club, far: number): number {
  if (isPutter(club)) return 1;
  // At the hole it is the mark on the gauge, which knows the ground around it.
  const power = Math.abs(far - dist(ball, world.hole.pin)) < 1e-6 ? pinPower(world, ball, lie, club) : far / reachOf(club, lie, world.ground);
  return Math.min(1, Math.max(0.05, power));
}

/** Metres to the point a putt is aimed at before the player moves it: the hole. */
export const puttAim = (ball: Vec2, pin: Vec2): number => Math.min(PUTT_MAX, dist(ball, pin));

/** Mark of the hole on the gauge of the putter. It is 100 % by the way the gauge is made, see `cupPutt`, or Infinity where no putt gets there. */
export const cupPower = (world: HoleWorld, ball: Vec2): number => (cupPutt(world, ball).metres < dist(ball, world.hole.pin) ? Infinity : 1);

/** Keeps the point a putt is aimed at on the green or its fringe: the farthest one up to `aim` metres away that a putt can get to. Where there is no green in that direction, it is that farthest point. */
export function onGreen(world: HoleWorld, ball: Vec2, yaw: number, aim: number): number {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const most = puttLimit(world, ball, yaw, aim);
  for (let d = most; d > 0; d -= 0.2) {
    const k = world.surfaceAt(ball[0] + c * d, ball[1] + s * d);
    if (k === Surf.Green || k === Surf.Fringe) return d;
  }
  return most;
}

/** The point of a putt can be moved this close to the ball, in metres. */
const AIM_MIN = 0.3;
/** Moves the point farther away or closer. The farther it is, the longer the step, and the same way back always leads to the same place. */
export function moveAim(world: HoleWorld, ball: Vec2, yaw: number, aim: number, step: number): number {
  const now = onGreen(world, ball, yaw, aim);
  const next = (now + 1) * Math.exp(step) - 1;
  return onGreen(world, ball, yaw, Math.min(PUTT_MAX, Math.max(Math.min(AIM_MIN, now), next)));
}

/** Random part of a stroke, every number from -1 to 1. It turns the ball aside, the length is always what the gauge says. */
export type Luck = { side: number; kick: number };
export const NO_LUCK: Luck = { side: 0, kick: 0 };
export const rollLuck = (random: () => number = Math.random): Luck => ({ side: random() * 2 - 1, kick: random() * 2 - 1 });

/**
 * Turns what the player did into a launch.
 *
 * @param sway   where the aiming line was stopped, 1 is the far left (hook), −1 the far right (slice)
 * @param power  reading of the gauge as a share of the length shown next to the club, above 1 it is an overswing. For a putt 1 is the hole
 */
export function strike(world: HoleWorld, ball: Vec2, lie: SurfId, clubId: ClubId, yaw: number, power: number, sway = 0, luck = NO_LUCK): Launch {
  const club = clubById(clubId);
  const over = overswing(power);
  const side = drift(sway);
  // A perfect stroke starts exactly where it was aimed, the ball's own spread comes in with the distance from the line.
  const loose = luck.side * Math.min(1, Math.abs(side) / SPREAD_FULL_AT);
  if (isPutter(club)) {
    const off = side * (1 + 0.5 * over) * club.push + loose * club.spread;
    return launch(club, yaw + off * RAD, power * cupPutt(world, ball).load);
  }
  const { spray } = SURFACES[lie];
  // An easy swing is under better control, a wild one multiplies whatever was wrong and adds some of its own.
  const err = clamp(sidespin(sway) * (1 + over) + luck.side * 0.5 * over, -SPIN_MAX, SPIN_MAX);
  const wide = club.spread * spray * (0.7 + 0.3 * Math.min(1, power));
  // A path is hard: the club bounces and the ball jumps off somewhere.
  const kick = lie === Surf.Path ? luck.kick : 0;
  // A slice sets off a little to the left and a hook to the right, only then does the spin take them to their side.
  const off = clamp(err, -1, 1) * club.push + loose * wide + kick * 6;
  return launch(club, yaw + off * RAD, shareOf(world, lie, club, power), err * club.curve, world.ground);
}

/** Share of the club's full length that this reading of the gauge is worth. */
const shareOf = (world: HoleWorld, lie: SurfId, club: Club, power: number) => (power * reachOf(club, lie, world.ground)) / fullLength(club);

/** Does the long part of `strike` a little at a time, so that the stroke itself takes no time at all after it. */
export function* sizeUpStroke(world: HoleWorld, lie: SurfId, clubId: ClubId, power: number): Generator<void> {
  const club = clubById(clubId);
  if (!isPutter(club)) yield* seekSpeed(club, shareOf(world, lie, club, power), world.ground);
}

/** Ball flight, bounce and roll. Deterministic: randomness is added to the launch only. */
import { isPutter, type Club } from "./clubs.ts";
import { thrownOn, thrownUp, type Cushion } from "./cushions.ts";
import { clamp, hash2, long, type Vec2 } from "./geom.ts";
import { gapTo } from "./solids.ts";
import { Surf, SURFACES, type SurfId } from "./surface.ts";
import { CALM, windShare, windVector, type Grounds, type Wind } from "./weather.ts";
import type { Barrier, HoleWorld, Tree } from "./world.ts";

const G = 9.81;
const DRAG = 0.0046;
/** What the first bounce adds to the side, as a share of the speed the ball comes down with, for each unit of sidespin. */
const SIDE_KICK = 0.7;
/** Share of the sidespin that a bounce leaves. */
const SPIN_KEPT = 0.35;
export const STEP = 1 / 120;
/** Larger than the real 5.4 cm, so that putting on a phone stays fair. The ball grows by the same share. */
export const CUP_RADIUS = 0.13;
export const CUP_DEPTH = 0.3;
export const BALL_RADIUS = 0.05;
const POLE_RADIUS = 0.022;
/** The drawn pole is as tall as this, so a ball never seems to fly through it. */
export const POLE_HEIGHT = 4.3;
/** Middle of the ball never gets closer to the middle of the pole. */
const POLE_REACH = BALL_RADIUS + POLE_RADIUS;
/** A ball that is lower than this above the green meets the foot of the pole. */
const POLE_FOOT = 0.15;
/** Steps in the ground higher than this are the sides of bridges and jetties. No slope is as steep. */
const LEDGE = 0.25;
/** A ball that gets so much deeper below the ground in one step has flown into the side of an island in the air. */
const SIDE = 0.9;
/** Share of its speed that a ball keeps when a rock or a wall throws it back, and of that along the stone. */
const REBOUND = 0.52;
const SCRAPE = 0.8;
/** How far the face of a stone may look aside, in radians. No rock is as smooth as its outline. */
const ROUGHNESS = 0.3;
/** Soft touches of a stone at one place after which the ball leans against it and lies still. */
const LEANS = 6;
/** No ball stays on top of a rock, it hops on at least this fast until it falls off, in metres a second. */
const HOP = 2.4;
/**
 * What a puddle does: how much of a bounce and of the speed along the ground it swallows, and how it brakes a rolling
 * ball, in m/s² and for each m/s the ball is fast.
 */
const PUDDLE = { bounce: 0.7, grip: 0.35, drag: 4, wade: 1.2 } as const;
/** The ball is in a puddle from the first of these shares on and out of it again below the second. */
const [IN_PUDDLE, OUT_OF_PUDDLE] = [0.5, 0.2];
/** The ball is small next to one simulation step, so the cup is worked out in finer ones. */
const CUP_PARTS = 8;

export type Launch = {
  vx: number;
  vy: number;
  vz: number;
  /** Backspin, 0 to 1. */
  spin: number;
  /** Sidespin: how fast the flight turns to the left when it leaves the club, in radians a second. */
  curve: number;
  rolling: boolean;
};
export type BallEvent =
  | { type: "bounce"; surface: SurfId; speed: number; at: Vec2 }
  /** Came down in a puddle, right after its bounce, or has just rolled into one. */
  | { type: "puddle"; speed: number; at: Vec2 }
  /** Into the leaves of a tree, a hedge or a vine, or against a `trunk`. */
  | { type: "tree"; trunk: boolean; speed: number }
  /** Thrown up by a firm cloud, number `cloud` of the hole. It goes on flying, so it has not landed yet. */
  | { type: "spring"; speed: number; cloud: number; at: Vec2 }
  /** Thrown back by a rock or a wall. */
  | { type: "rock"; speed: number }
  /** Bounced off the pole. `foot` is the end of it that stands in the cup. */
  | { type: "pole"; speed: number; foot: boolean }
  /** Touched the rim and stayed out, or is still running around it. */
  | { type: "lip"; speed: number }
  /** Fell below the rim, there is no way back out. */
  | { type: "drop" }
  /** Hit the wall or the bottom of the cup. */
  | { type: "rattle"; speed: number }
  | { type: "bottom"; speed: number }
  | { type: "splash"; entry: Vec2 }
  | { type: "holed" }
  | { type: "rest"; out: boolean };

/** Everything the ball asks the ground it flies over. A hole knows it all, a level stretch of grass is enough to measure a club. */
export type Field = Pick<HoleWorld, "ground" | "wind" | "height" | "topAt" | "slope" | "topSlope" | "surfaceAt" | "puddleAt" | "inside" | "isOut" | "treesNear" | "barrier" | "gust" | "lift" | "airy" | "beyond" | "cushions" | "cushionAt"> & { hole: { pin: Vec2 } };

/** Level ground in still air without trees and without a cup. Only what grows on it and how wet it is can differ. */
export const levelField = (ground: Grounds, surfaceAt: Field["surfaceAt"] = () => Surf.Fairway, inside: Field["inside"] = () => true): Field => ({
  ground, surfaceAt, inside, wind: CALM, hole: { pin: [Infinity, Infinity] },
  puddleAt: () => 0, height: () => 0, topAt: () => 0, slope: () => LEVEL, topSlope: () => LEVEL, isOut: () => false, treesNear: () => NONE, barrier: () => null, gust: () => 1, lift: () => 0,
  airy: false, beyond: () => false, cushions: NO_CLOUDS, cushionAt: () => -1,
});
const NO_CLOUDS: readonly Cushion[] = [];
const LEVEL: Vec2 = [0, 0];
const NONE: readonly never[] = [];
/** The same for each kind of ground, made once. */
const lawns = new WeakMap<Grounds, Field>();
function lawnOf(ground: Grounds): Field {
  let field = lawns.get(ground);
  if (!field) lawns.set(ground, (field = levelField(ground)));
  return field;
}

/** Metres from the ball to where it stops after a full shot from a good lie: through the air, the bounces and the roll on a level, dry fairway. */
export const fullLength = (club: Club): number => club.carry + club.run;

/** A struck ball. `share` is the part of the full length the stroke is meant for: a soft swing hardly spins the ball. */
export function struck(club: Club, yaw: number, speed: number, share: number, curve = 0): Launch {
  const a = (club.loft * Math.PI) / 180;
  return {
    vx: Math.cos(yaw) * Math.cos(a) * speed,
    vy: Math.sin(yaw) * Math.cos(a) * speed,
    vz: Math.sin(a) * speed,
    spin: club.spin * (0.4 + 0.6 * Math.min(1, share)),
    curve,
    rolling: false,
  };
}

/** Way of such a ball on a level fairway until it stops, in metres. */
function rollOut(club: Club, speed: number, share: number, ground: Grounds): number {
  const sim = borrow(lawnOf(ground), LEVEL, struck(club, 0, speed, share));
  while (!sim.done) sim.step();
  return sim.x;
}

/** Speed of a full stroke, found once for each club and kind of ground. */
const fullSpeeds = new WeakMap<Grounds, Map<Club, number>>();
function fullSpeed(club: Club, ground: Grounds): number {
  let known = fullSpeeds.get(ground);
  if (!known) fullSpeeds.set(ground, (known = new Map()));
  let v = known.get(club);
  // Without any air the ball would need as much as the root says.
  if (v === undefined) known.set(club, (v = solveSpeed(club, fullLength(club), ground, Math.sqrt((fullLength(club) * G) / Math.sin((club.loft * Math.PI) / 90)))));
  return v;
}

/** Speed that brings the ball this many metres far on a level fairway, the run after the landing included. Good to a centimetre. Each step is one whole way of the ball. */
function* solve(club: Club, metres: number, ground: Grounds, guess = fullSpeed(club, ground) * (metres / fullLength(club)) ** 0.55): Generator<void, number> {
  const share = metres / fullLength(club);
  const miss = (v: number) => rollOut(club, v, share, ground) - metres;
  let lo = guess;
  let hi = guess;
  let low = miss(guess);
  let high = low;
  yield;
  while (high < 0) {
    lo = hi;
    low = high;
    high = miss((hi *= 1.03));
    yield;
  }
  while (low >= 0) {
    hi = lo;
    high = low;
    low = miss((lo *= 0.97));
    yield;
  }
  for (let i = 0; i < 40 && Math.min(-low, high) > 0.01; i++) {
    // Along the line between both ends, now and then in the middle: one more bounce makes the length jump.
    const mid = i % 3 === 2 ? (lo + hi) / 2 : hi - (high * (hi - lo)) / (high - low);
    const m = miss(mid);
    if (m < 0) {
      lo = mid;
      low = m;
    } else {
      hi = mid;
      high = m;
    }
    yield;
  }
  return -low < high ? lo : hi;
}
function solveSpeed(club: Club, metres: number, ground: Grounds, guess?: number): number {
  const way = solve(club, metres, ground, guess);
  for (;;) {
    const { done, value } = way.next();
    if (done) return value;
  }
}

/** The last answer. A player who turns a shot asks for the same one in every picture. */
const asked = { club: null as Club | null, metres: 0, ground: null as Grounds | null, speed: 0 };
const isKnown = (club: Club, metres: number, ground: Grounds) => asked.club === club && asked.metres === metres && asked.ground === ground;
export function speedFor(club: Club, metres: number, ground: Grounds): number {
  if (!isKnown(club, metres, ground)) Object.assign(asked, { club, metres, ground, speed: solveSpeed(club, metres, ground) });
  return asked.speed;
}
/** Looks for the speed of a stroke a little at a time. Once it is through, `launch` has nothing left to look for. */
export function* seekSpeed(club: Club, reach: number, ground: Grounds): Generator<void> {
  const metres = metresOf(club, reach);
  if (!isKnown(club, metres, ground)) Object.assign(asked, { club, metres, ground, speed: yield* solve(club, metres, ground) });
}

/** What is left on a wet fairway of a stroke that makes `metres` on a dry one. */
export const lengthOn = (club: Club, metres: number, ground: Grounds): number =>
  rollOut(club, solveSpeed(club, metres, SURFACES), metres / fullLength(club), ground);

/** Metres on a level fairway for a share of the club's full length. */
const metresOf = (club: Club, reach: number) => Math.max(0.5, reach * fullLength(club));

/**
 * @param yaw    direction in radians, 0 is east, counter-clockwise
 * @param reach  share of the club's full length the ball covers on a level fairway until it stops, or metres on a dry green for the putter
 * @param curve  sidespin, see Launch
 * @param ground what the fairway is like in this weather
 */
export function launch(club: Club, yaw: number, reach: number, curve = 0, ground: Grounds = SURFACES): Launch {
  if (isPutter(club)) {
    const v = Math.sqrt(2 * SURFACES[Surf.Green].roll * Math.max(0.02, reach));
    return { vx: Math.cos(yaw) * v, vy: Math.sin(yaw) * v, vz: 0, spin: 0, curve: 0, rolling: true };
  }
  return struck(club, yaw, speedFor(club, metresOf(club, reach), ground), reach, curve);
}

const CROWN = [
  { low: 1.2, high: 10.5, r: 2.1 },
  { low: 2.4, high: 8.2, r: 2.7 },
  { low: 2.8, high: 9.4, r: 1.8 },
  { low: 0, high: 1.7, r: 1.2 },
] as const;

export class BallSim {
  x: number;
  y: number;
  z: number;
  vx = 0;
  vy = 0;
  vz = 0;
  rolling = false;
  done = false;
  time = 0;
  /** Place where the ball first came down, null while it is still in the air. */
  landed: Vec2 | null = null;
  /** Below the rim of the cup. */
  captured = false;
  /** Sidespin that is left, see Launch. */
  curve = 0;
  readonly events: BallEvent[] = [];

  private spin = 0;
  /** Speed over the ground the ball left the club with. */
  private struck = 0;
  private readonly wind: Vec2 = [0, 0];
  /** The ground as the weather has left it. */
  private ground: Grounds;
  private bounces = 0;
  private slow = 0;
  /** Where the ball leans against a stone, and how many times it has touched it there. */
  private readonly lean: Vec2 = [Infinity, Infinity];
  private leans = 0;
  /** Whether it is in a puddle right now. */
  private wading = false;
  private readonly dry: Vec2 = [0, 0];
  /** Trees and vines that have had their share of the ball. */
  private readonly hit = new Set<object>();
  /** Seconds since the ball fell in. */
  private inCup = 0;
  private lipAt = -1;
  private knockAt = -1;
  /** Speed the ball rolled with when it fell in. */
  private readonly turn: Vec2 = [0, 0];
  // Written over in every step, so that a ball leaves nothing behind that somebody would have to clean up while it is in the air.
  private readonly tilt: Vec2 = [0, 0];
  private readonly on: Vec2 = [0, 0];
  private readonly beside: Vec2 = [0, 0];
  private readonly near: Tree[] = [];

  private world: Field;
  private obstacles = true;
  private follows = false;

  /** `obstacles` are the trees, the pole and on some courses rocks, walls and vines. */
  constructor(world: Field, start: Vec2, l: Launch, { obstacles = true, wind = world.wind } = {}) {
    this.world = world;
    this.ground = world.ground;
    this.x = this.y = this.z = 0;
    this.begin(world, start, l, obstacles, wind, true);
  }

  /**
   * Strikes the ball anew. Whoever follows many balls one after the other needs only one.
   * @param follows whether anybody wants to know where the ball crosses a bank on its way through the air, see `splash`
   */
  begin(world: Field, start: Readonly<Vec2>, l: Launch, obstacles: boolean, wind: Wind, follows: boolean): void {
    this.world = world;
    this.obstacles = obstacles;
    this.follows = follows;
    windVector(wind, this.wind);
    this.ground = world.ground;
    this.x = this.dry[0] = start[0];
    this.y = this.dry[1] = start[1];
    this.z = world.topAt(start[0], start[1]);
    this.done = this.captured = this.wading = false;
    this.landed = null;
    this.time = this.bounces = this.slow = this.inCup = this.leans = 0;
    this.lipAt = this.knockAt = -1;
    this.turn[0] = this.turn[1] = 0;
    this.events.length = 0;
    this.hit.clear();
    this.vx = l.vx;
    this.vy = l.vy;
    this.vz = l.vz;
    this.spin = l.spin;
    this.curve = l.curve;
    this.rolling = l.rolling;
    this.struck = long(l.vx, l.vy);
  }

  get speed(): number {
    return long(long(this.vx, this.vy), this.vz);
  }

  step(): void {
    if (this.done) return;
    this.time += STEP;
    if (this.rolling) {
      if (this.captured || this.nearCup()) this.cup();
      else this.roll();
    } else this.fly();
    if (this.time > 60 && !this.done) this.rest();
  }

  private fly(): void {
    const w = this.world;
    const px = this.x;
    const py = this.y;
    const pz = this.z;
    // The air holds the ball back and takes it along where it moves itself.
    const share = this.wind[0] || this.wind[1] ? windShare(pz - w.height(px, py)) * w.gust(pz) : 0;
    const ax = this.vx - this.wind[0] * share;
    const ay = this.vy - this.wind[1] * share;
    const k = DRAG * long(long(ax, ay), this.vz);
    // Magnus force: sidespin pushes the ball across its way through the air for as long as it flies. The spin outlasts the
    // speed, so the slower the ball gets, the more it turns, most of all on its way down.
    const turn = this.curve ? (this.curve * this.struck) / Math.max(1, long(ax, ay)) : 0;
    this.vx -= (ax * k + ay * turn) * STEP;
    this.vy -= (ay * k - ax * turn) * STEP;
    this.vz -= (G + this.vz * k - w.lift(px, py, pz)) * STEP;
    this.x += this.vx * STEP;
    this.y += this.vy * STEP;
    this.z += this.vz * STEP;

    if (this.obstacles) {
      this.collide(px, py, pz);
      this.barriers(px, py, pz);
    }
    const ground = w.topAt(this.x, this.y);
    if (w.airy && this.amongClouds(px, py, pz, ground)) return;
    if (this.z > ground && !this.follows) return;
    const surface = w.surfaceAt(this.x, this.y);
    if (surface !== Surf.Water) {
      this.dry[0] = this.x;
      this.dry[1] = this.y;
    }
    if (this.z > ground) return;

    this.landed ??= [this.x, this.y];
    if (this.dunk(px, py, pz, ground)) return;
    this.z = ground;
    if (surface === Surf.Water) return this.splash();
    if (!w.inside(this.x, this.y)) return this.rest();

    // Bounce off the slope: split the speed into a part along the ground and one away from it.
    const tilt = w.topSlope(this.x, this.y, this.tilt);
    const sx = tilt[0];
    const sy = tilt[1];
    const n = 1 / long(long(sx, sy), 1);
    const nx = -sx * n;
    const ny = -sy * n;
    const nz = n;
    const into = this.vx * nx + this.vy * ny + this.vz * nz;
    const p = this.ground[surface];
    this.events.push({ type: "bounce", surface, speed: -into, at: [this.x, this.y] });
    const pool = this.puddle();
    this.wading = pool > IN_PUDDLE;
    if (this.wading) this.events.push({ type: "puddle", speed: -into, at: [this.x, this.y] });
    const grip = p.grip * (1 - PUDDLE.grip * pool) * (this.bounces === 0 ? 1 - 0.75 * this.spin : 1 - 0.3 * this.spin);
    const up = Math.max(0, -into) * p.bounce * (1 - PUDDLE.bounce * pool);
    this.vx = (this.vx - into * nx) * grip + nx * up;
    this.vy = (this.vy - into * ny) * grip + ny * up;
    this.vz = (this.vz - into * nz) * grip + nz * up;
    this.bite(surface);
    if (this.curve) {
      // What is left of the sidespin throws the ball on to the side it has been turning to.
      const v = long(ax, ay) || 1;
      const kick = this.curve * SIDE_KICK * Math.min(-into, 14) * p.grip;
      this.vx -= (ay / v) * kick;
      this.vy += (ax / v) * kick;
      this.curve *= SPIN_KEPT;
    }
    if (surface === Surf.Path) {
      // Gravel and roots throw the ball anywhere. The place decides, so the same shot always ends the same way.
      const i = Math.round(this.x * 40);
      const j = Math.round(this.y * 40);
      const a = (hash2(i, j, 71) - 0.5) * 1.5;
      const vx = this.vx;
      const vy = this.vy;
      this.vx = vx * Math.cos(a) - vy * Math.sin(a);
      this.vy = vx * Math.sin(a) + vy * Math.cos(a);
      this.vz *= 0.7 + 0.9 * hash2(i, j, 72);
    }
    this.bounces++;
    if (up < 0.9 || this.bounces > 8) this.rolling = true;
  }

  /** What there is only between islands in the air: clouds that throw the ball up, and the sides of the islands. Whether nothing else can happen to it in this step. */
  private amongClouds(px: number, py: number, pz: number, ground: number): boolean {
    const w = this.world;
    const cloud = this.vz < 0 ? w.cushionAt(this.x, this.y, this.z) : -1;
    if (cloud >= 0) {
      const { on } = this;
      this.events.push({ type: "spring", speed: this.speed, cloud, at: [this.x, this.y] });
      on[0] = this.vx;
      on[1] = this.vy;
      thrownOn(w.cushions[cloud], this.x, this.y, on);
      this.vx = on[0];
      this.vy = on[1];
      this.vz = thrownUp(-this.vz);
      this.curve = 0;
      return true;
    }
    if (ground - this.z < SIDE) return false;
    // Below a bridge there is room all the way down to the clouds, below the edge of an island there is rock.
    const low = w.height(this.x, this.y);
    if (this.z > low) return true;
    if (w.beyond(this.x, this.y)) {
      this.splash();
      return true;
    }
    if (low - this.z < SIDE) return true;
    const speed = long(this.vx, this.vy);
    if (speed > 1) this.events.push({ type: "rock", speed });
    this.x = px;
    this.y = py;
    this.z = pz;
    this.vx *= -REBOUND * 0.6;
    this.vy *= -REBOUND * 0.6;
    this.curve = 0;
    return true;
  }

  /** Backspin: the ball grabs soft grass and is pulled back, a wedge on a green can even roll towards the player. */
  private bite(surface: SurfId): void {
    const grab = surface === Surf.Green || surface === Surf.Fringe ? 1 : surface === Surf.Fairway || surface === Surf.Tee ? 0.45 : 0;
    const v = long(this.vx, this.vy);
    if (!grab || v < 1e-3 || this.bounces > 2) return;
    const pull = (Math.max(0, this.spin - 0.5) * 4.6 * grab) / (1 + this.bounces);
    const keep = Math.max(v - pull, -1.3) / v;
    this.vx *= keep;
    this.vy *= keep;
  }

  /** A ball that comes down over the hole falls straight in. The cup takes over with the speed it came with. */
  private dunk(px: number, py: number, pz: number, ground: number): boolean {
    const w = this.world;
    const hx = w.hole.pin[0];
    const hy = w.hole.pin[1];
    if (Math.abs(this.x - hx) > 1 || Math.abs(this.y - hy) > 1) return false;
    const before = Math.max(0, pz - w.height(px, py));
    const t = before / (before + ground - this.z || 1);
    const x = px + (this.x - px) * t;
    const y = py + (this.y - py) * t;
    if (long(x - hx, y - hy) >= CUP_RADIUS) return false;
    this.x = x;
    this.y = y;
    this.z = w.height(x, y);
    this.rolling = true;
    return true;
  }

  private roll(): void {
    const w = this.world;
    const surface = w.surfaceAt(this.x, this.y);
    if (surface === Surf.Water) return this.splash();
    this.dry[0] = this.x;
    this.dry[1] = this.y;
    const tilt = w.topSlope(this.x, this.y, this.tilt);
    const sx = tilt[0];
    const sy = tilt[1];
    const v = long(this.vx, this.vy);
    const p = this.ground[surface];
    // 5/7 is the share of gravity that speeds up a rolling ball.
    const ax = (-G * sx * 5) / 7;
    const ay = (-G * sy * 5) / 7;
    const pull = long(ax, ay);
    const pool = this.puddle();
    if (pool > IN_PUDDLE && !this.wading) this.events.push({ type: "puddle", speed: v, at: [this.x, this.y] });
    this.wading = pool > (this.wading ? OUT_OF_PUDDLE : IN_PUDDLE);
    const drag = p.roll + (PUDDLE.drag + PUDDLE.wade * v) * pool;
    const brake = Math.min(drag * STEP, v);
    if (v > 0) {
      this.vx -= (this.vx / v) * brake;
      this.vy -= (this.vy / v) * brake;
    }
    if (v > 0.05 || pull > drag) {
      this.vx += ax * STEP;
      this.vy += ay * STEP;
    }
    const px = this.x;
    const py = this.y;
    this.x += this.vx * STEP;
    this.y += this.vy * STEP;
    const ground = w.topAt(this.x, this.y);
    if (ground - this.z > LEDGE) {
      // The side of a deck is as good as a wall.
      this.x = px;
      this.y = py;
      this.vx *= -0.3;
      this.vy *= -0.3;
      return;
    }
    if (this.z - ground > LEDGE) {
      // Over the edge of a deck it goes down.
      this.rolling = false;
      this.vz = 0;
      return;
    }
    // A fast ball leaves the ground over a crest.
    const climb = (ground - this.z) / STEP;
    this.z = ground;
    if (this.obstacles) {
      this.trees();
      this.barriers(px, py, this.z);
    }
    if (v > 9 && climb < -2.5) {
      this.rolling = false;
      this.vz = climb * 0.3;
      this.z += 0.02;
      return;
    }
    this.vz = 0;
    if (!w.inside(this.x, this.y)) return this.rest();
    // Grass so thick that it stops the ball on a steep bank stops it at every step, and the slope gives it only the speed of that one step.
    this.slow = long(this.vx, this.vy) < Math.max(0.06, pull * STEP * 1.01) && pull <= drag ? this.slow + 1 : 0;
    if (this.slow > 4 || this.leans > LEANS) this.rest();
  }

  /** Share of a puddle under the ball. There are none without rain. */
  private puddle(): number {
    return this.ground.puddles ? this.world.puddleAt(this.x, this.y) : 0;
  }

  private nearCup(): boolean {
    const hx = this.world.hole.pin[0];
    const hy = this.world.hole.pin[1];
    const reach = CUP_RADIUS + BALL_RADIUS + long(this.vx, this.vy) * STEP;
    return Math.abs(this.x - hx) < reach && Math.abs(this.y - hy) < reach && long(this.x - hx, this.y - hy) < reach;
  }

  /**
   * The hole as it really is: a rim the ball can balance on, a wall, a bottom and the pole in the middle.
   * Whether the ball drops, runs around the edge or jumps over follows from its speed and line alone.
   */
  private cup(): void {
    const w = this.world;
    const hx = w.hole.pin[0];
    const hy = w.hole.pin[1];
    const dt = STEP / CUP_PARTS;
    const tilt = w.slope(this.x, this.y, this.tilt);
    const sx = tilt[0];
    const sy = tilt[1];
    const { roll } = this.ground[w.surfaceAt(this.x, this.y)];
    const ax = (-G * sx * 5) / 7;
    const ay = (-G * sy * 5) / 7;
    let x = this.x - hx;
    let y = this.y - hy;
    /** Middle of the ball above the green. */
    let c = this.z - w.height(this.x, this.y) + BALL_RADIUS;

    for (let i = 0; i < CUP_PARTS; i++) {
      const v = long(this.vx, this.vy);
      this.vz -= G * dt;
      let d = long(x, y);
      if (d >= CUP_RADIUS && c <= BALL_RADIUS + 1e-4) {
        // Still on the green.
        const brake = v > 0 ? Math.min(roll * dt, v) / v : 0;
        this.vx -= this.vx * brake;
        this.vy -= this.vy * brake;
        if (v > 0.05 || long(ax, ay) > roll) {
          this.vx += ax * dt;
          this.vy += ay * dt;
        }
      }
      x += this.vx * dt;
      y += this.vy * dt;
      c += this.vz * dt;
      d = long(x, y);
      // Outward direction; a ball exactly in the middle is pushed back where it came from.
      const ux = d > 1e-6 ? x / d : -this.vx / (v || 1);
      const uy = d > 1e-6 ? y / d : -this.vy / (v || 1);

      if (d >= CUP_RADIUS && !this.captured) {
        if (c < BALL_RADIUS) {
          c = BALL_RADIUS;
          this.vz = this.vz < -0.6 ? this.vz * -0.24 : 0;
        }
        continue;
      }
      if (!this.captured && c < 0) {
        this.captured = true;
        // The ball keeps turning while it falls.
        this.turn[0] = this.vx;
        this.turn[1] = this.vy;
        this.events.push({ type: "drop" });
      }

      if (c > 0) {
        // Resting on the rim: the edge pushes the ball up and towards the middle.
        const gap = long(CUP_RADIUS - d, c);
        if (gap < BALL_RADIUS && gap > 0) {
          const nr = (d - CUP_RADIUS) / gap;
          const nz = c / gap;
          const into = (this.vx * ux + this.vy * uy) * nr + this.vz * nz;
          if (into < 0) {
            const outward = this.vx * ux + this.vy * uy > 0.15;
            const push = -into * 1.22;
            this.vx += ux * nr * push;
            this.vy += uy * nr * push;
            this.vz += nz * push;
            if (outward && this.time - this.lipAt > 0.12) {
              this.lipAt = this.time;
              this.events.push({ type: "lip", speed: Math.max(-into, v * 0.4) });
            }
          }
          x += ux * nr * (BALL_RADIUS - gap);
          y += uy * nr * (BALL_RADIUS - gap);
          c += nz * (BALL_RADIUS - gap);
        }
      } else if (d > CUP_RADIUS - BALL_RADIUS) {
        const out = this.vx * ux + this.vy * uy;
        if (out > 0) {
          this.vx -= ux * out * 1.62;
          this.vy -= uy * out * 1.62;
          if (out > 0.12) this.knock({ type: "rattle", speed: out });
        }
        x = ux * (CUP_RADIUS - BALL_RADIUS);
        y = uy * (CUP_RADIUS - BALL_RADIUS);
      }

      if (this.obstacles) {
        const { beside } = this;
        this.pole(x, y, c - BALL_RADIUS);
        x = beside[0];
        y = beside[1];
      }

      if (this.captured) {
        // Once below the rim the ball only settles.
        if (c > -BALL_RADIUS * 0.4 && this.vz > 0) this.vz = 0;
        if (c < BALL_RADIUS - CUP_DEPTH) {
          c = BALL_RADIUS - CUP_DEPTH;
          if (this.vz < -0.25) this.events.push({ type: "bottom", speed: -this.vz });
          if (this.vz < -0.4) {
            this.vz *= -0.46;
            // What is left of the turning drives the ball against the wall: that is the rattle.
            const { turn } = this;
            this.vx = this.vx * 0.9 + turn[0] * 0.34;
            this.vy = this.vy * 0.9 + turn[1] * 0.34;
            turn[0] *= 0.4;
            turn[1] *= 0.4;
          } else {
            this.vz = 0;
            this.vx *= 0.985;
            this.vy *= 0.985;
          }
        }
      }
    }

    this.x = hx + x;
    this.y = hy + y;
    this.dry[0] = this.x;
    this.dry[1] = this.y;
    const ground = w.height(this.x, this.y);
    this.z = ground + c - BALL_RADIUS;
    if (this.captured) {
      this.inCup += STEP;
      if (this.inCup > 1.1 || (this.inCup > 0.45 && this.speed < 0.12)) {
        this.vx = this.vy = this.vz = 0;
        this.events.push({ type: "holed" });
        this.done = true;
      }
      return;
    }
    const over = long(x, y) < CUP_RADIUS;
    if (!over && (c > BALL_RADIUS + 0.02 || this.vz > 0.5)) {
      this.rolling = false;
      this.bounces = Math.max(this.bounces, 1);
      return;
    }
    this.slow = !over && long(this.vx, this.vy) < 0.06 && long(ax, ay) <= roll ? this.slow + 1 : 0;
    if (this.slow > 4) this.rest();
  }

  /** Between the wall and the pole there is hardly any room, only knocks that an ear can tell apart are reported. */
  private knock(e: BallEvent): void {
    if (this.time - this.knockAt < 0.045) return;
    this.knockAt = this.time;
    this.events.push(e);
  }

  /**
   * The pole is solid. Whatever touches it, given relative to the hole, stays outside and bounces off, a slow ball so
   * softly that it drops into the hole, a fast one well away from it. `up` is the height of the ball above the green.
   * Where the ball is then can be found in `beside`.
   */
  private pole(x: number, y: number, up: number): void {
    const { beside } = this;
    beside[0] = x;
    beside[1] = y;
    const d = long(x, y);
    if (d >= POLE_REACH) return;
    const v = long(this.vx, this.vy) || 1;
    const ux = d > 1e-6 ? x / d : -this.vx / v;
    const uy = d > 1e-6 ? y / d : -this.vy / v;
    const into = -(this.vx * ux + this.vy * uy);
    if (into > 0) {
      // Fibreglass gives way: the harder the hit, the more of it the pole swallows.
      const back = Math.min(into * (0.2 + 0.018 * Math.min(into, 8)), 3 + into * 0.07);
      this.vx = (this.vx + ux * into) * 0.8 + ux * back;
      this.vy = (this.vy + uy * into) * 0.8 + uy * back;
      if (into > 0.2) this.knock({ type: "pole", speed: into, foot: up < POLE_FOOT });
    }
    beside[0] = ux * POLE_REACH;
    beside[1] = uy * POLE_REACH;
  }

  private collide(px: number, py: number, pz: number): void {
    const hx = this.world.hole.pin[0];
    const hy = this.world.hole.pin[1];
    if (Math.abs(this.x - hx) < 1.5 && Math.abs(this.y - hy) < 1.5) {
      // One step is longer than the pole is thick, so the whole way of the step counts.
      const fx = px - hx;
      const fy = py - hy;
      const dx = this.x - px;
      const dy = this.y - py;
      const a = dx * dx + dy * dy;
      const b = fx * dx + fy * dy;
      const c = fx * fx + fy * fy - POLE_REACH * POLE_REACH;
      const root = b * b - a * c;
      // Only a ball on its way towards the pole can hit it, one that has just bounced off is let go.
      const t = b >= 0 ? -1 : c <= 0 ? 0 : root >= 0 ? (-b - Math.sqrt(root)) / a : -1;
      const z = pz + (this.z - pz) * t;
      const up = z - this.world.height(hx, hy);
      if (t >= 0 && t <= 1 && up < POLE_HEIGHT) {
        // A hair inside, so that the contact is certain.
        this.pole((fx + dx * t) * 0.999, (fy + dy * t) * 0.999, up);
        this.x = hx + this.beside[0];
        this.y = hy + this.beside[1];
        this.z = z;
        this.vz *= 0.6;
        this.curve = 0;
        return;
      }
    }
    this.trees();
  }

  private trees(): void {
    if (this.z - this.world.height(this.x, this.y) > 14) return;
    const near = this.world.treesNear(this.x, this.y, this.near);
    for (let i = 0; i < near.length; i++) {
      const t = near[i];
      if (this.hit.has(t)) continue;
      const c = CROWN[t.kind];
      const h = this.z - t.z;
      const d = long(this.x - t.x, this.y - t.y);
      const inCrown = h > c.low * t.s && h < c.high * t.s && d < c.r * t.s * (t.kind === 0 ? 1.15 - h / (c.high * t.s) : 1);
      const inTrunk = t.kind !== 3 && h < c.low * t.s + 0.1 && d < 0.32 * t.s;
      if (!inCrown && !inTrunk) continue;
      this.hit.add(t);
      this.events.push({ type: "tree", trunk: inTrunk, speed: this.speed });
      // Leaves swallow most of the speed and push the ball away from the trunk.
      const away = Math.atan2(this.y - t.y, this.x - t.x);
      const v = long(this.vx, this.vy) * (inTrunk ? 0.35 : 0.22);
      const keep = inTrunk ? 0 : 0.18;
      this.vx = this.vx * keep + Math.cos(away) * v * 0.7;
      this.vy = this.vy * keep + Math.sin(away) * v * 0.7;
      this.vz *= 0.25;
      return;
    }
  }

  /** Stone throws the ball back, vines let it through with what is left of its speed. */
  private barriers(px: number, py: number, pz: number): void {
    const b = this.world.barrier(this.x, this.y, this.z + BALL_RADIUS, BALL_RADIUS);
    if (!b) return;
    if (b.stuff === "leaves") return this.brush(b);
    const { solid: s } = b;
    const [top, below] = [b.z + s.to, b.z + s.from];
    const dice = (seed: number) => hash2(Math.round(this.x * 40), Math.round(this.y * 40), seed) - 0.5;
    if (pz + BALL_RADIUS >= top) {
      // From above. The ball hops down on the side it has come down on.
      const away = Math.atan2(this.y - s.y, this.x - s.x) + dice(73) * 1.4;
      this.events.push({ type: "rock", speed: long(long(this.vx, this.vy) * 0.3, this.vz) });
      this.z = top;
      this.vx = this.vx * 0.6 + Math.cos(away) * HOP;
      this.vy = this.vy * 0.6 + Math.sin(away) * HOP;
      this.vz = Math.max(HOP, -this.vz * REBOUND * 0.8);
      this.curve = 0;
      return;
    }
    if (pz + BALL_RADIUS <= below) {
      this.z = pz;
      this.vz = -Math.abs(this.vz) * 0.4;
      return;
    }
    // Which way the stone looks where the ball has met it, told from the last place outside.
    const e = 0.03;
    let nx = gapTo(s, px + e, py) - gapTo(s, px - e, py);
    let ny = gapTo(s, px, py + e) - gapTo(s, px, py - e);
    let l = long(nx, ny);
    if (l < 1e-6) [nx, ny, l] = [px - s.x, py - s.y, long(px - s.x, py - s.y) || 1];
    const face = Math.atan2(ny, nx);
    const into = -(this.vx * Math.cos(face) + this.vy * Math.sin(face));
    if (into > 0) {
      const a = face + dice(74) * ROUGHNESS * 2;
      const [ux, uy] = [Math.cos(a), Math.sin(a)];
      const along = this.vx * -uy + this.vy * ux;
      this.vx = (ux * into * REBOUND - uy * along) * SCRAPE;
      this.vy = (uy * into * REBOUND + ux * along) * SCRAPE;
      // Not back into the stone, however crooked it is.
      const out = this.vx * Math.cos(face) + this.vy * Math.sin(face);
      if (out < 0.3) {
        this.vx += Math.cos(face) * (0.3 - out);
        this.vy += Math.sin(face) * (0.3 - out);
      }
      this.vz *= 0.85;
      this.curve = 0;
      if (into > 0.4) this.events.push({ type: "rock", speed: into });
      else if (this.rolling) this.settleAgainst();
    }
    const inside = Math.max(0, BALL_RADIUS + 0.01 - gapTo(s, px, py));
    this.x = px + Math.cos(face) * inside;
    this.y = py + Math.sin(face) * inside;
  }

  /** On a slope too steep for the grass to hold it, a ball would tap against the stone below it for ever. After a few times at the same place it lies there. */
  private settleAgainst(): void {
    const { lean } = this;
    if (long(this.x - lean[0], this.y - lean[1]) < 0.15) this.leans++;
    else {
      lean[0] = this.x;
      lean[1] = this.y;
      this.leans = 0;
    }
  }

  private brush(b: Barrier): void {
    if (this.hit.has(b)) return;
    this.hit.add(b);
    this.events.push({ type: "tree", trunk: false, speed: this.speed });
    this.vx *= 0.34;
    this.vy *= 0.34;
    this.vz *= 0.3;
    this.curve = 0;
  }

  private splash(): void {
    this.events.push({ type: "splash", entry: [this.dry[0], this.dry[1]] });
    this.done = true;
  }

  private rest(): void {
    this.vx = this.vy = this.vz = 0;
    this.events.push({ type: "rest", out: this.world.isOut(this.x, this.y) });
    this.done = true;
  }
}

/** The ball of whoever only wants to know where it goes, and is done with it before anybody else asks. */
let lent: BallSim | null = null;
function borrow(world: Field, from: Readonly<Vec2>, l: Launch): BallSim {
  lent ??= new BallSim(world, [from[0], from[1]], l);
  lent.begin(world, from, l, false, CALM, false);
  return lent;
}

type Point = [number, number, number];
export type Preview = { path: Point[]; land: Vec2; end: Vec2; carry: number };
/** Points that the last way had more than this one. The next longer one takes them again. */
const spare: Point[] = [];
/** Writes down where the ball is. */
function mark(path: Point[], n: number, sim: BallSim): void {
  const p = path[n] ?? (path[n] = spare.pop() ?? [0, 0, 0]);
  p[0] = sim.x;
  p[1] = sim.y;
  p[2] = sim.z;
}

/** Path of a shot as planned: without trees, wind and luck. Putts are followed to the end. `out` is an older answer that may be written over. */
export function preview(world: HoleWorld, from: Vec2, l: Launch, out: Preview = { path: [], land: [0, 0], end: [0, 0], carry: 0 }): Preview {
  const sim = borrow(world, from, l);
  const { path, land, end } = out;
  let n = 0;
  mark(path, n++, sim);
  const every = l.rolling ? 6 : 5;
  for (let i = 1; !sim.done && i < 3000; i++) {
    sim.step();
    if ((sim.landed && !l.rolling) || sim.captured) break;
    if (i % every === 0) mark(path, n++, sim);
  }
  mark(path, n++, sim);
  while (path.length > n) spare.push(path.pop()!);
  land[0] = sim.landed ? sim.landed[0] : sim.x;
  land[1] = sim.landed ? sim.landed[1] : sim.y;
  end[0] = sim.captured ? world.hole.pin[0] : sim.x;
  end[1] = sim.captured ? world.hole.pin[1] : sim.y;
  out.carry = long(land[0] - from[0], land[1] - from[1]);
  return out;
}

/** What is going to happen to a shot, known the moment it is struck. The camera and the golfer use it. */
export type Fate = {
  holed: boolean;
  /** Simulation time when the ball first gets next to the cup, null when it never does. */
  cupAt: number | null;
  /** Speed at that moment, horizontal. */
  cupSpeed: number;
  end: number;
};

/** The whole flight ahead of the real one. It takes a while to work out, so it can be done a little at a time. */
export class Foresight {
  private readonly sim: BallSim;
  private readonly world: HoleWorld;
  private readonly fate: Fate = { holed: false, cupAt: null, cupSpeed: 0, end: 0 };

  constructor(world: HoleWorld, from: Vec2, l: Launch) {
    this.world = world;
    this.sim = new BallSim(world, from, l);
  }

  /** Follows the ball for so many more steps of the simulation. The answer is there once it lies still. */
  look(steps = Infinity): Fate | null {
    const { sim, fate, world } = this;
    const hx = world.hole.pin[0];
    const hy = world.hole.pin[1];
    for (let n = 0; n < steps && !sim.done; n++) {
      sim.step();
      if (fate.cupAt === null && Math.abs(sim.x - hx) < 0.34 && long(sim.x - hx, sim.y - hy) < 0.34 && sim.z - world.height(sim.x, sim.y) < 0.3) {
        fate.cupAt = sim.time;
        fate.cupSpeed = long(sim.vx, sim.vy);
      }
    }
    if (!sim.done) return null;
    fate.holed = sim.captured;
    fate.end = sim.time;
    return fate;
  }
}

export const foresee = (world: HoleWorld, from: Vec2, l: Launch): Fate => new Foresight(world, from, l).look()!;

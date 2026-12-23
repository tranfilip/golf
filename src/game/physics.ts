/** Ball flight, bounce and roll. Deterministic: randomness is added to the launch only. */
import { CLUBS, isPutter, type Club } from "./clubs.ts";
import { type Vec2 } from "./geom.ts";
import { Surf, SURFACES, type SurfId } from "./surface.ts";
import type { HoleWorld, Tree } from "./world.ts";

const G = 9.81;
const DRAG = 0.0046;
export const STEP = 1 / 120;
/** Larger than the real 5.4 cm, so that putting on a phone stays fair. The ball grows by the same share. */
export const CUP_RADIUS = 0.15;
export const CUP_DEPTH = 0.3;
export const BALL_RADIUS = 0.06;
const POLE_RADIUS = 0.028;
const POLE_HEIGHT = 2.4;
/** A ball that meets the pole faster than this jumps on, a slower one drops next to it. */
const POLE_SPEED = 2;
/** The ball is small next to one simulation step, so the cup is worked out in finer ones. */
const CUP_PARTS = 8;

export type Launch = { vx: number; vy: number; vz: number; spin: number; rolling: boolean };
export type BallEvent =
  | { type: "bounce"; surface: SurfId; speed: number }
  | { type: "tree" }
  | { type: "pole"; speed: number }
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

/** Launch speed for a carry on flat ground, found numerically once per club. */
const fullSpeed = new Map<string, number>();
for (const c of CLUBS) if (!isPutter(c)) fullSpeed.set(c.id, solveSpeed(c));

function flatCarry(speed: number, loft: number): number {
  const a = (loft * Math.PI) / 180;
  let vx = speed * Math.cos(a);
  let vz = speed * Math.sin(a);
  let x = 0;
  let z = 0;
  do {
    const k = DRAG * Math.hypot(vx, vz);
    vx -= vx * k * STEP;
    vz -= (G + vz * k) * STEP;
    x += vx * STEP;
    z += vz * STEP;
  } while (z > 0);
  return x;
}

function solveSpeed(c: Club, carry = c.carry): number {
  let lo = 1;
  let hi = 140;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    if (flatCarry(mid, c.loft) < carry) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * @param yaw    direction in radians, 0 is east, counter-clockwise
 * @param reach  share of the club's full distance (power × lie), or metres for the putter
 */
export function launch(club: Club, yaw: number, reach: number): Launch {
  if (isPutter(club)) {
    const v = Math.sqrt(2 * SURFACES[Surf.Green].roll * Math.max(0.02, reach));
    return { vx: Math.cos(yaw) * v, vy: Math.sin(yaw) * v, vz: 0, spin: 0, rolling: true };
  }
  const v = reach >= 1 ? fullSpeed.get(club.id)! : solveSpeed(club, Math.max(1, club.carry * reach));
  const a = (club.loft * Math.PI) / 180;
  return {
    vx: Math.cos(yaw) * Math.cos(a) * v,
    vy: Math.sin(yaw) * Math.cos(a) * v,
    vz: Math.sin(a) * v,
    spin: club.spin,
    rolling: false,
  };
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
  readonly events: BallEvent[] = [];

  private spin = 0;
  private bounces = 0;
  private slow = 0;
  private dry: Vec2;
  private hit = new Set<Tree>();
  /** Seconds since the ball fell in. */
  private inCup = 0;
  private lipAt = -1;
  private clipped = false;
  /** Speed the ball rolled with when it fell in. */
  private turn: Vec2 = [0, 0];

  private readonly world: HoleWorld;
  private readonly obstacles: boolean;

  constructor(world: HoleWorld, start: Vec2, l: Launch, obstacles = true) {
    this.world = world;
    this.obstacles = obstacles;
    [this.x, this.y] = start;
    this.z = world.height(start[0], start[1]);
    this.dry = [start[0], start[1]];
    this.vx = l.vx;
    this.vy = l.vy;
    this.vz = l.vz;
    this.spin = l.spin;
    this.rolling = l.rolling;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vy, this.vz);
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
    const k = DRAG * this.speed;
    this.vx -= this.vx * k * STEP;
    this.vy -= this.vy * k * STEP;
    this.vz -= (G + this.vz * k) * STEP;
    const px = this.x;
    const py = this.y;
    this.x += this.vx * STEP;
    this.y += this.vy * STEP;
    this.z += this.vz * STEP;

    if (this.obstacles) this.collide(px, py);
    const ground = w.height(this.x, this.y);
    const surface = w.surfaceAt(this.x, this.y);
    if (surface !== Surf.Water) this.dry = [this.x, this.y];
    if (this.z > ground) return;

    this.landed ??= [this.x, this.y];
    const [hx, hy] = w.hole.pin;
    if (Math.hypot(this.x - hx, this.y - hy) < CUP_RADIUS) {
      // Straight into the hole. The cup takes over with the speed the ball came with.
      this.rolling = true;
      return;
    }
    this.z = ground;
    if (surface === Surf.Water) return this.splash();
    if (!w.inside(this.x, this.y)) return this.rest();

    // Bounce off the slope: split the speed into a part along the ground and one away from it.
    const [sx, sy] = w.slope(this.x, this.y);
    const n = 1 / Math.hypot(sx, sy, 1);
    const [nx, ny, nz] = [-sx * n, -sy * n, n];
    const into = this.vx * nx + this.vy * ny + this.vz * nz;
    const p = SURFACES[surface];
    this.events.push({ type: "bounce", surface, speed: -into });
    const grip = p.grip * (this.bounces === 0 ? 1 - 0.75 * this.spin : 1 - 0.3 * this.spin);
    const up = Math.max(0, -into) * p.bounce;
    this.vx = (this.vx - into * nx) * grip + nx * up;
    this.vy = (this.vy - into * ny) * grip + ny * up;
    this.vz = (this.vz - into * nz) * grip + nz * up;
    this.bounces++;
    if (up < 0.9 || this.bounces > 8) this.rolling = true;
  }

  private roll(): void {
    const w = this.world;
    const surface = w.surfaceAt(this.x, this.y);
    if (surface === Surf.Water) return this.splash();
    this.dry = [this.x, this.y];
    const [sx, sy] = w.slope(this.x, this.y);
    const v = Math.hypot(this.vx, this.vy);
    const p = SURFACES[surface];
    // 5/7 is the share of gravity that speeds up a rolling ball.
    const ax = (-G * sx * 5) / 7;
    const ay = (-G * sy * 5) / 7;
    const pull = Math.hypot(ax, ay);
    const brake = Math.min(p.roll * STEP, v);
    if (v > 0) {
      this.vx -= (this.vx / v) * brake;
      this.vy -= (this.vy / v) * brake;
    }
    if (v > 0.05 || pull > p.roll) {
      this.vx += ax * STEP;
      this.vy += ay * STEP;
    }
    const px = this.x;
    const py = this.y;
    this.x += this.vx * STEP;
    this.y += this.vy * STEP;
    const ground = w.height(this.x, this.y);
    // A fast ball leaves the ground over a crest.
    const climb = (ground - this.z) / STEP;
    this.z = ground;
    if (this.obstacles) this.collide(px, py);
    if (v > 9 && climb < -2.5) {
      this.rolling = false;
      this.vz = climb * 0.3;
      this.z += 0.02;
      return;
    }
    this.vz = 0;
    if (!w.inside(this.x, this.y)) return this.rest();
    this.slow = Math.hypot(this.vx, this.vy) < 0.06 && pull <= p.roll ? this.slow + 1 : 0;
    if (this.slow > 4) this.rest();
  }

  private nearCup(): boolean {
    const [hx, hy] = this.world.hole.pin;
    const reach = CUP_RADIUS + BALL_RADIUS + Math.hypot(this.vx, this.vy) * STEP;
    const near = Math.abs(this.x - hx) < reach && Math.abs(this.y - hy) < reach && Math.hypot(this.x - hx, this.y - hy) < reach;
    if (!near) this.clipped = false;
    return near;
  }

  /**
   * The hole as it really is: a rim the ball can balance on, a wall, a bottom and the pole in the middle.
   * Whether the ball drops, runs around the edge or jumps over follows from its speed and line alone.
   */
  private cup(): void {
    const w = this.world;
    const [hx, hy] = w.hole.pin;
    const dt = STEP / CUP_PARTS;
    const [sx, sy] = w.slope(this.x, this.y);
    const { roll } = SURFACES[w.surfaceAt(this.x, this.y)];
    const ax = (-G * sx * 5) / 7;
    const ay = (-G * sy * 5) / 7;
    let x = this.x - hx;
    let y = this.y - hy;
    /** Middle of the ball above the green. */
    let c = this.z - w.height(this.x, this.y) + BALL_RADIUS;

    for (let i = 0; i < CUP_PARTS; i++) {
      const v = Math.hypot(this.vx, this.vy);
      this.vz -= G * dt;
      let d = Math.hypot(x, y);
      if (d >= CUP_RADIUS && c <= BALL_RADIUS + 1e-4) {
        // Still on the green.
        const brake = v > 0 ? Math.min(roll * dt, v) / v : 0;
        this.vx -= this.vx * brake;
        this.vy -= this.vy * brake;
        if (v > 0.05 || Math.hypot(ax, ay) > roll) {
          this.vx += ax * dt;
          this.vy += ay * dt;
        }
      }
      x += this.vx * dt;
      y += this.vy * dt;
      c += this.vz * dt;
      d = Math.hypot(x, y);
      // Outward direction; a ball exactly in the middle is pushed back where it came from.
      const [ux, uy] = d > 1e-6 ? [x / d, y / d] : [-this.vx / (v || 1), -this.vy / (v || 1)];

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
        this.turn = [this.vx, this.vy];
        this.events.push({ type: "drop" });
      }

      if (c > 0) {
        // Resting on the rim: the edge pushes the ball up and towards the middle.
        const gap = Math.hypot(CUP_RADIUS - d, c);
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
          if (out > 0.12) this.events.push({ type: "rattle", speed: out });
        }
        x = ux * (CUP_RADIUS - BALL_RADIUS);
        y = uy * (CUP_RADIUS - BALL_RADIUS);
      }

      if (d < BALL_RADIUS + POLE_RADIUS && this.obstacles) {
        const inward = -(this.vx * ux + this.vy * uy);
        if (c > 0 && v > POLE_SPEED) {
          // Too fast: clips the pole and hops on.
          if (!this.clipped) {
            this.clipped = true;
            this.vx *= 0.55;
            this.vy *= 0.55;
            this.vz = 0.9;
            this.events.push({ type: "pole", speed: v });
          }
        } else if (!this.clipped && inward > 0) {
          this.vx += ux * inward * 1.35;
          this.vy += uy * inward * 1.35;
          x = ux * (BALL_RADIUS + POLE_RADIUS);
          y = uy * (BALL_RADIUS + POLE_RADIUS);
          if (inward > 0.2) this.events.push({ type: "pole", speed: inward });
        }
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
            const [tx, ty] = this.turn;
            this.vx = this.vx * 0.9 + tx * 0.34;
            this.vy = this.vy * 0.9 + ty * 0.34;
            this.turn = [tx * 0.4, ty * 0.4];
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
    this.dry = [this.x, this.y];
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
    const over = Math.hypot(x, y) < CUP_RADIUS;
    if (!over && (c > BALL_RADIUS + 0.02 || this.vz > 0.5)) {
      this.rolling = false;
      this.bounces = Math.max(this.bounces, 1);
      return;
    }
    this.slow = !over && Math.hypot(this.vx, this.vy) < 0.06 && Math.hypot(ax, ay) <= roll ? this.slow + 1 : 0;
    if (this.slow > 4) this.rest();
  }

  private collide(px: number, py: number): void {
    const [hx, hy] = this.world.hole.pin;
    const above = this.z - this.world.height(this.x, this.y);
    if (!this.rolling && above < POLE_HEIGHT && Math.hypot(this.x - hx, this.y - hy) < 1.2) {
      const dx = this.x - px;
      const dy = this.y - py;
      const len2 = dx * dx + dy * dy || 1;
      const t = Math.min(1, Math.max(0, ((hx - px) * dx + (hy - py) * dy) / len2));
      if (Math.hypot(px + dx * t - hx, py + dy * t - hy) < 0.09) {
        this.vx *= -0.12;
        this.vy *= -0.12;
        this.vz *= 0.4;
        this.x = px;
        this.y = py;
        this.events.push({ type: "pole", speed: Math.hypot(dx, dy) / STEP });
        return;
      }
    }
    if (above > 14) return;
    for (const t of this.world.treesNear(this.x, this.y)) {
      if (this.hit.has(t)) continue;
      const c = CROWN[t.kind];
      const h = this.z - t.z;
      const d = Math.hypot(this.x - t.x, this.y - t.y);
      const inCrown = h > c.low * t.s && h < c.high * t.s && d < c.r * t.s * (t.kind === 0 ? 1.15 - h / (c.high * t.s) : 1);
      const inTrunk = t.kind !== 3 && h < c.low * t.s + 0.1 && d < 0.32 * t.s;
      if (!inCrown && !inTrunk) continue;
      this.hit.add(t);
      // Leaves swallow most of the speed and push the ball away from the trunk.
      const away = Math.atan2(this.y - t.y, this.x - t.x);
      const v = Math.hypot(this.vx, this.vy) * (inTrunk ? 0.35 : 0.22);
      const keep = inTrunk ? 0 : 0.18;
      this.vx = this.vx * keep + Math.cos(away) * v * 0.7;
      this.vy = this.vy * keep + Math.sin(away) * v * 0.7;
      this.vz *= 0.25;
      this.events.push({ type: "tree" });
      return;
    }
  }

  private splash(): void {
    this.events.push({ type: "splash", entry: this.dry });
    this.done = true;
  }

  private rest(): void {
    this.vx = this.vy = this.vz = 0;
    this.events.push({ type: "rest", out: this.world.isOut(this.x, this.y) });
    this.done = true;
  }
}

export type Preview = { path: [number, number, number][]; land: Vec2; end: Vec2; carry: number };

/** Ideal path of a shot, without trees and without luck. Putts are followed to the end. */
export function preview(world: HoleWorld, from: Vec2, l: Launch): Preview {
  const sim = new BallSim(world, from, l, false);
  const path: Preview["path"] = [[sim.x, sim.y, sim.z]];
  const every = l.rolling ? 6 : 5;
  for (let i = 1; !sim.done && i < 3000; i++) {
    sim.step();
    if ((sim.landed && !l.rolling) || sim.captured) break;
    if (i % every === 0) path.push([sim.x, sim.y, sim.z]);
  }
  path.push([sim.x, sim.y, sim.z]);
  const land = sim.landed ?? [sim.x, sim.y];
  return { path, land, end: sim.captured ? world.hole.pin : [sim.x, sim.y], carry: Math.hypot(land[0] - from[0], land[1] - from[1]) };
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

export function foresee(world: HoleWorld, from: Vec2, l: Launch): Fate {
  const sim = new BallSim(world, from, l);
  const [hx, hy] = world.hole.pin;
  let cupAt: number | null = null;
  let cupSpeed = 0;
  while (!sim.done) {
    sim.step();
    if (cupAt === null && Math.abs(sim.x - hx) < 0.34 && Math.hypot(sim.x - hx, sim.y - hy) < 0.34 && sim.z - world.height(sim.x, sim.y) < 0.3) {
      cupAt = sim.time;
      cupSpeed = Math.hypot(sim.vx, sim.vy);
    }
  }
  return { holed: sim.captured, cupAt, cupSpeed, end: sim.time };
}

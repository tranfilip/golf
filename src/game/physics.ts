/** Ball flight, bounce and roll. Deterministic: randomness is added to the launch only. */
import { CLUBS, isPutter, type Club } from "./clubs.ts";
import { type Vec2 } from "./geom.ts";
import { Surf, SURFACES, type SurfId } from "./surface.ts";
import type { HoleWorld, Tree } from "./world.ts";

const G = 9.81;
const DRAG = 0.0046;
export const STEP = 1 / 120;
/** Larger than the real 5.4 cm, so that putting on a phone stays fair. */
export const CUP_RADIUS = 0.15;
const CUP_SPEED = 2;
const POLE_HEIGHT = 2.4;

export type Launch = { vx: number; vy: number; vz: number; spin: number; rolling: boolean };
export type BallEvent =
  | { type: "bounce"; surface: SurfId; speed: number }
  | { type: "tree" }
  | { type: "pole" }
  | { type: "lip" }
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
  readonly events: BallEvent[] = [];

  private spin = 0;
  private bounces = 0;
  private slow = 0;
  private dry: Vec2;
  private hit = new Set<Tree>();
  private lipped = false;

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
    if (this.rolling) this.roll();
    else this.fly();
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

    this.z = ground;
    this.landed ??= [this.x, this.y];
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
    if (this.cup(px, py)) return;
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

  private cup(px: number, py: number): boolean {
    const [hx, hy] = this.world.hole.pin;
    const dx = this.x - px;
    const dy = this.y - py;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((hx - px) * dx + (hy - py) * dy) / len2)) : 0;
    const d = Math.hypot(px + dx * t - hx, py + dy * t - hy);
    if (d > CUP_RADIUS) {
      if (d > CUP_RADIUS * 2) this.lipped = false;
      return false;
    }
    const v = Math.hypot(this.vx, this.vy);
    // The further from the middle, the slower the ball has to be to drop.
    if (v < CUP_SPEED * (1 - 0.55 * (d / CUP_RADIUS) ** 2)) {
      this.x = hx;
      this.y = hy;
      this.events.push({ type: "holed" });
      this.done = true;
      return true;
    }
    if (!this.lipped) {
      this.lipped = true;
      const side = Math.sign((hx - px) * dy - (hy - py) * dx) || 1;
      const turn = 0.28 * side * (d / CUP_RADIUS);
      const [c, s] = [Math.cos(turn) * 0.8, Math.sin(turn) * 0.8];
      [this.vx, this.vy] = [this.vx * c - this.vy * s, this.vx * s + this.vy * c];
      this.events.push({ type: "lip" });
    }
    return false;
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
        this.events.push({ type: "pole" });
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
    if (sim.landed && !l.rolling) break;
    if (i % every === 0) path.push([sim.x, sim.y, sim.z]);
  }
  path.push([sim.x, sim.y, sim.z]);
  const land = sim.landed ?? [sim.x, sim.y];
  return { path, land, end: [sim.x, sim.y], carry: Math.hypot(land[0] - from[0], land[1] - from[1]) };
}

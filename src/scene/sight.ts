/** Keeps the camera out of everything that stands around. Trees do not count: those in the way turn to glass, see Trees.tsx. */
import { clamp, lerp, long, smoothstep } from "@/game/geom";
import { gapTo, type Solid } from "@/game/solids";
import type { HoleWorld } from "@/game/world";
import type { Pose } from "./pose";

type Spot = { x: number; y: number; z: number };
type Thing = { solid: Solid; /** Height of its lower and its upper end. */ low: number; high: number };

/** Metres to a wall: from `SOFT` on the camera begins to give way, `HARD` is as close as it gets. */
const SOFT = 1.5;
const HARD = 0.6;
/** It moves smoothly and may come late, but it never gets as close as this. */
const TOUCH = 0.35;
/** Things up to this height are looked over, only for higher ones the camera comes closer. */
const LOW = 3.2;
/** Metres above the ground and above the things below the camera. */
const ABOVE = 0.9;
const OVER = 0.6;
/** Metres up for each metre closer to a low thing. */
const SLOPE = 1.4;
/** The camera never comes closer than this to the place it looks at. */
const NEAREST = 2.4;
/** Metres up for each metre that the camera had to come closer, so that it looks down on the golfer and not past him. */
const RISE = 0.5;

/** Where the camera of a pose stands when nothing is in its way. */
export function eyeOf(out: Spot, p: Pose): Spot {
  const flat = Math.cos(p.pitch) * p.dist;
  out.x = p.x - Math.cos(p.yaw) * flat;
  out.y = p.y - Math.sin(p.yaw) * flat;
  out.z = p.z + Math.sin(p.pitch) * p.dist;
  return out;
}

export class Sight {
  private readonly small: readonly Thing[];
  private readonly tall: readonly Thing[];
  private readonly world: HoleWorld;
  /** Share of its distance that the camera keeps at the moment and how far it has been lifted. */
  private share = 1;
  private lift = 0;
  private readonly eye: Spot = { x: 0, y: 0, z: 0 };

  constructor(world: HoleWorld) {
    this.world = world;
    const things = world.things.map(({ solid, z }): Thing => ({ solid, low: z + solid.from, high: z + solid.to }));
    this.small = things.filter((t) => t.solid.to <= LOW && t.solid.from > -LOW);
    this.tall = things.filter((t) => !this.small.includes(t));
  }

  /** Where the camera stands for a pose: above the ground and not in anything. It gives way quickly and comes back slowly, `cut` puts it there at once. */
  stand(out: Spot, p: Pose, dt: number, cut: boolean): Spot {
    const { world } = this;
    const eye = eyeOf(this.eye, p);
    eye.z = Math.max(eye.z, world.height(eye.x, eye.y) + ABOVE);
    const free = this.free(p, eye);
    this.share = cut ? free : this.share + (free - this.share) * (1 - Math.exp((free < this.share ? -14 : -2.5) * dt));
    const flat = long(eye.x - p.x, eye.y - p.y);
    const step = 0.15 / Math.max(NEAREST, flat);
    // Between a house and somebody who passes close to it there is less room than usual, there it looks almost straight down.
    const least = (0.4 * NEAREST) / Math.max(NEAREST, long(flat, eye.z - p.z));
    let z = 0;
    for (let i = 0; i < 40; i++) {
      out.x = lerp(p.x, eye.x, this.share);
      out.y = lerp(p.y, eye.y, this.share);
      z = Math.max(eye.z + (1 - this.share) * flat * RISE, world.height(out.x, out.y) + ABOVE);
      if (this.share <= least || !this.touches(out.x, out.y, z)) break;
      this.share = Math.max(least, this.share - step);
    }
    const lift = this.over(out.x, out.y, z) - z;
    this.lift = cut || lift > this.lift ? lift : this.lift + (lift - this.lift) * (1 - Math.exp(-3 * dt));
    out.z = z + this.lift;
    return out;
  }

  /**
   * Where the camera stands on its quick way to the pose `end`, `k` goes from 0 to 1. `off` is how far from its pose it stood
   * when it set off. It gives way evenly to whatever stands at the end, so once it is there it does not move any more.
   */
  hop(out: Spot, p: Pose, off: Spot, end: Pose, k: number): Spot {
    const { x, y, z } = this.stand(out, end, 0, true);
    const plain = eyeOf(this.eye, end);
    const dx = x - plain.x;
    const dy = y - plain.y;
    const dz = z - plain.z;
    eyeOf(out, p);
    out.x += lerp(off.x, dx, k);
    out.y += lerp(off.y, dy, k);
    out.z = Math.max(out.z + lerp(off.z, dz, k), this.world.height(out.x, out.y) + ABOVE);
    return out;
  }

  /** Metres from a place to the nearest thing, `room` when nothing is closer than that. */
  room(at: Spot, room: number): number {
    let best = room;
    for (const list of [this.small, this.tall]) for (const t of list) best = Math.min(best, gap(t, at.x, at.y, at.z));
    return best;
  }

  /** Metres that the camera looks less far ahead of somebody, so that he stays in the picture when it is close to him. */
  back(p: Pose, x: number, y: number): number {
    return (1 - this.share) * clamp((p.x - x) * Math.cos(p.yaw) + (p.y - y) * Math.sin(p.yaw), 0, 6);
  }

  private touches(x: number, y: number, z: number): boolean {
    for (let i = 0; i < this.tall.length; i++) {
      const { solid: s } = this.tall[i];
      const far = s.reach + TOUCH;
      if ((s.x - x) ** 2 + (s.y - y) ** 2 < far * far && gap(this.tall[i], x, y, z) < TOUCH) return true;
    }
    return false;
  }

  /** Height that a camera at `z` has to climb to. It grows evenly on the way to a thing, like a tent over it. */
  private over(x: number, y: number, z: number): number {
    let up = z;
    for (let i = 0; i < this.small.length; i++) {
      const { solid: s, high } = this.small[i];
      const top = high + OVER;
      const far = s.reach + (top - up) / SLOPE;
      if (top <= up || (s.x - x) ** 2 + (s.y - y) ** 2 > far * far) continue;
      up = Math.max(up, top - Math.max(0, gapTo(s, x, y) - 0.3) * SLOPE);
    }
    return up;
  }

  /**
   * How far the camera may go from the place it looks at towards the place where it wants to be: 1 is all the way.
   * The answer changes evenly as both of them move, so the camera never jumps.
   */
  private free(from: Spot, to: Spot): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const flat = long(dx, dy);
    const far = long(flat, dz);
    let free = 1;
    if (far <= NEAREST) return free;
    for (let i = 0; i < this.tall.length; i++) {
      const s = this.tall[i].solid;
      const wide = s.reach + SOFT;
      const ox = s.x - from.x;
      const oy = s.y - from.y;
      const middle = flat > 0.01 ? (ox * dx + oy * dy) / (flat * flat) : 0.5;
      const off = clamp(middle, 0, 1);
      if ((ox - dx * off) ** 2 + (oy - dy * off) ** 2 > wide * wide) continue;
      const half = flat > 0.01 ? wide / flat : 1;
      const end = Math.min(free, middle + half);
      for (let t = Math.max(NEAREST / far, middle - half); t < end; ) {
        const g = gap(this.tall[i], from.x + dx * t, from.y + dy * t, from.z + dz * t);
        free = Math.min(free, t + (1 - t) * smoothstep((g - HARD) / (SOFT - HARD)));
        // Nothing can be nearer than the gap, so as much can be skipped.
        t += Math.max(0.12, g - SOFT) / far;
      }
    }
    return clamp(free, NEAREST / far, 1);
  }
}

/** Metres from a place to a thing. */
const gap = (t: Thing, x: number, y: number, z: number): number => long(Math.max(0, gapTo(t.solid, x, y)), Math.max(0, z - t.high, t.low - z));

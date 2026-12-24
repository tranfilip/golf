/** Keeps the camera out of walls, signs and lanterns. Trees do not count: those in the way turn to glass, see Trees.tsx. */
import { clamp, long, smoothstep } from "@/game/geom";
import { gapTo, type Solid } from "@/game/solids";
import type { HoleWorld } from "@/game/world";

type Spot = { x: number; y: number; z: number };

/** Metres to a thing: from `SOFT` on the camera begins to give way, `HARD` is as close as it gets. */
const SOFT = 1.5;
const HARD = 0.6;
/** Nobody minds a lantern or a stake in the picture. They only must not come closer to the lens than this. */
const THIN = 0.9;
const LENS = 2.4;
/** The camera never comes closer than this to the place it looks at. */
const NEAREST = 2.4;

export class Sight {
  private readonly things: readonly Solid[];
  /** Height of the ground under each of them. */
  private readonly foot: Float32Array;

  constructor(world: HoleWorld) {
    this.things = world.things.filter((s) => s.to > 0.5);
    this.foot = Float32Array.from(this.things, (s) => world.height(s.x, s.y));
  }

  /** Metres from a place to one of the things. */
  private gap(i: number, x: number, y: number, z: number): number {
    const s = this.things[i];
    const up = z - this.foot[i];
    return long(Math.max(0, gapTo(s, x, y)), Math.max(0, up - s.to, s.from - up));
  }

  /** Metres from a place to the nearest thing, `room` when nothing is closer than that. */
  room(at: Spot, room: number): number {
    let best = room;
    for (let i = 0; i < this.things.length; i++) best = Math.min(best, this.gap(i, at.x, at.y, at.z));
    return best;
  }

  /**
   * How far the camera may go from the place it looks at towards the place where it wants to be: 1 is all the way.
   * The answer changes evenly as both of them move, so the camera never jumps.
   */
  free(from: Spot, to: Spot): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const flat = long(dx, dy);
    const far = long(flat, dz);
    let free = 1;
    if (far <= NEAREST) return free;
    for (let i = 0; i < this.things.length; i++) {
      const s = this.things[i];
      const wide = s.reach + SOFT;
      const ox = s.x - from.x;
      const oy = s.y - from.y;
      const middle = flat > 0.01 ? (ox * dx + oy * dy) / (flat * flat) : 0.5;
      const off = clamp(middle, 0, 1);
      if ((ox - dx * off) ** 2 + (oy - dy * off) ** 2 > wide * wide) continue;
      const half = flat > 0.01 ? wide / flat : 1;
      const end = Math.min(free, middle + half);
      for (let t = Math.max(NEAREST / far, middle - half); t < end; ) {
        const gap = this.gap(i, from.x + dx * t, from.y + dy * t, from.z + dz * t);
        const near = s.reach < THIN ? 1 - smoothstep(((1 - t) * far - LENS / 2) / (LENS / 2)) : 1;
        free = Math.min(free, t + (1 - t) * (1 - near * (1 - smoothstep((gap - HARD) / (SOFT - HARD)))));
        // Nothing can be nearer than the gap, so as much can be skipped.
        t += Math.max(0.12, gap - SOFT) / far;
      }
    }
    return clamp(free, NEAREST / far, 1);
  }
}

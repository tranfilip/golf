/** The line a ball draws in the air, from the club to the place where it first comes down. */
import * as THREE from "three";
import { clamp, long } from "@/game/geom";
import { sizeFrom } from "./lie";

/** Points of the line, the last one is always the ball itself. Enough for a quarter of a minute in the air, no shot takes that long. */
export const POINTS = 600;
/** Seconds from the moment the ball has come down until the line is wiped away. */
export const TRACE_SECONDS = 1.8;
/** Pixels of the page across the line, wherever it is. */
export const WIDTH = 4;

/** Every point is a place where the ball has really been. In between the line is straight, nothing smooths it. */
export class Trace {
  /** x, y and z of every point in the course frame. */
  readonly at = new Float32Array(POINTS * 3);
  n = 0;
  /** Points that stay where they are, the one after them travels with the ball. */
  fixed = 0;
  /** Time when the ball came down, null while it is in the air. */
  landed: number | null = null;

  clear(): void {
    this.n = this.fixed = 0;
    this.landed = null;
  }

  /** The ball has flown through this place. The last one is where it came down. */
  pass(x: number, y: number, z: number): void {
    if (this.landed !== null) return;
    if (this.fixed < POINTS - 1) this.fixed++;
    this.n = this.fixed;
    this.put(x, y, z);
  }

  /** The ball is here in this picture, a little further than the last place it has passed. */
  follow(x: number, y: number, z: number): void {
    if (this.landed !== null) return;
    this.n = this.fixed + 1;
    this.put(x, y, z);
  }

  /** The ball has come down. What it does from now on does not belong to the line. */
  land(now: number): void {
    this.landed ??= now;
  }

  /** Point where the line begins now, it may lie between two of them. The line is wiped from the tee on, more and more gently towards the ball. */
  start(now: number): number {
    if (this.landed === null) return 0;
    const left = 1 - clamp((now - this.landed) / TRACE_SECONDS, 0, 1);
    return Math.max(0, this.n - 1) * (1 - left * left);
  }

  private put(x: number, y: number, z: number): void {
    const i = 3 * (this.n - 1);
    this.at[i] = x;
    this.at[i + 1] = y;
    this.at[i + 2] = z;
  }
}

const p = new THREE.Vector3();
const a = new THREE.Vector3();
const b = new THREE.Vector3();

/** Metres that one pixel of the page covers at a distance of one metre in front of the camera. */
const perPixel = (camera: THREE.PerspectiveCamera, height: number): number => (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;

/**
 * Lays a ribbon along the line. It is worked out in the frame of the camera: both edges are moved to the side on the
 * screen, at the depth of the line itself, so it has the same width everywhere. The ball is drawn larger the farther away
 * it is and lies on its way with its lower side, so the line is lifted to where its middle would be.
 *
 * @param out    two corners for each point
 * @param start  see `Trace.start`
 * @param height of the picture in pixels of the page
 * @returns the first point that is used
 */
export function ribbon(out: THREE.BufferAttribute, trace: Trace, start: number, camera: THREE.PerspectiveCamera, height: number): number {
  const { at, n } = trace;
  const first = Math.min(Math.floor(start), Math.max(0, n - 2));
  const view = camera.matrixWorldInverse;
  const up = view.elements;
  const point = (v: THREE.Vector3, i: number) => {
    v.set(at[3 * i], at[3 * i + 2], -at[3 * i + 1]).applyMatrix4(view);
    const r = sizeFrom(v.length());
    return v.set(v.x + up[4] * r, v.y + up[5] * r, v.z + up[6] * r);
  };
  const half = (WIDTH / 2) * perPixel(camera, height);
  let [sx, sy] = [1, 0];
  for (let i = first; i < n; i++) {
    point(p, i);
    point(a, Math.max(0, i - 1));
    point(b, Math.min(n - 1, i + 1));
    if (i === first) p.lerp(b, clamp(start - first, 0, 1));
    // Which way the line runs on the screen. Seen exactly from behind it has no way at all, then the last one holds.
    b.sub(a);
    const [dx, dy] = [p.x * b.z - b.x * p.z, p.y * b.z - b.y * p.z];
    const way = long(dx, dy);
    if (way > 1e-6) [sx, sy] = [-dy / way, dx / way];
    // Behind the camera nothing is seen, there it only must not turn inside out.
    const side = half * Math.max(0.1, -p.z);
    out.setXYZ(2 * i, p.x + sx * side, p.y + sy * side, p.z);
    out.setXYZ(2 * i + 1, p.x - sx * side, p.y - sy * side, p.z);
  }
  return first;
}

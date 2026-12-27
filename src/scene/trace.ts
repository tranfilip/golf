/** The line a ball draws in the air, from the club to the place where it first comes down. */
import * as THREE from "three";
import { clamp, long } from "@/game/geom";

/** Points of the line, the last one is always the ball itself. */
export const POINTS = 420;
/** Metres between two points. Together they are enough for the longest shot. */
const GAP = 0.8;
/** Seconds from the moment the ball has come down until the line is wiped away. */
export const TRACE_SECONDS = 1.8;
/** Pixels of the page across the line, wherever it is. */
export const WIDTH = 4;

export class Trace {
  /** x, y and z of every point in the course frame. */
  readonly at = new Float32Array(POINTS * 3);
  n = 0;
  /** Time when the ball came down, null while it is in the air. */
  landed: number | null = null;

  clear(): void {
    this.n = 0;
    this.landed = null;
  }

  /** The ball has got here. The newest point travels with it until it is far enough from the one before, however many pictures a second there are. */
  follow(x: number, y: number, z: number): void {
    const { at, n } = this;
    const [i, k] = [3 * (n - 1), 3 * (n - 2)];
    if (n < 2 || (n < POINTS && long(long(at[i] - at[k], at[i + 1] - at[k + 1]), at[i + 2] - at[k + 2]) >= GAP)) this.n++;
    this.put(x, y, z);
  }

  /** The ball has come down. What it does from now on does not belong to the line. */
  land(x: number, y: number, z: number, now: number): void {
    if (this.landed !== null) return;
    this.landed = now;
    if (this.n) this.put(x, y, z);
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

/** Puts a point of the line into the frame of the camera. */
const place = (v: THREE.Vector3, at: Float32Array, i: number, view: THREE.Matrix4) => v.set(at[3 * i], at[3 * i + 2], -at[3 * i + 1]).applyMatrix4(view);

/** Metres that one pixel of the page covers at a distance of one metre in front of the camera. */
const perPixel = (camera: THREE.PerspectiveCamera, height: number): number => (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;

/**
 * Lays a ribbon along the line. It is worked out in the frame of the camera: both edges are moved to the side on the
 * screen, at the depth of the line itself, so it has the same width everywhere.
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
  const half = (WIDTH / 2) * perPixel(camera, height);
  const to = out.array;
  let sx = 1;
  let sy = 0;
  for (let i = first; i < n; i++) {
    place(p, at, i, view);
    place(a, at, Math.max(0, i - 1), view);
    place(b, at, Math.min(n - 1, i + 1), view);
    if (i === first) p.lerp(b, clamp(start - first, 0, 1));
    // Which way the line runs on the screen. Seen exactly from behind it has no way at all, then the last one holds.
    b.sub(a);
    const dx = p.x * b.z - b.x * p.z;
    const dy = p.y * b.z - b.y * p.z;
    const way = long(dx, dy);
    if (way > 1e-6) {
      sx = -dy / way;
      sy = dx / way;
    }
    // Behind the camera nothing is seen, there it only must not turn inside out.
    const side = half * Math.max(0.1, -p.z);
    const k = 6 * i;
    to[k] = p.x + sx * side;
    to[k + 1] = p.y + sy * side;
    to[k + 3] = p.x - sx * side;
    to[k + 4] = p.y - sy * side;
    to[k + 2] = to[k + 5] = p.z;
  }
  return first;
}

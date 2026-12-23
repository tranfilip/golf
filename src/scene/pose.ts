/**
 * Camera poses. A pose looks at `focus` from `dist` metres away, `pitch` above the
 * horizon, facing `yaw`. Frame: x east, y north, z up.
 */
import { clamp, lerp, lineLength, pointOnLine, smoothstep, type Vec2 } from "@/game/geom";
import type { HoleWorld } from "@/game/world";

export type Pose = { x: number; y: number; z: number; yaw: number; pitch: number; dist: number };

const RAD = Math.PI / 180;
export const isTall = (aspect: number) => aspect < 1;
/** Vertical field of view in degrees. */
export const fovFor = (aspect: number) => (aspect < 0.7 ? 56 : aspect < 1 ? 50 : 40);

/**
 * Behind the ball, high enough to see both the ball and the place it is going to.
 * The ball sits in the lower part of the picture, above the controls, the target in the upper part.
 */
export function aimPose(ball: { x: number; y: number; z: number }, yaw: number, reach: number, aspect: number, lift: number): Pose {
  const tall = isTall(aspect);
  const span = Math.max(4.5, reach) * (1 + lift * 0.9);
  const far = smoothstep(span / 130);
  const pitch = (tall ? lerp(43, 29, far) : lerp(36, 21, far)) + lift * 14;
  const half = Math.tan((fovFor(aspect) * RAD) / 2);
  const down = pitch + Math.atan((tall ? 0.36 : 0.42) * half) / RAD;
  const up = pitch - Math.atan((tall ? 0.42 : 0.36) * half) / RAD;
  const height = span / (1 / Math.tan(up * RAD) - 1 / Math.tan(down * RAD));
  const back = height / Math.tan(down * RAD);
  const ahead = height / Math.tan(pitch * RAD) - back;
  return {
    x: ball.x + Math.cos(yaw) * ahead,
    y: ball.y + Math.sin(yaw) * ahead,
    z: ball.z,
    yaw,
    pitch: pitch * RAD,
    dist: height / Math.sin(pitch * RAD),
  };
}

/** Whole hole from above, tee at the bottom (or on the left when the screen is wide). */
export function overviewPose(world: HoleWorld, aspect: number): Pose {
  const { line, pin } = world.hole;
  const tee = line[0];
  const along = Math.atan2(pin[1] - tee[1], pin[0] - tee[0]);
  const tall = aspect < 1.15;
  const yaw = tall ? along : along + Math.PI / 2;
  let lo: Vec2 = [Infinity, Infinity];
  let hi: Vec2 = [-Infinity, -Infinity];
  for (const p of line) {
    const f = p[0] * Math.cos(yaw) + p[1] * Math.sin(yaw);
    const s = -p[0] * Math.sin(yaw) + p[1] * Math.cos(yaw);
    lo = [Math.min(lo[0], f), Math.min(lo[1], s)];
    hi = [Math.max(hi[0], f), Math.max(hi[1], s)];
  }
  const half = Math.tan((fovFor(aspect) * RAD) / 2);
  const f = (lo[0] + hi[0]) / 2;
  const s = (lo[1] + hi[1]) / 2;
  const high = (hi[0] - lo[0] + 40) / 2;
  const wide = (hi[1] - lo[1] + 40) / 2;
  const dist = Math.max(high / (half * (tall ? 0.62 : 0.55)), wide / (half * aspect * 0.82));
  return {
    x: f * Math.cos(yaw) - s * Math.sin(yaw), y: f * Math.sin(yaw) + s * Math.cos(yaw),
    z: world.base(line[0][0], line[0][1]), yaw, pitch: 68 * RAD, dist,
  };
}

export const INTRO_SECONDS = 4.2;

/** Fly-over from the green back to the tee. `t` runs from 0 to 1. */
export function introPose(world: HoleWorld, t: number, aspect: number, end: Pose): Pose {
  const line = world.hole.line;
  const total = lineLength(line);
  const k = smoothstep((t - 0.16) / 0.84);
  const at = pointOnLine(line, total * (1 - k * 0.86));
  const before = pointOnLine(line, Math.max(0, total * (1 - k * 0.86) - 40));
  const [a, b] = [pointOnLine(line, total - 30), line[line.length - 1]];
  const yaw = k > 0.9 ? end.yaw : Math.atan2(at[1] - before[1], at[0] - before[0]) || Math.atan2(b[1] - a[1], b[0] - a[0]);
  const near = isTall(aspect) ? 62 : 52;
  return {
    x: at[0], y: at[1], z: world.height(at[0], at[1]),
    yaw: yaw + (1 - k) * 0.35 * (1 - t),
    pitch: lerp(32, 30, k) * RAD,
    dist: lerp(near, clamp(end.dist * 0.8, near, 190), smoothstep(k * 1.2)),
  };
}

export function turnTowards(from: number, to: number, f: number): number {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + d * f;
}

export function ease(p: Pose, to: Pose, f: number, turn = f): Pose {
  return {
    x: lerp(p.x, to.x, f), y: lerp(p.y, to.y, f), z: lerp(p.z, to.z, f),
    yaw: turnTowards(p.yaw, to.yaw, turn), pitch: lerp(p.pitch, to.pitch, f),
    dist: Math.exp(lerp(Math.log(p.dist), Math.log(to.dist), f)),
  };
}

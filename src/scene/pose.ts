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

type Spot = { x: number; y: number; z: number };

/** Looks along `yaw` with the ground at `near` metres in front of the camera at `at` of the half height of the picture. */
function behind(ball: Spot, yaw: number, height: number, back: number, at: number, aspect: number): Pose {
  const half = Math.tan((fovFor(aspect) * RAD) / 2);
  const pitch = Math.max(3 * RAD, Math.atan(height / back) - Math.atan(-at * half));
  const ahead = height / Math.tan(pitch) - back;
  return { x: ball.x + Math.cos(yaw) * ahead, y: ball.y + Math.sin(yaw) * ahead, z: ball.z, yaw, pitch, dist: height / Math.sin(pitch) };
}

/**
 * Over the shoulder of the golfer. Dragging upwards lifts the camera until the whole way to the target lies below it.
 * The ball sits in the lower part of the picture, above the controls.
 */
export function aimPose(ball: Spot, yaw: number, reach: number, size: { width: number; height: number }, lift: number, putting: boolean): Pose {
  const aspect = size.width / size.height;
  const tall = isTall(aspect);
  // Just above the controls, whatever the height of the screen. A phone held sideways has them in one low row.
  const controls = !tall && size.height <= 540 ? 105 : 230;
  const at = -clamp(1 - (2 * controls) / size.height, 0.02, 0.44);
  const [height, back] = putting
    ? [1.8 + 0.075 * reach, (tall ? 4.4 : 3.9) + 0.13 * reach]
    : [lerp(2.6, 3.7, smoothstep(reach / 190)), (tall ? 8.2 : 7.4) + 2.4 * smoothstep(reach / 190)];
  const low = behind(ball, yaw, height, back, at, aspect);
  if (lift <= 0) return low;

  const span = Math.max(4.5, reach) * (1 + lift * 0.5);
  const far = smoothstep(span / 130);
  const pitch = (tall ? lerp(43, 29, far) : lerp(36, 21, far)) + lift * 12;
  const half = Math.tan((fovFor(aspect) * RAD) / 2);
  const down = pitch + Math.atan((tall ? 0.36 : 0.42) * half) / RAD;
  const up = pitch - Math.atan((tall ? 0.42 : 0.36) * half) / RAD;
  const high = span / (1 / Math.tan(up * RAD) - 1 / Math.tan(down * RAD));
  const ahead = high / Math.tan(pitch * RAD) - high / Math.tan(down * RAD);
  const over: Pose = {
    x: ball.x + Math.cos(yaw) * ahead, y: ball.y + Math.sin(yaw) * ahead, z: ball.z,
    yaw, pitch: pitch * RAD, dist: high / Math.sin(pitch * RAD),
  };
  return ease(low, over, smoothstep(lift));
}

/** Close to the hole. `down` leads from a look at the edge to a look at the bottom of the cup. */
export function cupPose(world: HoleWorld, yaw: number, aspect: number, down: number): Pose {
  const [x, y] = world.hole.pin;
  return { x, y, z: world.height(x, y) - 0.02 - 0.08 * down, yaw, pitch: lerp(42, 64, down) * RAD, dist: (isTall(aspect) ? 2.6 : 2.4) - 0.55 * down };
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

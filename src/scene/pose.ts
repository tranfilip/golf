/**
 * Camera poses. A pose looks at `focus` from `dist` metres away, `pitch` above the
 * horizon, facing `yaw`. Frame: x east, y north, z up. They are asked for in every picture, so all of them write into
 * the object given first.
 */
import { clamp, lerp, lineLength, pointOnLine, smoothstep, type Vec2 } from "@/game/geom";
import type { CartState, GolferState } from "@/game/trip";
import type { HoleWorld } from "@/game/world";

export type Pose = { x: number; y: number; z: number; yaw: number; pitch: number; dist: number };

const RAD = Math.PI / 180;
export const isTall = (aspect: number) => aspect < 1;
/** Vertical field of view in degrees. */
export const fovFor = (aspect: number) => (aspect < 0.7 ? 56 : aspect < 1 ? 52 : 48);

type Spot = { x: number; y: number; z: number };

export const newPose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, dist: 0 });
export function setPose(out: Pose, x: number, y: number, z: number, yaw: number, pitch: number, dist: number): Pose {
  out.x = x;
  out.y = y;
  out.z = z;
  out.yaw = yaw;
  out.pitch = pitch;
  out.dist = dist;
  return out;
}
export const copyPose = (out: Pose, p: Pose): Pose => setPose(out, p.x, p.y, p.z, p.yaw, p.pitch, p.dist);

/** Looks along `yaw` with the ground at `near` metres in front of the camera at `at` of the half height of the picture. */
function behind(out: Pose, ball: Spot, yaw: number, height: number, back: number, at: number, aspect: number): Pose {
  const half = Math.tan((fovFor(aspect) * RAD) / 2);
  const pitch = Math.max(3 * RAD, Math.atan(height / back) - Math.atan(-at * half));
  const ahead = height / Math.tan(pitch) - back;
  return setPose(out, ball.x + Math.cos(yaw) * ahead, ball.y + Math.sin(yaw) * ahead, ball.z, yaw, pitch, height / Math.sin(pitch));
}

/**
 * Behind the golfer and above him, so that he, the ground around him and the way to the target are in the picture.
 * The longer the shot, the flatter the view, otherwise the flag would be out of it. Dragging upwards lifts the camera
 * until the whole way to the target lies below it. The ball sits in the lower part of the picture, above the controls.
 */
const raised = newPose();
export function aimPose(out: Pose, ball: Spot, yaw: number, reach: number, size: { width: number; height: number }, lift: number, putting: boolean): Pose {
  const aspect = size.width / size.height;
  const tall = isTall(aspect);
  // Just above the controls, whatever the height of the screen. A phone held sideways has them in one low row.
  const controls = !tall && size.height <= 540 ? 105 : 230;
  const at = -clamp(1 - (2 * controls) / size.height, 0.02, 0.44);
  const long = smoothstep((reach - 15) / 135);
  const above = (putting ? 39 : lerp(39, 31, long)) * RAD;
  const away = (putting ? 6.67 + 0.138 * reach : lerp(7, 8.17, long)) + (tall ? 0.4 : 0);
  behind(out, ball, yaw, Math.sin(above) * away, Math.cos(above) * away, at, aspect);
  if (lift <= 0) return out;

  const span = Math.max(4.5, reach) * (1 + lift * 0.5);
  const far = smoothstep(span / 130);
  const pitch = (tall ? lerp(43, 29, far) : lerp(36, 21, far)) + lift * 12;
  const half = Math.tan((fovFor(aspect) * RAD) / 2);
  const down = pitch + Math.atan((tall ? 0.36 : 0.42) * half) / RAD;
  const up = pitch - Math.atan((tall ? 0.42 : 0.36) * half) / RAD;
  const high = span / (1 / Math.tan(up * RAD) - 1 / Math.tan(down * RAD));
  const ahead = high / Math.tan(pitch * RAD) - high / Math.tan(down * RAD);
  setPose(raised, ball.x + Math.cos(yaw) * ahead, ball.y + Math.sin(yaw) * ahead, ball.z, yaw, pitch * RAD, high / Math.sin(pitch * RAD));
  return between(out, out, raised, smoothstep(lift));
}

/**
 * How the camera follows somebody: metres away and the height above him as an angle. On foot it looks from as far above
 * as in `aimPose`, on the last way to the ball it even takes the very pose for aiming.
 */
export const WALK = { pitch: 36 * RAD, dist: 6.1 };
export const CLIMB = { pitch: 40 * RAD, dist: 7 };
export const RIDE = { pitch: 42 * RAD, dist: 7.93 };
/** To the left behind the cart, where the driver gets in and where his bag is. */
export const BESIDE = -0.85;

/** Golfer and cart on their way. All of it is seen from one side, so that the picture hardly turns. `next` is where the camera has to look after a cheer. */
export function tripPose(out: Pose, g: GolferState, cart: CartState, gz: number, aspect: number, next: number): Pose {
  // A narrow screen shows less to the sides, so the camera steps back a little.
  const back = isTall(aspect) ? 1.14 : 1;
  if (g.act === "cheer" || g.act === "sad" || g.act === "watch") {
    // His face, from the side the camera will need next.
    const front = g.face + Math.PI;
    return setPose(out, g.x, g.y, gz + 0.8, front + (Math.sin(next - front) < 0 ? -0.6 : 0.6), 0.55, 6.2 * back);
  }
  if (g.act === "ride") return setPose(out, cart.x, cart.y, gz + 0.6, cart.yaw + BESIDE, RIDE.pitch, RIDE.dist * back);
  const { pitch, dist } = g.act === "climb" ? CLIMB : WALK;
  return setPose(out, g.x, g.y, gz + 0.8, cart.yaw + BESIDE, pitch, dist * back);
}

/** While the ball flies the camera falls back from it by this share of the way it has flown. */
const FALL_BACK = 0.65;
/**
 * After a ball in the air. The camera stays high up and far enough behind to have most of the way of the ball in the
 * picture, and it looks along the line the player has aimed at. So a slice or a hook leaves the middle of the picture for
 * its side, instead of dragging the camera along.
 *
 * @param from   place the ball was struck from
 * @param close  0 in the air, up to 1 when the ball has come down and the camera has moved in on it
 */
export function flightPose(out: Pose, ball: Spot & { ground: number }, from: Vec2, yaw: number, aspect: number, close: number): Pose {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const along = Math.max(0, (ball.x - from[0]) * c + (ball.y - from[1]) * s);
  const side = (ball.y - from[1]) * c - (ball.x - from[0]) * s;
  const half = Math.tan((fovFor(aspect) * RAD) / 2);
  const high = ball.z - ball.ground;
  // Even at the end the last part of the arc has to be seen, so it never gets quite close.
  const back = (20 + FALL_BACK * along) * (1 - 0.25 * close);
  const up = 0.42 * back + 0.3 * high;
  // The ball sits in the upper part of the picture, below it there is room for the way it has come.
  const pitch = Math.atan((up - high) / back) + Math.atan(0.3 * half);
  // Half of the way to the side is seen as such, but never so much that the ball gets close to the edge.
  const edge = 0.5 * back * half * aspect;
  const seen = clamp(side * 0.55, -edge, edge) * (1 - 0.25 * close);
  return setPose(out, ball.x + s * seen, ball.y - c * seen, ball.ground + up - back * Math.tan(pitch), yaw, pitch, back / Math.cos(pitch));
}

/** Close to the hole. `down` leads from a look at the edge to a look at the bottom of the cup. */
export function cupPose(out: Pose, world: HoleWorld, yaw: number, aspect: number, down: number): Pose {
  const { pin } = world.hole;
  return setPose(out, pin[0], pin[1], world.height(pin[0], pin[1]) - 0.02 - 0.08 * down, yaw, lerp(42, 64, down) * RAD, (isTall(aspect) ? 2.6 : 2.4) - 0.55 * down);
}

/** Whole hole from above, tee at the bottom (or on the left when the screen is wide). It stays the same, so once is enough. */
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

const at: Vec2 = [0, 0];
const before: Vec2 = [0, 0];
/** Fly-over from the green back to the tee. `t` runs from 0 to 1. */
export function introPose(out: Pose, world: HoleWorld, t: number, aspect: number, end: Pose): Pose {
  const line = world.hole.line;
  const total = lineLength(line);
  const k = smoothstep((t - 0.16) / 0.84);
  pointOnLine(line, total * (1 - k * 0.86), at);
  pointOnLine(line, Math.max(0, total * (1 - k * 0.86) - 40), before);
  const yaw = k > 0.9 ? end.yaw : Math.atan2(at[1] - before[1], at[0] - before[0]);
  const near = isTall(aspect) ? 62 : 52;
  return setPose(
    out, at[0], at[1], world.height(at[0], at[1]), yaw + (1 - k) * 0.35 * (1 - t), lerp(34, 35, k) * RAD,
    lerp(near, clamp(end.dist * 0.8, near, 190), smoothstep(k * 1.2)),
  );
}

export function turnTowards(from: number, to: number, f: number): number {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + d * f;
}

/** Somewhere between two poses. */
export const between = (out: Pose, p: Pose, to: Pose, f: number): Pose =>
  setPose(
    out, lerp(p.x, to.x, f), lerp(p.y, to.y, f), lerp(p.z, to.z, f),
    turnTowards(p.yaw, to.yaw, f), lerp(p.pitch, to.pitch, f), Math.exp(lerp(Math.log(p.dist), Math.log(to.dist), f)),
  );

/** Moves the pose so that `around` stays where it is in the picture although the camera still looks along `yaw`, not along `from`. */
export function turned(p: Pose, around: Vec2, yaw: number, from = p.yaw): Pose {
  const c = Math.cos(yaw - from);
  const s = Math.sin(yaw - from);
  const dx = p.x - around[0];
  const dy = p.y - around[1];
  p.x = around[0] + dx * c - dy * s;
  p.y = around[1] + dx * s + dy * c;
  return p;
}

const PARTS = ["x", "y", "z", "yaw", "pitch", "dist"] as const;
const STILL: Vec2 = [0, 0];

/**
 * Camera on springs. It speeds up and slows down softly, never overshoots, and whatever moves evenly stays exactly
 * where it is in the picture.
 */
export class Glide {
  at: Pose | null = null;
  private readonly own = newPose();
  private readonly v = newPose();

  /** Straight to the pose. `move` is the speed the camera goes on with. */
  cut(want: Pose, move: Vec2 = STILL): Pose {
    setPose(this.v, move[0], move[1], 0, 0, 0, 0);
    return (this.at = copyPose(this.own, want));
  }

  /**
   * @param stiff how quickly it gets there, the way is mostly done after 3 / stiff seconds
   * @param turn  the same for the direction
   * @param move  speed of what the camera follows
   * @param pivot when given, the camera turns around this place
   */
  to(want: Pose, stiff: number, turn: number, dt: number, move: Vec2 = STILL, pivot?: Vec2 | null): Pose {
    const p = this.at;
    if (!p) return this.cut(want, move);
    if (dt <= 0) return p;
    const lead = Math.min(2 / stiff, 0.9);
    const before = p.yaw;
    for (const k of PARTS) {
      const w = k === "yaw" ? turn : stiff;
      const goal = want[k] + (k === "x" ? move[0] * lead : k === "y" ? move[1] * lead : 0);
      const off = k === "yaw" ? -Math.atan2(Math.sin(want.yaw - p.yaw), Math.cos(want.yaw - p.yaw)) : k === "dist" ? Math.log(p.dist / want.dist) : p[k] - goal;
      // Exact solution of a critically damped spring, the same at any frame rate.
      const e = Math.exp(-w * dt);
      const c = (this.v[k] + w * off) * dt;
      this.v[k] = (this.v[k] - w * c) * e;
      const left = (off + c) * e;
      p[k] = k === "yaw" ? p.yaw - off + left : k === "dist" ? want.dist * Math.exp(left) : goal + left;
    }
    if (pivot) {
      turned(p, pivot, p.yaw, before);
      const c = Math.cos(p.yaw - before);
      const s = Math.sin(p.yaw - before);
      const { x, y } = this.v;
      this.v.x = x * c - y * s;
      this.v.y = x * s + y * c;
    }
    return p;
  }
}

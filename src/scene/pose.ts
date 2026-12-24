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

/** Size of somebody or something in metres: height and depth, seen along the view of the camera. */
type Body = { tall: number; deep: number };
export const GOLFER: Body = { tall: 1.75, deep: 0.5 };
/** The cart from its wheels to its roof, seen from behind and a little from the side. */
export const CART: Body = { tall: 2.2, deep: 1.65 };

/**
 * How tall somebody appears on the screen, as a share of its height. Every distance of the camera to people and to the
 * cart follows from these, from the field of view and from the shape of the screen, see `stage`. The first number is
 * for a phone held upright, the second for a screen that is wider than high.
 */
export const SHARE = {
  /** Over the ball: a short shot and a long one, which needs more room in front of the golfer. */
  aimShort: [0.145, 0.2],
  aimLong: [0.135, 0.19],
  /** The cart, both while it is driven and while somebody walks to it or away from it. */
  cart: [0.135, 0.135],
  /** The golfer next to the hole and whenever he celebrates. */
  hole: [0.2, 0.2],
  /** A golfer standing where the ball is, in the first moment of its flight. */
  flight: [0.075, 0.085],
  /** The cart, if it stood on the line of the hole while the camera flies over it. */
  intro: [0.058, 0.058],
} as const satisfies Record<string, readonly [tall: number, wide: number]>;
/** Between a phone held upright and a wide screen the size changes evenly. */
export const shareFor = ([tall, wide]: readonly [number, number], aspect: number): number => lerp(tall, wide, smoothstep((aspect - 0.6) / 0.6));

const halfOf = (aspect: number) => Math.tan((fovFor(aspect) * RAD) / 2);

/** Share of the height of the picture that a body takes which stands `back` metres in front of the camera and `height` metres below it. */
export function shareOf(body: Body, height: number, back: number, pitch: number, aspect: number): number {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  // Seen from above its far upper edge is the highest point in the picture and its near lower edge the lowest one.
  const [top, far] = [body.tall - height, back + body.deep / 2];
  const near = back - body.deep / 2;
  const high = (far * s + top * c) / (far * c - top * s);
  const low = (near * s - height * c) / (near * c + height * s);
  return (high - low) / (2 * halfOf(aspect));
}

/** Pitch of a camera that has a place on the ground, seen under the angle `above`, at `at` of the half height of the picture. */
const pitchFor = (above: number, at: number, aspect: number) => Math.max(3 * RAD, above - Math.atan(-at * halfOf(aspect)));

/** Metres from the camera to a place on the ground, seen under the angle `above`, from which a body that stands there takes `share` of the height of the picture. */
export function awayFor(body: Body, share: number, above: number, at: number, aspect: number): number {
  const pitch = pitchFor(above, at, aspect);
  let away = body.tall / (2 * share * halfOf(aspect));
  // The size goes almost exactly with the distance, so this is there after two or three steps.
  for (let i = 0; i < 4; i++) away *= shareOf(body, Math.sin(above) * away, Math.cos(above) * away, pitch, aspect) / share;
  return away;
}

/** Looks along `yaw` at somebody who takes `share` of the height of the picture. The angle `above` and the place `at` are those of his feet. */
function stage(out: Pose, feet: Spot, yaw: number, body: Body, share: number, above: number, at: number, aspect: number): Pose {
  const away = awayFor(body, share, above, at, aspect);
  const pitch = pitchFor(above, at, aspect);
  const back = Math.cos(above) * away;
  return setPose(out, feet.x, feet.y, feet.z + Math.sin(above) * away - back * Math.tan(pitch), yaw, pitch, back / Math.cos(pitch));
}

/** Looks along `yaw` with the ground at `back` metres in front of the camera at `at` of the half height of the picture. */
function behind(out: Pose, ball: Spot, yaw: number, height: number, back: number, at: number, aspect: number): Pose {
  const pitch = pitchFor(Math.atan(height / back), at, aspect);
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
  // Next to the hole he is as large as he will be when the ball drops, a long putt needs as much room as any other shot.
  const share = putting
    ? lerp(shareFor(SHARE.hole, aspect), shareFor(SHARE.aimShort, aspect), smoothstep((reach - 2.5) / 4))
    : lerp(shareFor(SHARE.aimShort, aspect), shareFor(SHARE.aimLong, aspect), long);
  const away = awayFor(GOLFER, share, above, at, aspect);
  behind(out, ball, yaw, Math.sin(above) * away, Math.cos(above) * away, at, aspect);
  if (lift <= 0) return out;

  const span = Math.max(4.5, reach) * (1 + lift * 0.5);
  const far = smoothstep(span / 130);
  const pitch = (tall ? lerp(43, 29, far) : lerp(36, 21, far)) + lift * 12;
  const half = halfOf(aspect);
  const down = pitch + Math.atan((tall ? 0.36 : 0.42) * half) / RAD;
  const up = pitch - Math.atan((tall ? 0.42 : 0.36) * half) / RAD;
  // Whoever lifts the camera never gets closer, not even when the target is only a few steps away.
  const high = Math.max(span / (1 / Math.tan(up * RAD) - 1 / Math.tan(down * RAD)), Math.sin(down * RAD) * away * 1.25);
  const ahead = high / Math.tan(pitch * RAD) - high / Math.tan(down * RAD);
  setPose(raised, ball.x + Math.cos(yaw) * ahead, ball.y + Math.sin(yaw) * ahead, ball.z, yaw, pitch * RAD, high / Math.sin(pitch * RAD));
  return between(out, out, raised, smoothstep(lift));
}

/** How the camera follows golfer and cart on their way: the height above them as an angle and their place in the picture, a little below its middle. */
const FOLLOW = { above: 44 * RAD, at: -0.2 };
/** To the left behind the cart, where the driver gets in and where his bag is, and still along the way it takes. */
export const BESIDE = -0.5;

const feet: Spot = { x: 0, y: 0, z: 0 };
const standing = (x: number, y: number, z: number): Spot => {
  feet.x = x;
  feet.y = y;
  feet.z = z;
  return feet;
};

/** From behind and from above, as far from somebody on foot as from the cart, so that the picture stays calm when he gets in. */
export const followPose = (out: Pose, x: number, y: number, z: number, yaw: number, aspect: number): Pose =>
  stage(out, standing(x, y, z), yaw, CART, shareFor(SHARE.cart, aspect), FOLLOW.above, FOLLOW.at, aspect);

/** Around somebody who stands in the middle of the picture and takes `share` of its height. */
export const facePose = (out: Pose, x: number, y: number, z: number, yaw: number, above: number, share: number, aspect: number): Pose =>
  stage(out, standing(x, y, z), yaw, GOLFER, share, above, -share, aspect);

/** Golfer and cart on their way. All of it is seen from one side, so that the picture hardly turns. `next` is where the camera has to look after a cheer. */
export function tripPose(out: Pose, g: GolferState, cart: CartState, gz: number, aspect: number, next: number): Pose {
  if (g.act === "cheer" || g.act === "sad" || g.act === "watch") {
    // His face, from the side the camera will need next.
    const front = g.face + Math.PI;
    return facePose(out, g.x, g.y, gz, front + (Math.sin(next - front) < 0 ? -0.6 : 0.6), 0.55, shareFor(SHARE.hole, aspect), aspect);
  }
  const ride = g.act === "ride";
  // The feet of the driver are up in the cart, what counts is the ground it stands on.
  return followPose(out, ride ? cart.x : g.x, ride ? cart.y : g.y, gz - (g.up ?? 0), cart.yaw + BESIDE, aspect);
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
  const half = halfOf(aspect);
  const high = ball.z - ball.ground;
  // Even at the end the last part of the arc has to be seen, so it never gets quite close.
  const start = GOLFER.tall / (2 * half * shareFor(SHARE.flight, aspect));
  const back = (start + FALL_BACK * along) * (1 - 0.25 * close);
  const up = 0.42 * back + 0.3 * high;
  // The ball sits in the upper part of the picture, below it there is room for the way it has come.
  const pitch = Math.atan((up - high) / back) + Math.atan(0.3 * half);
  // Half of the way to the side is seen as such, but never so much that the ball gets close to the edge.
  const edge = 0.5 * back * half * aspect;
  const seen = clamp(side * 0.55, -edge, edge) * (1 - 0.25 * close);
  return setPose(out, ball.x + s * seen, ball.y - c * seen, ball.ground + up - back * Math.tan(pitch), yaw, pitch, back / Math.cos(pitch));
}

/** Metres from the hole up to which the golfer is in the picture together with it. */
export const TOGETHER = 8;
/**
 * At the hole while the ball drops. A golfer who has putted from close by is seen from behind, the hole lies ahead of him.
 * After a longer putt the camera looks along `yaw` at the hole as if he stood there. `down` leads to a steeper look into the cup.
 */
export function cupPose(out: Pose, world: HoleWorld, golfer: { x: number; y: number }, yaw: number, aspect: number, down: number): Pose {
  const { pin } = world.hole;
  const [x, y] = [pin[0] - golfer.x, pin[1] - golfer.y];
  const apart = Math.hypot(x, y);
  const z = world.height(pin[0], pin[1]);
  const share = shareFor(SHARE.hole, aspect);
  const above = lerp(38, 44, down) * RAD;
  if (apart >= TOGETHER) return stage(out, standing(pin[0], pin[1], z), yaw, GOLFER, share, above, -0.05, aspect);
  // A little from the side, but only as far as both of them fit next to each other. The middle between them is the middle of the picture.
  const lean = Math.min(0.5, lerp(1.5, 3.5, smoothstep((aspect - 0.6) / 0.6)) / Math.max(apart, 0.1));
  const look = Math.atan2(y, x) + lean;
  const side = (apart * Math.sin(lean)) / 2;
  // The further it is to the hole, the lower he stands in the picture.
  const at = -clamp(0.2 + 0.06 * apart, 0.05, 0.5);
  return stage(out, standing(golfer.x + Math.sin(look) * side, golfer.y - Math.cos(look) * side, z), look, GOLFER, share, above, at, aspect);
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
  const half = halfOf(aspect);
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
  const near = awayFor(CART, shareFor(SHARE.intro, aspect), 35 * RAD, 0, aspect);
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

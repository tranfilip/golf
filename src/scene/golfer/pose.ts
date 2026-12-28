/**
 * Poses of the golfer. A pose says where hips, hands, feet and the club are, inverse kinematics does the rest.
 * Frame: feet at the origin, y up, the golfer looks to +z and the target of a stroke lies to +x.
 *
 * Man and woman move in ways of their own: she swings longer and finishes higher, walks with her hips and carries the
 * club at her side, holds on to the roof of the cart and cheers with a pirouette. When a ball is hit and where the feet
 * are when somebody gets in is the same for both, the game counts on it.
 */
import * as THREE from "three";
import { CLUBS, type ClubId } from "@/game/clubs";
import { clamp, lerp, smoothstep } from "@/game/geom";
import { isCapped, type Body, type CappedClub } from "@/game/outfit";
import { boarding, DOOR, DRAW_CAPPED, FLOOR, gripOf, SEAT, STANCE, STOW_CAPPED, type Boarding, type GolferState, type Grip } from "@/game/trip";
import { AT_BAG, REST, SLOTS } from "../bag";
import { HELM } from "../cartmodel";
import { headOf, HEADS, loftTurn, PIVOT, sizeOf, SOCKET, SWEET } from "../clubheads";
import { B, BONES, HIP_DROP, SIZES, TOP, WRIST } from "./figure";

type V = [number, number, number];
export type Pose = {
  hips: V;
  hipYaw: [number];
  /** Pitch forwards, twist around the spine, roll. */
  chest: V;
  /** Pitch, yaw, roll in the frame of the golfer. */
  head: V;
  handL: V;
  handR: V;
  /** Position of the ankle, then yaw and pitch of the shoe. */
  footL: [number, number, number, number, number];
  footR: [number, number, number, number, number];
  grip: V;
  dir: V;
  /** Direction the club face looks to. */
  square: V;
  len: [number];
  lie: [number];
  /** Height and slant of the eyebrows. */
  brow: [number, number];
  /** Smile, laugh, frown. */
  mouth: V;
  eyes: [number];
  /** 1 when the club stands on the ground like a cane. */
  rest: [number];
};
const KEYS = ["hips", "hipYaw", "chest", "head", "handL", "handR", "footL", "footR", "grip", "dir", "square", "len", "lie", "brow", "mouth", "eyes", "rest"] as const;

export const newPose = (): Pose => ({
  hips: [0, 0, 0], hipYaw: [0], chest: [0, 0, 0], head: [0, 0, 0], handL: [0, 0, 0], handR: [0, 0, 0], footL: [0, 0, 0, 0, 0], footR: [0, 0, 0, 0, 0],
  grip: [0, 0, 0], dir: [0, 0, 0], square: [0, 0, 0], len: [0], lie: [0], brow: [0, 0], mouth: [0, 0, 0], eyes: [0], rest: [0],
});
/** Writes a · `k` + b · `m` into the first pose, number by number. */
export function mix(out: Pose, a: Pose, k: number, b: Pose, m: number): Pose {
  for (const key of KEYS) {
    const o = out[key] as number[];
    const p = a[key] as number[];
    const q = b[key] as number[];
    for (let i = 0; i < o.length; i++) o[i] = p[i] * k + q[i] * m;
  }
  return out;
}

/** Things that are only needed for a moment. They are handed out one after the other, and all over again for the next picture. */
function pool<T>(make: () => T): { (): T; again(): void } {
  const all: T[] = [];
  let n = 0;
  const next = () => {
    if (n === all.length) all.push(make());
    return all[n++];
  };
  return Object.assign(next, { again: () => void (n = 0) });
}
const vector = pool(() => new THREE.Vector3());
const quaternion = pool(() => new THREE.Quaternion());
const pose = pool(newPose);
const v3 = (x: number, y: number, z: number) => vector().set(x, y, z);
const like = (v: THREE.Vector3) => vector().copy(v);
const about = (axis: THREE.Vector3, angle: number) => quaternion().setFromAxisAngle(axis, angle);

/** Writes numbers into a part of a pose. */
function set(out: number[], a: number, b = 0, c = 0, d = 0, e = 0): void {
  out[0] = a;
  if (out.length > 1) out[1] = b;
  if (out.length > 2) out[2] = c;
  if (out.length > 3) {
    out[3] = d;
    out[4] = e;
  }
}
const put = (out: V, v: THREE.Vector3): void => set(out, v.x, v.y, v.z);
const same = (out: V, v: V): void => set(out, v[0], v[1], v[2]);

/** Whose pose is being worked out. Set at the beginning of `poseOf` and `applyPose`. */
let body: Body = "man";
let SIZE = SIZES[body];
let she = false;
function turnTo(who: Body): void {
  body = who;
  SIZE = SIZES[who];
  she = who === "woman";
}

export const A = SIZES.man.ankle;
/** Time from the top of the backswing to the ball, for a full swing. */
export const DOWN: Record<Grip, number> = { driver: 0.27, iron: 0.25, wedge: 0.25, putter: 0.26 };
/** Seconds between the player's tap and the hit. */
export const strikeDelay = (club: GolferState["club"], power: number): number => {
  const g = gripOf(club);
  return DOWN[g] * (g === "putter" ? 0.8 + 0.4 * power : 0.68 + 0.32 * power);
};

type Swing = { arm: number; club: number; through: number; lean: number; hands: V; wide: number; follow: number };
const SWING: Record<Body, Record<Grip, Swing>> = {
  man: {
    driver: { arm: 1.92, club: 4.1, through: 2.3, lean: 0.42, hands: [0.03, 0.56, 0.31], wide: 0.2, follow: 0.72 },
    iron: { arm: 1.75, club: 3.75, through: 2.2, lean: 0.5, hands: [0, 0.54, 0.31], wide: 0.17, follow: 0.66 },
    wedge: { arm: 1.5, club: 3.2, through: 1.75, lean: 0.52, hands: [0, 0.53, 0.3], wide: 0.13, follow: 0.6 },
    putter: { arm: 0.42, club: 0.42, through: 0.55, lean: 0.6, hands: [0.02, 0.53, 0.29], wide: 0.12, follow: 0.45 },
  },
  woman: {
    driver: { arm: 2.08, club: 4.45, through: 2.48, lean: 0.38, hands: [0.03, 0.555, 0.305], wide: 0.16, follow: 0.92 },
    iron: { arm: 1.92, club: 4.05, through: 2.4, lean: 0.46, hands: [0, 0.535, 0.305], wide: 0.135, follow: 0.84 },
    wedge: { arm: 1.6, club: 3.4, through: 1.95, lean: 0.48, hands: [0, 0.525, 0.295], wide: 0.105, follow: 0.74 },
    putter: { arm: 0.42, club: 0.42, through: 0.55, lean: 0.56, hands: [0.02, 0.525, 0.285], wide: 0.085, follow: 0.55 },
  },
};
/** Clubs are a little larger than life, otherwise nobody would tell them apart from ten metres. */
const HEAD_SCALE = 1.22;

const vec = (v: V) => v3(v[0], v[1], v[2]);
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** Middle of the shoulders for the given hips and spine. */
const shoulders = (x: number, y: number, z: number, pitch: number) => v3(x, y + 0.03 + Math.cos(pitch) * SIZE.chest, z + Math.sin(pitch) * SIZE.chest);

const bent = new THREE.Euler();

/** Turns a direction towards the target by an angle, inside the plane it shares with the target line. */
function sweep(dir: THREE.Vector3, angle: number): THREE.Vector3 {
  const side = like(X).addScaledVector(dir, -X.dot(dir)).normalize();
  return like(dir).multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle));
}

/**
 * `arm` and `club` are angles from the address position, negative in the backswing. `out` goes from 0 at impact to 1 at
 * the finish. `rise` is how much higher than the feet the ball lies.
 */
function swingPose(id: ClubId, arm: number, club: number, out: number, rise = 0): Pose {
  const kind = gripOf(id);
  const s = SWING[body][kind];
  const { far, ahead } = STANCE[id];
  const [front, toe] = SWEET[headOf(id)];
  const putt = kind === "putter";
  const full = putt ? 0 : clamp(Math.abs(arm) / 1.8, 0, 1);
  const back = arm < 0 ? full : 0;
  const lean = lerp(s.lean, putt ? s.lean : she ? 0.02 : 0.08, smoothstep(out * 1.1));
  const p = pose();
  set(p.hips, lerp(-0.03 * back, 0.1, putt ? 0 : smoothstep(out)), lerp(0.585, 0.605, smoothstep(out)), lerp(-0.13, -0.02, putt ? 0 : smoothstep(out)));
  const centre = shoulders(p.hips[0], p.hips[1], p.hips[2], lean);
  const still = shoulders(0, 0.585, -0.13, s.lean);
  const hands = v3(s.hands[0] + ahead * 0.6, s.hands[1] + rise * 0.55, s.hands[2]);
  const ball = v3(ahead - 0.06 - front * HEAD_SCALE, 0.012 + rise, far - toe * HEAD_SCALE);
  const len = ball.distanceTo(hands);
  const reach = hands.distanceTo(still);
  const armDir = sweep(like(hands).sub(still).normalize(), arm);
  const clubDir = sweep(like(ball).sub(hands).normalize(), club);
  const grip = like(centre).addScaledVector(armDir, reach * (1 - 0.08 * full));
  // The left arm stays straight and decides how far the hands get.
  const twist = putt ? arm * 0.25 : arm * (arm < 0 ? 0.62 : 0.58);
  const left = v3(SIZE.shoulder, 0, 0).applyEuler(bent.set(lean, twist, 0, "XYZ")).add(centre);
  const span = left.distanceTo(grip);
  const longest = (SIZE.upper + SIZE.lower) * 0.972;
  if (span > longest) grip.lerp(left, 1 - longest / span);
  const square = like(clubDir).cross(sweep(like(ball).sub(hands).normalize(), club + Math.PI / 2)).cross(clubDir).normalize();
  const o = putt ? 0 : smoothstep(out * 1.15);
  const w = s.wide;
  const turned = smoothstep((out - 0.25) / 0.6);
  set(p.hipYaw, putt ? 0 : arm * (arm < 0 ? (she ? 0.33 : 0.26) : she ? 0.64 : 0.6));
  set(p.chest, lean, twist, 0);
  set(p.head, lerp(0.62, -0.06, turned * (putt ? 0.55 : 1)), turned * 1.2, 0);
  put(p.handL, like(grip).addScaledVector(clubDir, -0.047));
  put(p.handR, like(grip).addScaledVector(clubDir, 0.055));
  // Her left heel comes off the ground at the top of a long backswing.
  const heel = she ? smoothstep((back - 0.45) / 0.55) : 0;
  set(p.footL, w - 0.02 * heel, A + 0.045 * heel, 0, 0.3 + 0.35 * o - 0.25 * heel, 0.5 * heel);
  set(p.footR, -w + 0.05 * o, A + 0.085 * o, 0.02 * o, -0.12 + 1.15 * o, 0.95 * o);
  put(p.grip, grip);
  put(p.dir, clubDir);
  put(p.square, square);
  set(p.len, len);
  set(p.lie, Math.atan2(ball.z - hands.z, hands.y));
  set(p.brow, 0, out > 0 ? 0.1 : -0.18);
  set(p.mouth, out > 0.2 ? 0.6 : 0.75, 0, 0);
  set(p.eyes, 1);
  set(p.rest, 0);
  return p;
}

function swingAt(id: ClubId, power: number, t: number, rise: number): Pose {
  const kind = gripOf(id);
  const s = SWING[body][kind];
  const putt = kind === "putter";
  const p = topOf(kind, power);
  const down = DOWN[kind] * (putt ? 0.8 + 0.4 * power : 0.68 + 0.32 * power);
  if (t < down) {
    const k = Math.max(0, t) / down;
    // The hands lead, the club head comes last and fastest.
    return swingPose(id, -s.arm * p * (1 - k ** 1.7), -s.club * p * (1 - k ** (putt ? 1.7 : 2.6)), 0, rise);
  }
  const k = clamp((t - down) / s.follow, 0, 1);
  const go = 1 - (1 - k) ** 2.6;
  const size = putt ? 0.35 + 0.65 * power : 0.42 + 0.58 * power;
  return swingPose(id, s.through * size * go, (putt ? s.through : s.club * 1.02) * size * (1 - (1 - k) ** 3.2), go * (putt ? 1 : 0.4 + 0.6 * power), rise);
}

/** Even the softest stroke needs a visible backswing. */
const topOf = (kind: Grip, back: number) => (kind === "putter" ? 0.15 + 0.85 * back : 0.12 + 0.88 * smoothstep(back) * 0.6 + 0.88 * back * 0.4);

/** Lie of the club whose pose is being worked out. */
let leaning = 0.7;
/** Upright, arms relaxed. Everything that is not a stroke starts here. */
function upright(len = 0.8): Pose {
  const p = pose();
  set(p.hips, 0, 0.615, 0);
  set(p.hipYaw, 0);
  set(p.chest, 0.03, 0, 0);
  set(p.head, 0, 0, 0);
  set(p.handL, 0.29, 0.55, 0.07);
  set(p.handR, -0.3, 0.62, 0.14);
  const w = she ? 0.09 : 0.12;
  set(p.footL, w, A, 0, 0.25, 0);
  set(p.footR, -w, A, 0, -0.25, 0);
  set(p.grip, -0.3, 0.62, 0.14);
  set(p.dir, 0, -1, 0);
  set(p.square, 1, 0, 0);
  set(p.len, len);
  set(p.lie, leaning);
  set(p.brow, 0.2, 0.1);
  set(p.mouth, 1, 0, 0);
  set(p.eyes, 1);
  set(p.rest, 0);
  return p;
}

/** Puts the grip into the right hand. The direction of the club has to be known. */
function grasp(p: Pose): void {
  const { dir, handR } = p;
  const k = TOP / Math.hypot(dir[0], dir[1], dir[2]);
  set(p.grip, handR[0] + dir[0] * k, handR[1] + dir[1] * k, handR[2] + dir[2] * k);
}
/** Rests the club on the ground next to the shoe. */
function cane(p: Pose, x: number, y: number, z: number): Pose {
  set(p.handR, x, y, z);
  const len = p.len[0] + TOP;
  const h = Math.min(len * 0.995, y);
  const out = Math.sqrt(Math.max(0, len ** 2 - h * h));
  put(p.dir, v3(-0.5 * out, -h, 0.86 * out).normalize());
  grasp(p);
  set(p.square, 1, 0, 0.3);
  set(p.rest, 1);
  return p;
}

/** How far down the shaft the hand holds a club that is carried. */
const HELD = 0.3;
/** Club over the right shoulder. She carries it at her side, level and with the head in front. */
function carry(p: Pose): Pose {
  if (she) {
    set(p.handR, -0.285, 0.6, 0.06);
    put(p.dir, v3(-0.1, -0.1, 0.98).normalize());
    put(p.grip, vec(p.handR).addScaledVector(vec(p.dir), -HELD));
    set(p.square, -1, 0, 0);
    return p;
  }
  set(p.handR, -0.23, 0.86, 0.2);
  set(p.dir, -0.06, 0.6, -0.8);
  grasp(p);
  set(p.square, 0, 0.8, 0.6);
  return p;
}

/** Every so many seconds he waggles the club over the ball, `from` is when it moves. */
export const WAGGLE = { every: 5.2, from: 0.8 } as const;

/** Metres of one double step and the part of it that each foot spends on the ground. Long ways are run. */
export function gait(speed: number, out = { run: 0, stride: 0, half: 0, duty: 0 }): { run: number; stride: number; half: number; duty: number } {
  out.run = smoothstep((speed - 2.3) / 1.3);
  out.stride = lerp(1.02, 1.72, out.run) + Math.max(0, speed - 3.6) * 0.32;
  out.half = lerp(0.27, 0.3, out.run);
  out.duty = (2 * out.half) / out.stride;
  return out;
}

const GAIT = { run: 0, stride: 0, half: 0, duty: 0 };
/** `m` metres after the start. A foot on the ground stays where it is, so nobody skates over the grass. */
function walkPose(m: number, speed: number, armed: boolean, len: number): Pose {
  const p = upright(len);
  const { run, stride, duty } = gait(speed, GAIT);
  const l = turnOf(m / stride);
  walkFoot(p.footL, 1, l);
  walkFoot(p.footR, -1, turnOf(m / stride + 0.5));
  // The leg that carries is in its middle twice per cycle: a walker is highest there, a runner lowest.
  const beat = Math.cos(4 * Math.PI * (l - duty / 2));
  const swing = Math.cos(2 * Math.PI * (l - 0.04));
  const sway = Math.cos(2 * Math.PI * (l - duty / 2));
  set(p.hips, sway * lerp(she ? 0.036 : 0.022, 0.012, run), lerp(she ? 0.6 : 0.592, 0.585, run) + beat * lerp(0.013, -0.034, run), 0);
  set(p.hipYaw, -swing * lerp(she ? 0.27 : 0.14, she ? 0.26 : 0.2, run));
  set(p.chest, lerp(she ? 0.01 : 0.06, she ? 0.15 : 0.2, run), swing * lerp(she ? 0.12 : 0.16, 0.24, run), sway * (she ? 0.035 : -0.03));
  set(p.head, lerp(0, -0.04, run) - beat * 0.02, 0, swing * 0.025 - (she ? sway * 0.05 : 0));
  walkArm(p.handL, 1, -swing);
  if (armed) {
    carry(p);
    const [up, on] = [beat * lerp(0.008, -0.03, run) + (she ? run * 0.07 : 0), swing * (she ? 0.06 : 0.015)];
    p.handR[1] += up;
    p.grip[1] += up;
    p.handR[2] += on;
    p.grip[2] += on;
  } else walkArm(p.handR, -1, swing);
  set(p.brow, 0.35, 0.1);
  return p;
}
const turnOf = (n: number) => ((n % 1) + 1) % 1;
/** One foot of the gait in `GAIT`, `s` is its side and `k` how far it is in its double step. */
function walkFoot(to: Pose["footL"], s: number, k: number): void {
  const { run, half, duty } = GAIT;
  const x = s * lerp(she ? 0.045 : 0.085, she ? 0.05 : 0.065, run);
  if (k < duty) {
    const q = k / duty;
    // Lands on the heel, rolls over the sole and pushes off with the toes.
    const off = smoothstep((q - 0.62) / 0.38);
    return set(to, x, A + off * lerp(0.055, 0.075, run), lerp(half, -half, q) + off * 0.02, s * 0.1, off * 0.75 - (1 - smoothstep(q / 0.2)) * lerp(0.32, 0.12, run));
  }
  const q = (k - duty) / (1 - duty);
  const go = lerp(q, smoothstep(q), 0.65);
  const lift = Math.sin(Math.PI * Math.min(1, q ** 0.8));
  set(to, x, A + lift * lerp(0.1, 0.23, run) + (1 - q) ** 2 * lerp(0.055, 0.075, run), lerp(-half + 0.02, half, go) + lift * 0.03, s * 0.1, lerp(0.75, lerp(-0.32, -0.12, run), smoothstep(q * 1.1)) + lift * 0.35 * run);
}
function walkArm(to: V, s: number, k: number): void {
  const { run } = GAIT;
  const bend = lerp(she ? 0.0 : 0.03, she ? 0.2 : 0.17, run);
  // Hers hang closer in front and further out behind, and when she runs the elbows stay high.
  set(to, s * (lerp(she ? 0.262 : 0.286, she ? 0.232 : 0.275, run) - (she ? k * 0.035 : 0)), 0.61 + bend + Math.max(0, k) * lerp(she ? 0.05 : 0.07, 0.17, run) + Math.max(0, -k) * 0.03, 0.08 + k * lerp(she ? 0.2 : 0.17, 0.23, run));
}

const board: Boarding = { f: 0, l: 0, face: 0, up: 0 };
/** Writes a place in the frame of the cart (forwards, left, up) as seen by the golfer on his way into the seat. */
function fromCart(q: number, to: number[], f: number, l: number, h: number): void {
  const b = boarding(q, board);
  const c = Math.cos(b.face);
  const s = Math.sin(b.face);
  to[0] = -s * (f - b.f) + c * (l - b.l);
  to[1] = h - b.up;
  to[2] = c * (f - b.f) + s * (l - b.l);
}

/** Hands on the rim of the helm, they go round with it. */
function onHelm(q: number, to: V, steer: number, side: number): void {
  const a = clamp(steer * 2.4, -0.9, 0.9) + (side > 0 ? 0.3 : Math.PI - 0.3);
  const w = Math.sin(a) * HELM.r;
  fromCart(q, to, HELM.at[0] + Math.sin(Math.PI / 2 - HELM.lean) * w, -HELM.at[2] + Math.cos(a) * HELM.r, HELM.at[1] + Math.cos(Math.PI / 2 - HELM.lean) * w);
}

/** Feet on the floor of the cart: forwards from the seat, to the left of it. */
const FEET: Record<Body, [number, number][]> = { man: [[0.38, 0.11], [0.4, -0.1]], woman: [[0.4, 0.05], [0.37, -0.06]] };

function ridePose(t: number, speed: number, steer = 0, push = 0): Pose {
  const p = upright();
  const bump = (Math.sin(t * 19) + 0.6 * Math.sin(t * 31)) * 0.004 * Math.min(1, speed / 6);
  set(p.hips, 0, 0.415 + bump, -0.02);
  set(p.chest, 0.05 + push * 0.12, steer * 0.25, -steer * 0.22);
  // Looks where the way goes, now and then to the side.
  const glance = smoothstep((Math.sin(t * 0.9) - 0.72) / 0.16) * Math.min(1, speed / 6);
  set(p.head, 0.03 + push * 0.06, steer * 0.8 + glance * 0.7, -steer * 0.14);
  const [l, r] = FEET[body];
  set(p.footL, l[1], A, l[0], she ? 0.02 : 0.12, -0.04);
  set(p.footR, r[1], A + (she ? 0 : 0.02), r[0], she ? 0.1 : -0.12, she ? -0.04 : -0.16);
  onHelm(1, p.handL, steer, 1);
  onHelm(1, p.handR, steer, -1);
  same(p.grip, p.handR);
  set(p.brow, 0.4, 0.12);
  set(p.mouth, 0.4, 0.7, 0);
  return p;
}

/** Where the feet are on the ground, on the way and in the cart, and where the hands hang before they reach for something. */
const GROUND: V[] = [[DOOR[0] + 0.1, DOOR[1], A], [DOOR[0] - 0.1, DOOR[1], A]];
const SILL: V = [SEAT[0] + 0.33, 0.44, FLOOR + A];
const inside = (who: Body) => FEET[who].map(([f, l]): V => [SEAT[0] + f, SEAT[1] + l, FLOOR + A]);
const INSIDE: Record<Body, V[]> = { man: inside("man"), woman: inside("woman") };
const LEFT: V = [0.27, 0.62, 0.08];
const RIGHT: V = [-0.27, 0.62, 0.08];

/** Into the cart: the left foot goes up first, the body follows and turns, then he sits down. Backwards to get out. */
function climbPose(q: number, len: number): Pose {
  const { face } = boarding(q, board);
  const p = upright(len);
  const sit = smoothstep((q - 0.56) / 0.44);
  const effort = Math.sin(Math.PI * clamp((q - 0.08) / 0.8, 0, 1));
  // He bends forwards, she pulls herself up on the post of the roof and stays upright.
  set(p.hips, 0.02 * effort, lerp(0.605, 0.415, sit) - (she ? 0.045 : 0.075) * effort, lerp(-0.02, she ? -0.015 : -0.05, effort));
  set(p.chest, 0.05 + (she ? 0.1 : 0.34) * effort, (she ? 0.28 : 0.1) * effort, she ? -0.07 * effort : 0);
  set(p.head, (she ? 0.02 : 0.16) * effort, (she ? 0.35 : 0.15) * effort, 0);
  if (q < 0.55) climbStep(q, face, p.footL, GROUND[0], SILL, (q - 0.02) / 0.3, 0.12, -0.7);
  else {
    climbStep(q, face, p.footL, SILL, INSIDE[body][0], (q - 0.55) / 0.35, 0.03, 0.12);
    p.footL[3] = lerp(-0.7, 0.12, smoothstep((q - 0.55) / 0.35)) - face;
  }
  climbStep(q, face, p.footR, GROUND[1], INSIDE[body][1], (q - 0.38) / 0.42, she ? 0.23 : 0.17, -0.12);
  // One hand reaches for the helm, the other one for the arm rest.
  const rest = smoothstep(q / 0.22);
  onHelm(q, p.handL, 0, 1);
  if (she) {
    const post = vec(p.handR);
    fromCart(q, p.handR, 0.36, 0.545, 1.62);
    mixed(p.handL, p.handR, p.handL, smoothstep((q - 0.52) / 0.3));
    put(p.handR, post);
  }
  mixed(p.handL, LEFT, p.handL, rest);
  fromCart(q, p.handR, -0.45, 0.575, 1.04);
  mixed(p.handR, RIGHT, p.handR, rest * (1 - smoothstep((q - 0.5) / 0.2)) + 0.0001);
  mixed(p.handR, p.handR, ridePose(0, 0).handR, smoothstep((q - 0.55) / 0.35));
  same(p.grip, p.handR);
  set(p.brow, 0.3, 0.05);
  return p;
}
/** A foot along an arc between two places, both given on the cart. */
function climbStep(q: number, face: number, to: Pose["footL"], a: V, b: V, k: number, high: number, turn: number): void {
  const e = smoothstep(k);
  fromCart(q, to, lerp(a[0], b[0], e), lerp(a[1], b[1], e), lerp(a[2], b[2], Math.min(1, e * 1.25)) + Math.sin(Math.PI * clamp(k, 0, 1)) * high);
  to[3] = turn * e - Math.PI / 2 * (1 - e) - face;
  to[4] = Math.sin(Math.PI * clamp(k, 0, 1)) * 0.35;
}
const mixed = (out: V, a: V, b: V, k: number): void => set(out, lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));

/** The left hand on the edge of the bag, the right one on a club that is still inside and on one that is out of it. */
const EDGE: V = [0.17, 1.12, 0.5];
const IN: V = [-0.12, 1.2, 0.53];
const OUT: V = [-0.16, 1.45, 0.47];

/** At the bag. `k` runs from the hand on a club to the club over the shoulder. */
function bagPose(k: number, len: number, t: number): Pose {
  const p = upright(len);
  const reach = smoothstep(k / 0.3);
  const pull = smoothstep((k - 0.3) / 0.28);
  const over = smoothstep((k - 0.52) / 0.42);
  const lean = reach * (1 - over);
  set(p.hips, 0, 0.612 - lean * 0.012, lean * 0.03);
  set(p.chest, 0.03 + lean * 0.22, lean * 0.22, 0);
  set(p.head, lerp(0, -0.16, lean) + Math.sin(t * 2) * 0.02, -lean * 0.12, 0);
  mixed(p.handL, p.handL, EDGE, lean);
  const up = carry(upright(len));
  // Clubs stand in the bag upside down. The hand takes one below its head, pulls and lets the shaft slide through.
  mixed(p.grip, IN, OUT, pull);
  mixed(p.handR, p.handR, p.grip, reach);
  mixed(p.handR, p.handR, up.handR, over);
  const slide = lerp(0.86 * len, she ? HELD : -TOP, smoothstep((k - 0.4) / 0.45));
  const dir = v3(0, 1, 0.12).normalize().lerp(vec(up.dir).normalize(), over).normalize();
  put(p.dir, dir);
  put(p.grip, vec(p.handR).addScaledVector(dir, -slide));
  mixed(p.square, p.square, up.square, over);
  set(p.brow, 0.3, 0.05);
  return p;
}
/** Clubs in the hand appear and disappear while the hand is inside the bag. */
const TAKEN = 0.3;

// ---- headcovers --------------------------------------------------------------

/** The same for a club under a cover, as a share of the whole move. */
const LIFTED = 0.13;
/** From the head of the club to the right hand, and how far a cover is pulled along the shaft to come off. */
const BELOW = 0.3;
const PULLED = 0.28;
/** The club is held across the chest while the cover comes off. The animal looks the golfer in the face, and a little back to the camera. */
const HOLD: V = [-0.17, 0.84, 0.34];
const ACROSS = new THREE.Vector3(0.6, 0.76, 0.24).normalize();
const FACING = new THREE.Vector3(-0.5, 0, -0.85);
/** From the left hand to the cover it holds by the neck, against the way the cover stands. */
const BY_NECK = { up: 0.1, side: 0.062 };
const leftOf = (dir: THREE.Vector3) => v3(1, 0, 0).addScaledVector(dir, -dir.x).normalize();

/** The clubs in the bag and the place for a cover without a club, as seen by the golfer who stands there. */
const seenAtBag = (m: THREE.Matrix4) => {
  const e = AT_BAG.clone().multiply(m).elements;
  return { at: new THREE.Vector3(e[12], e[13], e[14]), up: new THREE.Vector3(e[4], e[5], e[6]).normalize() };
};
const SEEN = Object.fromEntries(Object.entries(SLOTS).map(([club, m]) => [club, seenAtBag(m)])) as Record<CappedClub, ReturnType<typeof seenAtBag>>;
const EDGE_OF_BAG = seenAtBag(REST);

/**
 * How far a cover has come off. `out`: from the club in the bag to the club in the hands, `off`: metres along the shaft,
 * `held`: from the club to the left hand, `laid`: from the hand to its place at the bag.
 */
export type Uncovering = { out: number; off: number; held: number; laid: number };
const loose: Uncovering = { out: 0, off: 0, held: 0, laid: 0 };
/** Runs from 0, the club stands in the bag, to 1, the golfer has it over his shoulder. Backwards when he puts it back. */
const atBag = (g: GolferState) => clamp(g.act === "draw" ? g.t / (DRAW_CAPPED - 0.08) : 1 - g.t / (STOW_CAPPED - 0.08), 0, 1);
const pulled = (k: number) => PULLED * smoothstep((k - 0.38) / 0.12);
/** The cover of the club the golfer has to do with. Always written into the same place. */
export function uncovering(g: GolferState): Uncovering {
  if (g.act === "draw" || g.act === "stow") {
    const k = atBag(g);
    loose.out = smoothstep((k - LIFTED) / 0.23);
    loose.off = pulled(k);
    loose.held = smoothstep((k - 0.44) / 0.06);
    loose.laid = smoothstep((k - 0.5) / 0.2);
  } else {
    const t = g.act === "unveil" ? g.t : 0;
    loose.out = 1;
    loose.off = PULLED * smoothstep((t - 0.24) / 0.14);
    loose.held = smoothstep((t - 0.32) / 0.06);
    loose.laid = 0;
  }
  return loose;
}

/** Whether the golfer has his club in his hands. If not it is in the bag. */
export function inHand(g: GolferState): boolean {
  if (g.armed === false) return false;
  if (g.capped && (g.act === "draw" || g.act === "stow")) return atBag(g) > LIFTED;
  return !(g.act === "draw" && g.t < TAKEN * 0.95) && !(g.act === "stow" && g.t > (1 - TAKEN) * 0.78);
}

/** The left hand has the cover by its neck. `tip` is the end of the shaft, `dir` leads there from the hands. */
const byNeck = (tip: THREE.Vector3, dir: THREE.Vector3, off: number) => like(tip).addScaledVector(dir, off - BY_NECK.up).addScaledVector(leftOf(dir), BY_NECK.side);

/** At the bag with a club under a cover: takes it out, pulls the cover off, leaves that at the edge of the bag and shoulders the club. */
function cappedPose(k: number, len: number, club: CappedClub): Pose {
  const p = upright(len);
  const { at, up } = SEEN[club];
  const reach = smoothstep(k / LIFTED);
  const out = smoothstep((k - LIFTED) / 0.23);
  const laid = smoothstep((k - 0.5) / 0.2);
  const back = smoothstep((k - 0.7) / 0.16);
  const over = smoothstep((k - 0.66) / 0.3);
  // The right shoulder goes first to get the club, the left one to leave the cover.
  const [right, left] = [reach * (1 - out), laid * (1 - back)];
  set(p.hips, 0, 0.612 + 0.012 * (right + left), 0.05 * (right + left));
  set(p.chest, 0.03 + 0.26 * (right + left), 0.34 * right - 0.34 * left, 0);
  const across = smoothstep((k - 0.2) / 0.16) * (1 - smoothstep((k - 0.5) / 0.12));
  set(p.head, 0.24 * across - 0.14 * (right + left), 0.12 * across - 0.1 * right + 0.06 * left, 0);
  const hold = vec(HOLD).addScaledVector(ACROSS, BELOW);
  const tip = like(at).lerp(hold, out);
  tip.y += 0.16 * Math.sin(Math.PI * out);
  const dir = like(up).lerp(ACROSS, out).normalize();
  const free = vec(p.handR);
  put(p.handR, like(tip).addScaledVector(dir, -BELOW));
  mixed(p.handR, [free.x, free.y, free.z], p.handR, reach);
  const end = carry(upright(len));
  mixed(p.handR, p.handR, end.handR, over);
  dir.lerp(vec(end.dir).normalize(), over).normalize();
  put(p.dir, dir);
  if (over > 0) put(p.grip, vec(p.handR).addScaledVector(dir, -lerp(len - BELOW, she ? HELD : -TOP, smoothstep((k - 0.62) / 0.34))));
  else put(p.grip, like(tip).addScaledVector(dir, -len));
  mixed(p.square, p.square, end.square, over);

  const hand = vec(p.handL).lerp(byNeck(tip, over > 0 ? ACROSS : dir, pulled(k)), smoothstep((k - 0.22) / 0.15));
  hand.lerp(byNeck(EDGE_OF_BAG.at, EDGE_OF_BAG.up, 0), laid);
  hand.y += 0.07 * Math.sin(Math.PI * laid);
  put(p.handL, hand.lerp(vec(p.handL), back));
  set(p.brow, 0.4, 0.05);
  set(p.mouth, 1, 0.25 * across, 0);
  return p;
}
/** At the ball with a club that still has its cover on: pulls it off and tosses it over to the bag. `aside` is the way to the cart, to the left of where he looks. */
function unveilPose(t: number, len: number, aside: number): Pose {
  const p = upright(len);
  const way = clamp(aside, -2.3, 2.3);
  const [windup, toss] = [smoothstep((t - 0.34) / 0.12), smoothstep((t - 0.45) / 0.15)];
  const turned = 0.3 * windup + 0.7 * toss;
  set(p.hips, 0, 0.6 - 0.015 * windup + 0.02 * toss, 0);
  set(p.hipYaw, way * 0.12 * turned);
  set(p.chest, 0.06 - 0.04 * toss, clamp(way * 0.42, -0.85, 0.85) * turned, 0);
  set(p.head, 0.26 * (1 - windup), 0.12 * (1 - windup) + clamp(way * 0.75, -1.3, 1.3) * windup, 0);
  const tip = vec(HOLD).addScaledVector(ACROSS, BELOW);
  same(p.handR, HOLD);
  put(p.dir, ACROSS);
  put(p.grip, like(tip).addScaledVector(ACROSS, -len));
  const hand = vec(p.handL).lerp(byNeck(tip, ACROSS, PULLED * smoothstep((t - 0.24) / 0.14)), smoothstep((t - 0.03) / 0.17));
  hand.lerp(v3(0.17 - Math.sin(way) * 0.1, 0.98, 0.3), windup);
  hand.lerp(v3(0.12 + Math.sin(way) * 0.42, 1.36, 0.06 + Math.cos(way) * 0.42), toss);
  put(p.handL, hand);
  set(p.brow, 0.5, 0.08);
  set(p.mouth, 0.8, 0.5 * toss, 0);
  return p;
}
/** Where a cover is, as seen by the golfer: on the club, whose end is at `tip`, or in the left hand once it has come off. */
export function coverAt(tip: THREE.Vector3, dir: THREE.Vector3, hand: THREE.Vector3, { off, held }: Uncovering, at: THREE.Vector3, turn: THREE.Quaternion): void {
  vector.again();
  quaternion.again();
  ay.copy(dir).lerp(ACROSS, held).normalize();
  az.copy(FACING).addScaledVector(ay, -ay.dot(FACING)).normalize();
  turn.setFromRotationMatrix(basis.makeBasis(ax.crossVectors(ay, az), ay, az));
  at.copy(tip).addScaledVector(ay, off).lerp(like(hand).addScaledVector(ay, BY_NECK.up).addScaledVector(leftOf(ay), -BY_NECK.side), held);
}

/** Joy after an ace or an eagle: two star jumps, a jump with a full turn, two fist pumps. Then all over again. */
const JOY = { star: 0.72, turn: 0.95, pump: 0.95 };
const JOY_LOOP = 2 * JOY.star + JOY.turn + JOY.pump;
const joyAt = (t: number) => t % JOY_LOOP;
/** Beats of a dance in a second, and those in which she turns on her toes: every other pair of bars. */
const TEMPO = 2.3;
const PIROUETTE = { from: 8, beats: 3.4 };
const pirouette = (t: number) => (((t * TEMPO) % 16) - PIROUETTE.from) / PIROUETTE.beats;
/** Turn of the whole body: during the jump in the middle of a triumph, and in her dance. */
export function twirl(g: GolferState, who: Body): number {
  const dances = g.act === "dance" && who === "woman" && g.mood >= 0;
  if (g.act !== "triumph" && !dances) return 0;
  const k = dances ? pirouette(g.t) : (joyAt(g.t) - 2 * JOY.star) / JOY.turn;
  return k > 0 && k < 1 ? 2 * Math.PI * smoothstep((k - 0.12) / 0.7) : 0;
}

/** Length of every club in the hands of each of them, and how far its shaft leans while the sole lies flat. */
const lengths = (who: Body) => {
  turnTo(who);
  return Object.fromEntries(CLUBS.map(({ id }) => {
    const { len, lie } = swingPose(id, 0, 0, 0);
    return [id, { len: len[0], lie: lie[0] }];
  })) as Record<ClubId, { len: number; lie: number }>;
};
const LEN: Record<Body, Record<ClubId, { len: number; lie: number }>> = { woman: lengths("woman"), man: lengths("man") };

/** The free hand waves, or she jumps with her heels in the air when it was a great one. */
function herJoy(p: Pose, t: number, great: boolean): Pose {
  if (!great) {
    cane(p, -0.27, 0.61, 0.12);
    const wave = Math.sin(t * 11);
    set(p.handL, 0.34 + wave * 0.07, 1.34 - Math.abs(wave) * 0.02, 0.16);
    p.hips[0] = 0.03;
    p.hips[1] += Math.abs(Math.sin(t * 5.5)) * 0.018 - 0.012;
    set(p.chest, 0, 0.1, -0.05);
    set(p.head, -0.05, 0.25, -0.1);
    set(p.mouth, 0.3, 0.85, 0);
    set(p.brow, 0.8, 0.1);
    return p;
  }
  const beat = Math.min(t, 1.35) * 5.8;
  const hop = Math.abs(Math.sin(beat)) * smoothstep(t * 6);
  // First one leg goes up behind her, then the other one.
  const left = Math.floor(beat / Math.PI) % 2 === 0;
  const kick = (to: Pose["footL"], s: number, k: number) => set(to, s * 0.085, A + hop * (0.2 + 0.2 * k), -hop * (0.05 + 0.24 * k), s * 0.15, hop * (0.5 + 0.8 * k));
  p.hips[1] += hop * 0.22 - 0.015;
  kick(p.footL, 1, left ? 1 : 0);
  kick(p.footR, -1, left ? 0 : 1);
  set(p.chest, -0.06 * hop, 0, left ? 0.07 : -0.07);
  set(p.handL, 0.4, 1.36 + hop * 0.24, 0.1);
  set(p.handR, -0.37, 1.34 + hop * 0.24, 0.12);
  set(p.dir, -0.4, 0.9, 0.1);
  grasp(p);
  set(p.head, -0.18, 0.1, left ? -0.1 : 0.1);
  set(p.mouth, 0, 1, 0);
  set(p.brow, 1, 0.3);
  return p;
}

/** On the toes of one foot with the other one at the knee and both arms in a wide circle above the head. `k` runs from 0 to 1. */
function onToes(p: Pose, k: number): void {
  const up = smoothstep(k / 0.18) * smoothstep((1 - k) / 0.18);
  p.hips[1] += up * 0.055;
  p.hips[0] += up * 0.02;
  set(p.footL, 0.085 - up * 0.055, A + up * 0.075, 0, 0.25, up * 0.85);
  set(p.footR, -0.09 + up * 0.075, A + up * 0.29, up * 0.1, -0.25 - up * 0.7, up * 0.9);
  set(p.handL, lerp(0.36, 0.3, up), lerp(1.15, 1.44, up), 0.1);
  set(p.handR, lerp(-0.36, -0.3, up), lerp(1.15, 1.44, up), 0.1);
  put(p.dir, v3(-0.25, 0.95, 0.05).normalize());
  grasp(p);
  set(p.head, -0.12 * up, 0, 0);
}

/** Two bars: steps from side to side with the arms swinging along, then a pirouette and hands that sway above the head. */
function herDance(p: Pose, t: number, side: number): Pose {
  set(p.mouth, 0.2, 0.9, 0);
  set(p.brow, 0.9, 0.2);
  const k = pirouette(t);
  if (k > 0 && k < 1) {
    onToes(p, k);
    return p;
  }
  const high = k >= 1 ? 1 : 0;
  set(p.hips, side * 0.085, 0.595 + Math.abs(side) * 0.012, 0);
  set(p.hipYaw, side * 0.34);
  set(p.chest, -0.02, -side * 0.24, -side * 0.12);
  set(p.head, -0.06, side * 0.1, side * 0.14);
  set(p.footL, 0.1 + Math.max(0, side) * 0.03, A + Math.max(0, -side) * 0.045, Math.max(0, -side) * 0.05, 0.25, Math.max(0, -side) * 0.6);
  set(p.footR, -0.1 - Math.max(0, -side) * 0.03, A + Math.max(0, side) * 0.045, Math.max(0, side) * 0.05, -0.25, Math.max(0, side) * 0.6);
  set(p.handL, 0.36 + side * 0.08, lerp(0.92 + side * 0.24, 1.42, high), 0.2 - 0.08 * high);
  set(p.handR, -0.36 + side * 0.08, lerp(0.98 - side * 0.24, 1.42, high), 0.2 - 0.08 * high);
  put(p.dir, v3(-0.35 - side * 0.3, 0.9, 0.1).normalize());
  grasp(p);
  return p;
}

/** Two jumps with the heels high behind her, a pirouette, then both arms wave to everybody. */
function herTriumph(p: Pose, t: number): Pose {
  const stars = 2 * JOY.star;
  if (t < stars) {
    const k = (t % JOY.star) / JOY.star;
    const air = Math.sin(Math.PI * clamp((k - 0.16) / 0.68, 0, 1));
    const crouch = Math.max(0, 1 - Math.abs(k - (k < 0.5 ? 0.06 : 0.94)) / 0.12) * 0.09;
    const up = air * 0.4;
    set(p.hips, 0, 0.6 - crouch + up, 0);
    set(p.chest, crouch * 1.6 - 0.16 * air, 0, 0);
    set(p.head, -0.22 * air, 0, 0);
    set(p.footL, 0.085, A + up * 1.25, -0.27 * air, 0.12, 1.25 * air);
    set(p.footR, -0.085, A + up * 1.05, -0.2 * air, -0.12, 1.05 * air);
    set(p.handL, 0.36 + 0.06 * air, 1.05 + 0.38 * air + up - crouch, 0.08);
    set(p.handR, -0.36 - 0.06 * air, 1.05 + 0.38 * air + up - crouch, 0.08);
    put(p.dir, v3(-0.45, 0.88, 0.05).normalize());
    grasp(p);
    return p;
  }
  if (t < stars + JOY.turn) {
    onToes(p, (t - stars) / JOY.turn);
    return p;
  }
  const wave = Math.sin(((t - stars - JOY.turn) / JOY.pump) * Math.PI * 4);
  set(p.hips, wave * 0.05, 0.598, 0);
  set(p.hipYaw, wave * 0.18);
  set(p.chest, -0.05, 0, -wave * 0.08);
  set(p.head, -0.12, 0, wave * 0.1);
  set(p.handL, 0.35 + wave * 0.1, 1.42, 0.12);
  set(p.handR, -0.35 + wave * 0.1, 1.42, 0.12);
  put(p.dir, v3(-0.25 + wave * 0.25, 0.92, 0.05).normalize());
  grasp(p);
  return p;
}

/** The pose the golfer is heading for. The caller smooths the way there. */
export function poseOf(g: GolferState, now: number, ride: { steer: number; push: number; aside?: number }, rise = 0, who: Body = "man"): Pose {
  turnTo(who);
  vector.again();
  quaternion.again();
  pose.again();
  const kind = gripOf(g.club);
  const { len, lie } = LEN[body][g.club];
  leaning = lie;
  switch (g.act) {
    case "address": {
      const s = SWING[body][kind];
      const top = g.back > 0 ? topOf(kind, g.back) : 0;
      // A waggle now and then, and a look at the target.
      const beat = now % WAGGLE.every;
      const waggle = g.back > 0 ? 0 : Math.sin(now * (she ? 3.4 : 5)) * (she ? 0.1 : 0.07) * smoothstep((beat - 0.4) / 0.4) * smoothstep((2.4 - beat) / 0.5);
      const p = swingPose(g.club, -s.arm * top + waggle * 0.25, -s.club * top + waggle, 0, rise);
      if (!g.back) {
        const look = smoothstep((beat - 2.8) / 0.35) * smoothstep((4.5 - beat) / 0.35);
        set(p.head, lerp(0.62, 0.05, look), look * 1.25, 0);
        p.hips[1] += Math.sin(now * 2.4) * 0.006;
        // She shifts her weight from one foot to the other until she stands well.
        if (she) p.hipYaw[0] += Math.sin(now * 3.4) * 0.08 * smoothstep((beat - 0.4) / 0.4) * smoothstep((2.4 - beat) / 0.5);
      } else set(p.brow, -0.1, -0.35);
      return p;
    }
    case "swing":
      return swingAt(g.club, g.back, g.t, rise);
    case "watch": {
      const p = cane(upright(len), -0.27, 0.6, 0.12);
      set(p.hipYaw, 0.9);
      set(p.chest, 0, 1.15, 0);
      set(p.head, -0.08, 1.4, 0);
      set(p.footL, 0.13, A, 0.02, 1.2, 0);
      set(p.footR, -0.12, A, -0.02, 0.7, 0);
      // Hand above the eyes.
      set(p.handL, 0.33, 1.38, 0.2);
      set(p.handR, -0.18, 0.62, 0.24);
      grasp(p);
      set(p.brow, 0.1, -0.05);
      set(p.mouth, 0.6, 0, 0);
      return p;
    }
    case "walk":
      return walkPose(g.t, g.speed, g.armed !== false, len);
    case "ride":
      return ridePose(g.t, g.speed, ride.steer, ride.push);
    case "climb":
      return climbPose(g.board ?? 0, len);
    case "draw":
      return g.capped && isCapped(g.club) ? cappedPose(atBag(g), len, g.club) : bagPose(g.t / 0.95, len, g.t);
    case "stow":
      return g.capped && isCapped(g.club) ? cappedPose(atBag(g), len, g.club) : bagPose(1 - g.t / 0.78, len, g.t);
    case "unveil":
      return unveilPose(g.t, len, ride.aside ?? 0);
    case "cheer": {
      const p = upright(len);
      if (she) return herJoy(p, g.t, g.mood === 2);
      if (g.mood === 2) {
        const hop = Math.abs(Math.sin(Math.min(g.t, 1.35) * 5.8)) * smoothstep(g.t * 6);
        p.hips[1] += hop * 0.24 - 0.02;
        set(p.footL, 0.13, A + hop * 0.26, -hop * 0.1, 0.3, hop * 0.6);
        set(p.footR, -0.13, A + hop * 0.22, -hop * 0.05, -0.3, hop * 0.5);
        set(p.handL, 0.33, 1.42 + hop * 0.24, 0.1);
        set(p.handR, -0.3, 1.4 + hop * 0.24, 0.12);
        set(p.dir, -0.35, 0.92, 0.1);
        grasp(p);
        set(p.head, -0.2, 0.15, 0.08);
        set(p.mouth, 0, 1, 0);
        set(p.brow, 1, 0.3);
      } else {
        // Fist pump.
        const pump = Math.sin(clamp(g.t * 9, 0, 9.4));
        cane(p, -0.3, 0.62, 0.12);
        set(p.handL, 0.2, 0.96 + pump * 0.12, 0.3);
        p.hips[1] -= Math.max(0, -pump) * 0.035;
        set(p.head, 0.06, 0.3, 0.05);
        set(p.mouth, 0.3, 0.8, 0);
        set(p.brow, 0.7, 0.05);
      }
      return p;
    }
    case "sad": {
      const p = cane(upright(len), -0.29, 0.58, 0.14);
      p.hips[1] = 0.6;
      set(p.chest, 0.24, 0, 0);
      set(p.head, 0.42, Math.sin(g.t * 6.5) * 0.24, 0);
      set(p.handL, 0.1, 1.06, 0.4);
      set(p.mouth, 0, 0, 1);
      set(p.brow, 0.25, 0.75);
      set(p.eyes, 0.55);
      return p;
    }
    case "shrug": {
      const p = cane(upright(len), -0.3, 0.6, 0.14);
      set(p.handL, 0.36, 0.8, 0.2);
      set(p.head, 0.05, 0, 0.16);
      set(p.mouth, 0.2, 0, 0.5);
      set(p.brow, 0.8, 0.3);
      return p;
    }
    case "dance": {
      // Two bars: swinging hips with the club in the air, then a hop with both fists up.
      const beat = g.t * TEMPO;
      const side = Math.sin(beat * Math.PI);
      const p = upright(len);
      if (g.mood < 0) {
        cane(p, -0.3, 0.62, 0.14);
        set(p.handL, 0.3, 1.18 + Math.sin(g.t * 6) * 0.03, 0.18);
        set(p.head, 0.02, Math.sin(g.t * 0.8) * 0.2, 0.05);
        return p;
      }
      if (she) return herDance(p, g.t, side);
      const hop = Math.floor(beat / 8) % 2 ? Math.abs(Math.sin(beat * Math.PI * 0.5)) : 0;
      set(p.hips, side * 0.055, 0.59 + hop * 0.17 + Math.abs(side) * 0.015, 0);
      set(p.hipYaw, side * 0.22);
      set(p.chest, 0, -side * 0.16, -side * 0.09);
      set(p.head, -0.1, side * 0.12, side * 0.1);
      set(p.footL, 0.15, A + hop * 0.17 + Math.max(0, -side) * 0.05, 0, 0.35, Math.max(0, -side) * 0.4);
      set(p.footR, -0.15, A + hop * 0.17 + Math.max(0, side) * 0.05, 0, -0.35, Math.max(0, side) * 0.4);
      set(p.handL, 0.34, 1.3 + side * 0.13 + hop * 0.2, 0.14);
      set(p.handR, -0.34, 1.34 - side * 0.13 + hop * 0.2, 0.14);
      put(p.dir, v3(-0.3 - side * 0.35, 0.9, 0.05).normalize());
      grasp(p);
      set(p.mouth, 0.2, 0.9, 0);
      set(p.brow, 0.9, 0.2);
      return p;
    }
    case "triumph": {
      const t = joyAt(g.t);
      const p = upright(len);
      set(p.mouth, 0, 1, 0);
      set(p.brow, 1, 0.25);
      const stars = 2 * JOY.star;
      if (she) return herTriumph(p, t);
      if (t < stars + JOY.turn) {
        const star = t < stars;
        const k = star ? (t % JOY.star) / JOY.star : (t - stars) / JOY.turn;
        // Knees first, then up.
        const air = Math.sin(Math.PI * clamp((k - 0.16) / 0.68, 0, 1));
        const crouch = Math.max(0, 1 - Math.abs(k - (k < 0.5 ? 0.06 : 0.94)) / 0.12) * 0.1;
        const up = air * (star ? 0.36 : 0.46);
        const wide = star ? air : 0;
        set(p.hips, 0, 0.6 - crouch + up, 0);
        set(p.chest, crouch * 2 - 0.05 * air, 0, 0);
        set(p.head, -0.25 * air, 0, 0);
        set(p.footL, 0.13 + 0.22 * wide, A + up * (star ? 0.92 : 1.12), star ? 0 : -0.12 * air, 0.3 + 0.3 * wide, 0.5 * air);
        set(p.footR, -0.13 - 0.22 * wide, A + up * (star ? 0.92 : 1.12), star ? 0 : -0.16 * air, -0.3 - 0.3 * wide, 0.5 * air);
        set(p.handL, 0.32 + 0.14 * wide, 1.08 + 0.34 * air + up - crouch, 0.1);
        set(p.handR, -0.32 - 0.14 * wide, 1.08 + 0.34 * air + up - crouch, 0.1);
        put(p.dir, v3(-0.2 - 0.5 * wide, 0.9, 0.05).normalize());
        grasp(p);
        return p;
      }
      const beat = Math.sin(((t - stars - JOY.turn) / JOY.pump) * Math.PI * 4);
      set(p.hips, 0, 0.54 - Math.max(0, -beat) * 0.05, -0.05);
      set(p.chest, 0.3 + beat * 0.06, 0.2, 0);
      set(p.head, -0.2, 0, 0.05);
      set(p.footL, 0.2, A, 0.08, 0.35, 0);
      set(p.footR, -0.2, A, -0.06, -0.35, 0);
      set(p.handL, 0.22, 1.02 + beat * 0.16, 0.34);
      set(p.handR, -0.33, 1.34, 0.08);
      set(p.dir, -0.35, 0.92, 0.1);
      grasp(p);
      return p;
    }
    default: {
      const p = cane(upright(len), -0.29, 0.62, 0.14);
      p.hips[0] = Math.sin(now * 0.7) * 0.015;
      set(p.head, 0, Math.sin(now * 0.45) * 0.35, 0);
      set(p.handL, 0.272, 0.66, -0.02);
      if (she) {
        // One hand on the hip and the weight on one leg.
        p.hips[0] += 0.028;
        p.hips[1] += Math.sin(now * 1.9) * 0.004;
        set(p.hipYaw, -0.12);
        set(p.chest, 0.0, 0.08, 0.045 + Math.sin(now * 0.7) * 0.01);
        set(p.head, 0, Math.sin(now * 0.45) * 0.35, -0.05 + Math.sin(now * 0.6) * 0.05);
        set(p.handL, 0.288, 0.665, 0.03);
        set(p.footL, 0.075, A, -0.01, 0.15, 0);
        set(p.footR, -0.12, A, 0.07, -0.4, 0);
      }
      return p;
    }
  }
}

// ---- bones ------------------------------------------------------------------

const DOWNWARDS = new THREE.Vector3();
const STILL = new THREE.Quaternion();
/** Turn of an empty fist on its forearm: the knuckles look down the arm, the thumb lies in front. */
export const LOOSE = new THREE.Quaternion().setFromAxisAngle(X, 0.9);
const basis = new THREE.Matrix4();
const [ax, ay, az] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/** Points −y of a bone along `dir`, its x axis as close to `side` as possible. */
function aim(bone: THREE.Bone, at: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3): void {
  ay.copy(dir).normalize().negate();
  ax.copy(side).addScaledVector(ay, -side.dot(ay));
  if (ax.lengthSq() < 1e-6) ax.set(1, 0, 0).addScaledVector(ay, -ay.x);
  ax.normalize();
  az.crossVectors(ax, ay);
  bone.position.copy(at);
  bone.quaternion.setFromRotationMatrix(basis.makeBasis(ax, ay, az));
}

/** Two bones from `root` towards `goal`, bent to the side of `pole`. Returns the place the end really reaches. */
function limb(upper: THREE.Bone, lower: THREE.Bone, root: THREE.Vector3, goal: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
  const dir = like(goal).sub(root);
  const len = clamp(dir.length(), 0.08, (l1 + l2) * 0.998);
  dir.normalize();
  const along = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const bend = like(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const joint = like(root).addScaledVector(dir, along).addScaledVector(bend, out);
  const end = like(root).addScaledVector(dir, len);
  const side = vector().crossVectors(bend, dir);
  aim(upper, root, DOWNWARDS.subVectors(joint, root), side);
  aim(lower, joint, DOWNWARDS.subVectors(end, joint), side);
  return end;
}

/** Distance of a hand from the grip of the club. */
function gap(hand: THREE.Vector3, p: Pose): number {
  const d = vec(p.dir).normalize();
  const v = like(hand).sub(vec(p.grip));
  const along = clamp(v.dot(d), -0.08, p.len[0]);
  return v.addScaledVector(d, -along).length();
}

function pushOut(v: V, middle: THREE.Vector3, r: number): void {
  const off = vec(v).sub(middle);
  const d = off.length();
  if (d < r && d > 1e-4) put(v, off.multiplyScalar(r / d).add(middle));
}

/** Whether the right hand is on the club, from 0 to 1. */
const holding = (p: Pose) => smoothstep((0.16 - gap(vec(p.handR), p)) / 0.09);
/** The same for the left one next to it. Further up it only holds a cover, or passes by. */
const together = (p: Pose) => smoothstep((0.11 - gap(vec(p.handL), p)) / 0.05) * smoothstep((0.2 - vec(p.handL).distanceTo(vec(p.handR))) / 0.08);
const HELD_BY = ["handL", "handR", "grip"] as const;
/** Such a large head is easily in the way. Hands and the club go around it. */
function keepClear(p: Pose, middle: THREE.Vector3, armed: boolean): void {
  const r = 0.29 * SIZE.head;
  if (!armed) {
    pushOut(p.handL, middle, r);
    pushOut(p.handR, middle, r);
    return;
  }
  // The club and the hands that hold it go together, or it would slip out of their fingers.
  const both = together(p) > 0;
  const deep = both && vec(p.handL).distanceTo(middle) < vec(p.handR).distanceTo(middle) ? p.handL : p.handR;
  const shift = vec(deep).negate();
  pushOut(deep, middle, r);
  shift.add(vec(deep));
  for (const v of HELD_BY) if (p[v] !== deep && (both || v !== "handL")) put(p[v], vec(p[v]).add(shift));
  if (!both) pushOut(p.handL, middle, r);
  const grip = vec(p.grip);
  const dir = vec(p.dir).normalize();
  const along = clamp(like(middle).sub(grip).dot(dir), 0, p.len[0]);
  const off = like(grip).addScaledVector(dir, along).sub(middle);
  const d = off.length();
  if (along < 0.12 || d > r || d < 1e-4) return;
  const way = off.multiplyScalar(r / d).add(middle).sub(grip).normalize();
  // It turns in the right hand, and the left one stays on it.
  const at = vec(p.handR).sub(grip).dot(dir);
  if (both) put(p.handL, vec(p.handR).addScaledVector(way, vec(p.handL).sub(grip).dot(dir) - at));
  put(p.grip, vec(p.handR).addScaledVector(way, -at));
  put(p.dir, way);
}

const euler = (p: V, order: THREE.EulerOrder) => quaternion().setFromEuler(bent.set(p[0], p[1], p[2], order));
const MOUTHS = [{ n: "smile", y: 0.186, z: 0.245 }, { n: "laugh", y: 0.138, z: 0.238 }, { n: "frown", y: 0.09, z: 0.236 }] as const;

/** A place given in the frame of a bone at `at` that is turned by `q`. */
const on = (x: number, y: number, z: number, q: THREE.Quaternion, at: THREE.Vector3) => v3(x, y, z).applyQuaternion(q).add(at);
let moving: THREE.Bone[] = [];
/** One of the bones that `applyPose` is busy with. */
const bone = (n: (typeof BONES)[number]) => moving[B[n]];

/** `bare` is how much of the club head has come out of its cover. */
export function applyPose(bones: THREE.Bone[], p: Pose, club: ClubId, armed: boolean, blink: number, who: Body = "man", bare = 1): void {
  turnTo(who);
  vector.again();
  quaternion.again();
  moving = bones;
  const hips = vec(p.hips);
  const yaw = about(Y, p.hipYaw[0]);
  bone("hips").position.copy(hips);
  bone("hips").quaternion.copy(yaw).multiply(about(X, p.chest[0] * 0.45));

  const spine = euler(p.chest, "XYZ");
  const waist = v3(hips.x, hips.y + 0.03, hips.z);
  bone("chest").position.copy(waist);
  bone("chest").quaternion.copy(spine);

  const headAt = on(0, SIZE.neck, 0, spine, waist);
  const headTurn = euler(p.head, "YXZ");
  keepClear(p, on(0, 0.27 * SIZE.head, -0.01, headTurn, headAt), armed);
  bone("head").position.copy(headAt);
  bone("head").quaternion.copy(headTurn);
  const big = SIZE.head;
  bone("head").scale.setScalar(big);
  const open = Math.max(0.06, p.eyes[0] * blink);
  const eyes = bone("eyes");
  eyes.quaternion.copy(headTurn);
  eyes.scale.set(big, big * open, big);
  eyes.position.copy(on(0, 0.283 * big * (1 - open), 0, headTurn, headAt));
  for (let s = 1; s > -2; s -= 2) {
    const b = bone(s > 0 ? "browL" : "browR");
    b.position.copy(on(s * 0.096 * big, (0.362 + p.brow[0] * 0.018) * big, 0.236 * big, headTurn, headAt));
    b.quaternion.copy(headTurn).multiply(about(Z, -s * p.brow[1] * 0.5));
    b.scale.setScalar(big);
  }
  const widest = Math.max(p.mouth[0], p.mouth[1], p.mouth[2]);
  for (let i = 0; i < MOUTHS.length; i++) {
    const { n, y, z } = MOUTHS[i];
    const b = bone(n);
    // One mouth at a time, whatever the poses in between would like.
    const size = p.mouth[i] < 0.12 || p.mouth[i] < widest ? 0.0001 : Math.min(1, 0.35 + p.mouth[i]) * big;
    b.position.copy(on(0, y * big, z * big, headTurn, headAt));
    b.quaternion.copy(headTurn).multiply(about(X, 0.03));
    b.scale.setScalar(size);
  }

  const chestTurn = spine;
  const both = armed ? together(p) : 0;
  /** How far the right hand stays from its place, the left one goes with it. */
  const slip = v3(0, 0, 0);
  for (let s = -1; s < 2; s += 2) {
    const root = on(s * SIZE.shoulder, SIZE.chest, 0, chestTurn, waist);
    const pole = v3(s * 0.55, -0.75, -0.45).applyQuaternion(chestTurn);
    const goal = vec(s > 0 ? p.handL : p.handR);
    // A hand on the club is closed around it.
    const hold = !armed ? 0 : s > 0 ? both : holding(p);
    if (s > 0) goal.addScaledVector(slip, hold);
    const end = limb(bone(s > 0 ? "armL" : "armR"), bone(s > 0 ? "foreL" : "foreR"), root, goal, SIZE.upper, SIZE.lower + WRIST, pole);
    if (s < 0) slip.subVectors(end, goal);
    const hand = bone(s > 0 ? "handL" : "handR");
    hand.position.copy(end);
    const fore = bone(s > 0 ? "foreL" : "foreR").quaternion;
    hand.quaternion.copy(fore).multiply(LOOSE);
    if (hold > 0) {
      // Both hands together stay on the grip as they are, whatever the arms do. One alone goes by the club face and its forearm.
      const lateral = v3(1, 0, 0).applyQuaternion(fore);
      const face = vec(p.square).normalize();
      const side = like(face).multiplyScalar(face.dot(lateral)).addScaledVector(lateral, 0.35).lerp(face.negate(), both);
      const free = quaternion().copy(hand.quaternion);
      aim(hand, end, vec(p.dir).normalize(), side);
      // Not `slerpQuaternions` with itself: that forgets where it was to go before it starts.
      hand.quaternion.copy(free.slerp(hand.quaternion, hold));
    }
  }
  for (let s = 1; s > -2; s -= 2) {
    const f = s > 0 ? p.footL : p.footR;
    const root = on(s * SIZE.hip, -HIP_DROP, 0, yaw, hips);
    const pole = v3(Math.sin(f[3]) + s * 0.12, 0.15, Math.cos(f[3]));
    const end = limb(bone(s > 0 ? "thighL" : "thighR"), bone(s > 0 ? "shinL" : "shinR"), root, v3(f[0], f[1], f[2]), SIZE.thigh, SIZE.shin, pole);
    // Half of a skirt goes the way of its leg, a little less far and without turning around it. Its corners are given from the middle of the hips.
    const thigh = bone(s > 0 ? "thighL" : "thighR").quaternion;
    const hem = bone(s > 0 ? "hemL" : "hemR");
    const seat = bone("hips").quaternion;
    hem.quaternion.setFromUnitVectors(v3(0, -1, 0).applyQuaternion(seat), DOWNWARDS.set(0, -1, 0).applyQuaternion(thigh));
    const lag = 0.42 * Math.min(1, 0.6 / (hem.quaternion.angleTo(STILL) + 0.01));
    hem.quaternion.slerp(STILL, lag).multiply(seat);
    hem.position.copy(v3(-s * SIZE.hip, HIP_DROP, 0).applyQuaternion(hem.quaternion).add(root));
    const foot = bone(s > 0 ? "footL" : "footR");
    foot.position.copy(end);
    foot.quaternion.setFromEuler(bent.set(f[4], f[3], 0, "YXZ"));
  }

  // The club never leaves the right hand, even where the arm is a little too short. Its head stays where it belongs.
  const tip = vec(p.dir).normalize().multiplyScalar(p.len[0]).add(vec(p.grip));
  const grip = vec(p.grip).add(slip);
  if (armed) {
    // The shaft still goes through the middle of the fist, however far down that is.
    const fist = vec(p.handR).add(slip);
    const down = vec(p.handR).sub(vec(p.grip)).dot(vec(p.dir).normalize());
    const straight = like(fist).addScaledVector(like(tip).sub(fist).normalize(), -down);
    grip.lerp(straight, holding(p));
  }
  const dir = like(tip).sub(grip);
  const len = dir.length();
  dir.normalize();
  aim(bone("grip"), grip, dir, vec(p.square));
  const turn = bone("grip").quaternion;
  bone("shaft").position.copy(grip);
  bone("shaft").quaternion.copy(turn);
  const level = quaternion().copy(turn).multiply(about(X, p.lie[0]));
  const shown = armed ? 1 : 0.0001;
  bone("grip").scale.setScalar(shown);
  bone("shaft").scale.set(shown, shown * (len - SOCKET), shown);
  bone("hosel").position.copy(tip);
  bone("hosel").quaternion.copy(turn);
  bone("hosel").scale.setScalar(armed ? HEAD_SCALE : 0.0001);
  const head = headOf(club);
  // The blades of irons turn to their loft inside the neck.
  const loft = loftTurn(club);
  const large = HEAD_SCALE * sizeOf(club) * Math.max(0.0001, bare);
  const own = quaternion().copy(level).multiply(about(Z, loft));
  const at = v3(Math.sin(loft) * PIVOT, (1 - Math.cos(loft)) * PIVOT, 0).multiplyScalar(large).applyQuaternion(level).add(tip);
  for (const n of HEADS) {
    const b = bone(n);
    b.position.copy(at);
    b.quaternion.copy(own);
    b.scale.setScalar(armed && n === head ? large : 0.0001);
  }
}

/**
 * Poses of the golfer. A pose says where hips, hands, feet and the club are, inverse kinematics does the rest.
 * Frame: feet at the origin, y up, the golfer looks to +z and the target of a stroke lies to +x.
 */
import * as THREE from "three";
import { clamp, lerp, smoothstep } from "@/game/geom";
import { gripOf, STANCE, type GolferState, type Grip } from "@/game/trip";
import { B, BONES, SIZE } from "./body";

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
};
const KEYS = ["hips", "hipYaw", "chest", "head", "handL", "handR", "footL", "footR", "grip", "dir", "square", "len", "lie", "brow", "mouth", "eyes"] as const;

export function blend(a: Pose, b: Pose, k: number): Pose {
  for (const key of KEYS) {
    const [p, q] = [a[key] as number[], b[key] as number[]];
    for (let i = 0; i < p.length; i++) p[i] += (q[i] - p[i]) * k;
  }
  return a;
}
export const copy = (p: Pose): Pose => structuredClone(p);

const A = SIZE.ankle;
/** Time from the top of the backswing to the ball, for a full swing. */
export const DOWN: Record<Grip, number> = { driver: 0.27, iron: 0.25, wedge: 0.25, putter: 0.26 };
/** Seconds between the player's tap and the hit. */
export const strikeDelay = (club: GolferState["club"], power: number): number => {
  const g = gripOf(club);
  return DOWN[g] * (g === "putter" ? 0.8 + 0.4 * power : 0.68 + 0.32 * power);
};

const SWING: Record<Grip, { arm: number; club: number; through: number; lean: number; hands: V; wide: number; follow: number }> = {
  driver: { arm: 1.92, club: 4.1, through: 2.3, lean: 0.42, hands: [0.03, 0.56, 0.31], wide: 0.2, follow: 0.62 },
  iron: { arm: 1.75, club: 3.75, through: 2.2, lean: 0.5, hands: [0, 0.54, 0.31], wide: 0.17, follow: 0.56 },
  wedge: { arm: 1.5, club: 3.2, through: 1.75, lean: 0.52, hands: [0, 0.53, 0.3], wide: 0.13, follow: 0.55 },
  putter: { arm: 0.42, club: 0.42, through: 0.55, lean: 0.6, hands: [0.02, 0.53, 0.29], wide: 0.12, follow: 0.4 },
};

const vec = (v: V) => new THREE.Vector3(...v);
const arr = (v: THREE.Vector3): V => [v.x, v.y, v.z];
const X = new THREE.Vector3(1, 0, 0);

/** Middle of the shoulders for the given hips and spine. */
const shoulders = (hips: V, pitch: number) => new THREE.Vector3(hips[0], hips[1] + 0.03 + Math.cos(pitch) * SIZE.chest, hips[2] + Math.sin(pitch) * SIZE.chest);

/** Turns a direction towards the target by an angle, inside the plane it shares with the target line. */
function sweep(dir: THREE.Vector3, angle: number): THREE.Vector3 {
  const side = X.clone().addScaledVector(dir, -X.dot(dir)).normalize();
  return dir.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle));
}

/** `arm` and `club` are angles from the address position, negative in the backswing. `out` goes from 0 at impact to 1 at the finish. */
function swingPose(kind: Grip, arm: number, club: number, out: number): Pose {
  const s = SWING[kind];
  const { far, ahead } = STANCE[kind];
  const putt = kind === "putter";
  const full = putt ? 0 : clamp(Math.abs(arm) / 1.8, 0, 1);
  const back = arm < 0 ? full : 0;
  const lean = lerp(s.lean, putt ? s.lean : 0.08, smoothstep(out * 1.1));
  const hips: V = [lerp(-0.03 * back, 0.1, putt ? 0 : smoothstep(out)), lerp(0.585, 0.605, smoothstep(out)), lerp(-0.13, -0.02, putt ? 0 : smoothstep(out))];
  const centre = shoulders(hips, lean);
  const still = shoulders([0, 0.585, -0.13], s.lean);
  const hands = vec(s.hands).add(new THREE.Vector3(ahead * 0.6, 0, 0));
  const ball = new THREE.Vector3(ahead - 0.095, 0.012, far - 0.035);
  const len = ball.distanceTo(hands);
  const reach = hands.distanceTo(still);
  const armDir = sweep(hands.clone().sub(still).normalize(), arm);
  const clubDir = sweep(ball.clone().sub(hands).normalize(), club);
  const grip = centre.clone().addScaledVector(armDir, reach * (1 - 0.08 * full));
  // The left arm stays straight and decides how far the hands get.
  const twist = putt ? arm * 0.25 : arm * (arm < 0 ? 0.62 : 0.58);
  const left = new THREE.Vector3(SIZE.shoulder, 0, 0).applyEuler(new THREE.Euler(lean, twist, 0, "XYZ")).add(centre);
  const span = left.distanceTo(grip);
  if (span > 0.525) grip.lerp(left, 1 - 0.525 / span);
  const square = clubDir.clone().cross(sweep(ball.clone().sub(hands).normalize(), club + Math.PI / 2)).cross(clubDir).normalize();
  const o = putt ? 0 : smoothstep(out * 1.15);
  const w = s.wide;
  return {
    hips, hipYaw: [putt ? 0 : arm * (arm < 0 ? 0.26 : 0.6)],
    chest: [lean, twist, 0],
    head: [lerp(0.62, -0.06, smoothstep((out - 0.25) / 0.6) * (putt ? 0.55 : 1)), smoothstep((out - 0.25) / 0.6) * 1.2, 0],
    handL: arr(grip.clone().addScaledVector(clubDir, -0.035)), handR: arr(grip.clone().addScaledVector(clubDir, 0.055)),
    footL: [w, A, 0, 0.3 + 0.35 * o, 0], footR: [-w + 0.05 * o, A + 0.085 * o, 0.02 * o, -0.12 + 1.15 * o, 0.95 * o],
    grip: arr(grip), dir: arr(clubDir), square: arr(square), len: [len], lie: [Math.atan2(ball.z - hands.z, hands.y)],
    brow: [0, out > 0 ? 0.1 : -0.18], mouth: [out > 0.2 ? 0.6 : 0.75, 0, 0], eyes: [1],
  };
}

function swingAt(kind: Grip, power: number, t: number): Pose {
  const s = SWING[kind];
  const putt = kind === "putter";
  const p = topOf(kind, power);
  const down = DOWN[kind] * (putt ? 0.8 + 0.4 * power : 0.68 + 0.32 * power);
  if (t < down) {
    const k = t / down;
    // The hands lead, the club head comes last and fastest.
    return swingPose(kind, -s.arm * p * (1 - k ** 1.7), -s.club * p * (1 - k ** (putt ? 1.7 : 2.6)), 0);
  }
  const k = clamp((t - down) / s.follow, 0, 1);
  const go = 1 - (1 - k) ** 2.6;
  const size = putt ? 0.35 + 0.65 * power : 0.42 + 0.58 * power;
  return swingPose(kind, s.through * size * go, (putt ? s.through : s.club * 1.02) * size * (1 - (1 - k) ** 3.2), go * (putt ? 1 : 0.4 + 0.6 * power));
}

/** Even the softest stroke needs a visible backswing. */
const topOf = (kind: Grip, back: number) => (kind === "putter" ? 0.15 + 0.85 * back : 0.12 + 0.88 * smoothstep(back) * 0.6 + 0.88 * back * 0.4);

/** Upright, arms relaxed. Everything that is not a stroke starts here. */
function upright(len = 0.8): Pose {
  return {
    hips: [0, 0.615, 0], hipYaw: [0], chest: [0.03, 0, 0], head: [0, 0, 0],
    handL: [0.29, 0.55, 0.07], handR: [-0.3, 0.62, 0.14],
    footL: [0.12, A, 0, 0.25, 0], footR: [-0.12, A, 0, -0.25, 0],
    grip: [-0.3, 0.62, 0.14], dir: [0, -1, 0], square: [1, 0, 0], len: [len], lie: [0.4],
    brow: [0.2, 0.1], mouth: [1, 0, 0], eyes: [1],
  };
}

/** Rests the club on the ground next to the shoe. */
function cane(p: Pose, hand: V, lean: V = [-0.5, 0, 0.86]): Pose {
  p.handR = [...hand];
  p.grip = [...hand];
  const h = Math.min(p.len[0] * 0.995, hand[1]);
  const out = Math.sqrt(Math.max(0, p.len[0] ** 2 - h * h));
  p.dir = arr(new THREE.Vector3(lean[0] * out, -h, lean[2] * out).normalize());
  p.square = [1, 0, 0.3];
  return p;
}

/** Club over the right shoulder. */
function carry(p: Pose): Pose {
  p.handR = [-0.23, 0.86, 0.2];
  p.grip = [-0.23, 0.86, 0.2];
  p.dir = [-0.06, 0.6, -0.8];
  p.square = [0, 0.8, 0.6];
  return p;
}

function walkPose(m: number, speed: number, armed: boolean, len: number): Pose {
  const p = upright(len);
  const run = smoothstep((speed - 3) / 3.5);
  const a = m * lerp(4.6, 3.7, run);
  const step = lerp(0.24, 0.34, run);
  const foot = (s: number, phase: number): Pose["footL"] => {
    const swing = Math.sin(phase);
    const lift = Math.max(0, Math.cos(phase));
    return [s * 0.085, A + lift * lerp(0.1, 0.19, run), swing * step, s * 0.08, -swing * 0.35 + lift * 0.5];
  };
  p.footL = foot(1, a);
  p.footR = foot(-1, a + Math.PI);
  p.hips = [Math.sin(a) * 0.018, 0.59 + Math.abs(Math.sin(a)) * lerp(0.02, 0.05, run), 0];
  p.hipYaw = [Math.sin(a) * -0.12];
  p.chest = [lerp(0.08, 0.2, run), Math.sin(a) * 0.2, 0];
  p.head = [lerp(-0.02, 0.02, run), 0, Math.sin(a) * 0.03];
  const arm = (s: number, phase: number): V => [s * 0.27, 0.64 + Math.abs(Math.sin(phase)) * 0.05 + run * 0.1, 0.09 + Math.sin(phase) * lerp(0.17, 0.25, run)];
  p.handL = arm(1, a + Math.PI);
  if (armed) {
    carry(p);
    for (const v of [p.handR, p.grip]) v[1] += Math.abs(Math.sin(a)) * 0.02;
  } else p.handR = arm(-1, a);
  p.brow = [0.35, 0.1];
  return p;
}

function ridePose(t: number, speed: number, steer = 0): Pose {
  const p = upright();
  const bump = Math.sin(t * 19) * 0.006 * Math.min(1, speed / 6);
  p.hips = [0, 0.53 + bump, -0.02];
  p.chest = [0.04, steer * 0.2, -steer * 0.12];
  p.head = [0.02, steer * 0.7, -steer * 0.1];
  p.footL = [0.11, A + 0.03, 0.4, 0.1, -0.25];
  p.footR = [-0.11, A + 0.03, 0.4, -0.1, -0.25];
  const w = clamp(steer * 1.4, -1, 1);
  p.handL = [0.14, 0.73 - w * 0.07, 0.35];
  p.handR = [-0.14, 0.73 + w * 0.07, 0.35];
  p.brow = [0.4, 0.12];
  p.mouth = [0.4, 0.7, 0];
  return p;
}

/** Joy after an ace or an eagle: two star jumps, a jump with a full turn, two fist pumps. Then all over again. */
const JOY = { star: 0.72, turn: 0.95, pump: 0.95 };
const JOY_LOOP = 2 * JOY.star + JOY.turn + JOY.pump;
const joyAt = (t: number) => t % JOY_LOOP;
/** Turn of the whole body during the jump in the middle. */
export function twirl(t: number): number {
  const k = (joyAt(t) - 2 * JOY.star) / JOY.turn;
  return k > 0 && k < 1 ? 2 * Math.PI * smoothstep((k - 0.12) / 0.7) : 0;
}

const LEN: Record<Grip, number> = { driver: 0.918, iron: 0.785, wedge: 0.72, putter: 0.665 };

/** The pose the golfer is heading for. The caller smooths the way there. */
export function poseOf(g: GolferState, now: number, steer: number): Pose {
  const kind = gripOf(g.club);
  const len = LEN[kind];
  switch (g.act) {
    case "address": {
      const s = SWING[kind];
      const top = g.back > 0 ? topOf(kind, g.back) : 0;
      // A waggle now and then, and a look at the target.
      const beat = now % 5.2;
      const waggle = g.back > 0 ? 0 : Math.sin(now * 5) * 0.07 * smoothstep((beat - 0.4) / 0.4) * smoothstep((2.4 - beat) / 0.5);
      const p = swingPose(kind, -s.arm * top + waggle * 0.25, -s.club * top + waggle, 0);
      if (!g.back) {
        const look = smoothstep((beat - 2.8) / 0.35) * smoothstep((4.5 - beat) / 0.35);
        p.head = [lerp(0.62, 0.05, look), look * 1.25, 0];
        p.hips[1] += Math.sin(now * 2.4) * 0.006;
      } else p.brow = [-0.1, -0.35];
      return p;
    }
    case "swing":
      return swingAt(kind, g.back, g.t);
    case "watch": {
      const p = cane(upright(len), [-0.27, 0.6, 0.12]);
      p.hipYaw = [0.9];
      p.chest = [0, 1.15, 0];
      p.head = [-0.08, 1.4, 0];
      p.footL = [0.13, A, 0.02, 1.2, 0];
      p.footR = [-0.12, A, -0.02, 0.7, 0];
      // Hand above the eyes.
      p.handL = [0.27, 1.36, 0.1];
      p.grip = p.handR = [-0.18, 0.62, 0.24];
      p.brow = [0.1, -0.05];
      p.mouth = [0.6, 0, 0];
      return p;
    }
    case "walk":
      return walkPose(g.t, g.speed, g.armed !== false, len);
    case "ride":
      return ridePose(g.t, g.speed, steer);
    case "climb": {
      const p = upright(len);
      const q = g.sit ?? 0;
      p.handL = [0.2, 0.9, 0.28];
      p.handR = [-0.16, 0.86, 0.3];
      p.footL = [0.11, A, 0.1, 0, 0];
      p.footR = [-0.11, A + 0.1 * Math.sin(q * Math.PI), 0.14, 0, 0.3];
      return blend(p, ridePose(0, 0), q);
    }
    case "draw":
    case "stow": {
      const k = clamp(g.t / (g.act === "draw" ? 0.45 : 0.4), 0, 1);
      const up = smoothstep(g.act === "draw" ? k : 1 - k);
      if (g.act === "draw" && g.t > 0.5) return carry(upright(len));
      const p = upright(len);
      p.chest = [0.16, 0.1, 0];
      p.head = [0.28, 0, 0];
      p.handR = [-0.08, lerp(0.98, 1.42, up), 0.4];
      // Clubs stand in the bag upside down, so the hand holds them just below the head.
      p.grip = [p.handR[0], p.handR[1] - len * 0.8, p.handR[2] + 0.06];
      p.dir = [0, 1, 0];
      p.square = [1, 0, 0];
      p.handL = [0.16, 0.86, 0.36];
      return p;
    }
    case "cheer": {
      const p = upright(len);
      if (g.mood === 2) {
        const hop = Math.abs(Math.sin(Math.min(g.t, 1.35) * 5.8)) * smoothstep(g.t * 6);
        p.hips[1] += hop * 0.24 - 0.02;
        p.footL = [0.13, A + hop * 0.26, -hop * 0.1, 0.3, hop * 0.6];
        p.footR = [-0.13, A + hop * 0.22, -hop * 0.05, -0.3, hop * 0.5];
        p.handL = [0.33, 1.42 + hop * 0.24, 0.1];
        p.handR = p.grip = [-0.3, 1.4 + hop * 0.24, 0.12];
        p.dir = [-0.35, 0.92, 0.1];
        p.head = [-0.2, 0.15, 0.08];
        p.mouth = [0, 1, 0];
        p.brow = [1, 0.3];
      } else {
        // Fist pump.
        const pump = Math.sin(clamp(g.t * 9, 0, 9.4));
        cane(p, [-0.3, 0.62, 0.12]);
        p.handL = [0.2, 0.96 + pump * 0.12, 0.3];
        p.hips[1] -= Math.max(0, -pump) * 0.035;
        p.head = [0.06, 0.3, 0.05];
        p.mouth = [0.3, 0.8, 0];
        p.brow = [0.7, 0.05];
      }
      return p;
    }
    case "sad": {
      const p = cane(upright(len), [-0.29, 0.58, 0.14]);
      p.hips[1] = 0.6;
      p.chest = [0.24, 0, 0];
      p.head = [0.42, Math.sin(g.t * 6.5) * 0.24, 0];
      p.handL = [0.06, 1.17, 0.34];
      p.mouth = [0, 0, 1];
      p.brow = [0.25, 0.75];
      p.eyes = [0.55];
      return p;
    }
    case "shrug": {
      const p = cane(upright(len), [-0.3, 0.6, 0.14]);
      p.handL = [0.36, 0.8, 0.2];
      p.head = [0.05, 0, 0.16];
      p.mouth = [0.2, 0, 0.5];
      p.brow = [0.8, 0.3];
      return p;
    }
    case "dance": {
      // Two bars: swinging hips with the club in the air, then a hop with both fists up.
      const beat = g.t * 2.3;
      const side = Math.sin(beat * Math.PI);
      const p = upright(len);
      if (g.mood < 0) {
        cane(p, [-0.3, 0.62, 0.14]);
        p.handL = [0.3, 1.18 + Math.sin(g.t * 6) * 0.03, 0.18];
        p.head = [0.02, Math.sin(g.t * 0.8) * 0.2, 0.05];
        return p;
      }
      const hop = Math.floor(beat / 8) % 2 ? Math.abs(Math.sin(beat * Math.PI * 0.5)) : 0;
      p.hips = [side * 0.055, 0.59 + hop * 0.17 + Math.abs(side) * 0.015, 0];
      p.hipYaw = [side * 0.22];
      p.chest = [0, -side * 0.16, -side * 0.09];
      p.head = [-0.1, side * 0.12, side * 0.1];
      p.footL = [0.15, A + hop * 0.17 + Math.max(0, -side) * 0.05, 0, 0.35, Math.max(0, -side) * 0.4];
      p.footR = [-0.15, A + hop * 0.17 + Math.max(0, side) * 0.05, 0, -0.35, Math.max(0, side) * 0.4];
      p.handL = [0.34, 1.3 + side * 0.13 + hop * 0.2, 0.14];
      p.handR = p.grip = [-0.34, 1.34 - side * 0.13 + hop * 0.2, 0.14];
      p.dir = arr(new THREE.Vector3(-0.3 - side * 0.35, 0.9, 0.05).normalize());
      p.mouth = [0.2, 0.9, 0];
      p.brow = [0.9, 0.2];
      return p;
    }
    case "triumph": {
      const t = joyAt(g.t);
      const p = upright(len);
      p.mouth = [0, 1, 0];
      p.brow = [1, 0.25];
      const stars = 2 * JOY.star;
      if (t < stars + JOY.turn) {
        const star = t < stars;
        const k = star ? (t % JOY.star) / JOY.star : (t - stars) / JOY.turn;
        // Knees first, then up.
        const air = Math.sin(Math.PI * clamp((k - 0.16) / 0.68, 0, 1));
        const crouch = Math.max(0, 1 - Math.abs(k - (k < 0.5 ? 0.06 : 0.94)) / 0.12) * 0.1;
        const up = air * (star ? 0.36 : 0.46);
        const wide = star ? air : 0;
        p.hips = [0, 0.6 - crouch + up, 0];
        p.chest = [crouch * 2 - 0.05 * air, 0, 0];
        p.head = [-0.25 * air, 0, 0];
        p.footL = [0.13 + 0.22 * wide, A + up * (star ? 0.92 : 1.12), star ? 0 : -0.12 * air, 0.3 + 0.3 * wide, 0.5 * air];
        p.footR = [-0.13 - 0.22 * wide, A + up * (star ? 0.92 : 1.12), star ? 0 : -0.16 * air, -0.3 - 0.3 * wide, 0.5 * air];
        p.handL = [0.32 + 0.14 * wide, 1.08 + 0.34 * air + up - crouch, 0.1];
        p.handR = p.grip = [-0.32 - 0.14 * wide, 1.08 + 0.34 * air + up - crouch, 0.1];
        p.dir = arr(new THREE.Vector3(-0.2 - 0.5 * wide, 0.9, 0.05).normalize());
        return p;
      }
      const beat = Math.sin(((t - stars - JOY.turn) / JOY.pump) * Math.PI * 4);
      p.hips = [0, 0.54 - Math.max(0, -beat) * 0.05, -0.05];
      p.chest = [0.3 + beat * 0.06, 0.2, 0];
      p.head = [-0.2, 0, 0.05];
      p.footL = [0.2, A, 0.08, 0.35, 0];
      p.footR = [-0.2, A, -0.06, -0.35, 0];
      p.handL = [0.22, 1.02 + beat * 0.16, 0.34];
      p.handR = p.grip = [-0.33, 1.34, 0.08];
      p.dir = [-0.35, 0.92, 0.1];
      return p;
    }
    default: {
      const p = cane(upright(len), [-0.29, 0.62, 0.14]);
      p.hips[0] = Math.sin(now * 0.7) * 0.015;
      p.head = [0, Math.sin(now * 0.45) * 0.35, 0];
      p.handL = [0.25, 0.66, -0.02];
      return p;
    }
  }
}

// ---- bones ------------------------------------------------------------------

const DOWNWARDS = new THREE.Vector3();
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
  const dir = goal.clone().sub(root);
  const len = clamp(dir.length(), 0.08, (l1 + l2) * 0.998);
  dir.normalize();
  const along = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const bend = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const joint = root.clone().addScaledVector(dir, along).addScaledVector(bend, out);
  const end = root.clone().addScaledVector(dir, len);
  const side = new THREE.Vector3().crossVectors(bend, dir);
  aim(upper, root, DOWNWARDS.subVectors(joint, root), side);
  aim(lower, joint, DOWNWARDS.subVectors(end, joint), side);
  return end;
}

const euler = (p: V, order: THREE.EulerOrder) => new THREE.Quaternion().setFromEuler(new THREE.Euler(p[0], p[1], p[2], order));

export function applyPose(bones: THREE.Bone[], p: Pose, kind: Grip, armed: boolean, blink: number): void {
  const bone = (n: (typeof BONES)[number]) => bones[B[n]];
  const hips = vec(p.hips);
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.hipYaw[0]);
  bone("hips").position.copy(hips);
  bone("hips").quaternion.copy(yaw).multiply(new THREE.Quaternion().setFromAxisAngle(X, p.chest[0] * 0.45));

  const spine = euler(p.chest, "XYZ");
  const waist = hips.clone().add(new THREE.Vector3(0, 0.03, 0));
  bone("chest").position.copy(waist);
  bone("chest").quaternion.copy(spine);
  const on = (x: number, y: number, z: number, q: THREE.Quaternion, at: THREE.Vector3) => new THREE.Vector3(x, y, z).applyQuaternion(q).add(at);

  const headAt = on(0, SIZE.neck, 0, spine, waist);
  const headTurn = euler(p.head, "YXZ");
  bone("head").position.copy(headAt);
  bone("head").quaternion.copy(headTurn);
  const open = Math.max(0.06, p.eyes[0] * blink);
  const eyes = bone("eyes");
  eyes.quaternion.copy(headTurn);
  eyes.scale.set(1, open, 1);
  eyes.position.copy(on(0, 0.29 * (1 - open), 0, headTurn, headAt));
  for (const s of [1, -1]) {
    const b = bone(s > 0 ? "browL" : "browR");
    b.position.copy(on(s * 0.09, 0.366 + p.brow[0] * 0.018, 0.232, headTurn, headAt));
    b.quaternion.copy(headTurn).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -s * p.brow[1] * 0.5));
  }
  (["smile", "laugh", "frown"] as const).forEach((n, i) => {
    const b = bone(n);
    const size = p.mouth[i] < 0.12 ? 0.0001 : Math.min(1, p.mouth[i]);
    b.position.copy(on(0, [0.193, 0.142, 0.092][i], [0.232, 0.233, 0.236][i], headTurn, headAt));
    b.quaternion.copy(headTurn).multiply(new THREE.Quaternion().setFromAxisAngle(X, 0.22));
    b.scale.setScalar(size);
  });

  const chestTurn = spine;
  const ends: THREE.Vector3[] = [];
  for (const s of [1, -1]) {
    const root = on(s * SIZE.shoulder, SIZE.chest, 0, chestTurn, waist);
    const pole = new THREE.Vector3(s * 0.55, -0.75, -0.45).applyQuaternion(chestTurn);
    const goal = vec(s > 0 ? p.handL : p.handR);
    const end = limb(bone(s > 0 ? "armL" : "armR"), bone(s > 0 ? "foreL" : "foreR"), root, goal, SIZE.upper, SIZE.lower, pole);
    ends.push(end);
    const hand = bone(s > 0 ? "handL" : "handR");
    hand.position.copy(end);
    hand.quaternion.copy(bone(s > 0 ? "foreL" : "foreR").quaternion);
  }
  for (const s of [1, -1]) {
    const f = s > 0 ? p.footL : p.footR;
    const root = on(s * SIZE.hip, -0.02, 0, yaw, hips);
    const pole = new THREE.Vector3(Math.sin(f[3]) + s * 0.12, 0.15, Math.cos(f[3]));
    const end = limb(bone(s > 0 ? "thighL" : "thighR"), bone(s > 0 ? "shinL" : "shinR"), root, new THREE.Vector3(f[0], f[1], f[2]), SIZE.thigh, SIZE.shin, pole);
    const foot = bone(s > 0 ? "footL" : "footR");
    foot.position.copy(end);
    foot.quaternion.setFromEuler(new THREE.Euler(f[4], f[3], 0, "YXZ"));
  }

  // The club never leaves the right hand, even where the arm is a little too short.
  const slip = ends[1].clone().sub(vec(p.handR));
  const grip = vec(p.grip).add(slip);
  const dir = vec(p.dir).normalize();
  const len = p.len[0];
  aim(bone("grip"), grip, dir, vec(p.square));
  const turn = bone("grip").quaternion;
  bone("shaft").position.copy(grip);
  bone("shaft").quaternion.copy(turn);
  const tip = grip.clone().addScaledVector(dir, len);
  const level = turn.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X, p.lie[0]));
  const shown = armed ? 1 : 0.0001;
  bone("grip").scale.setScalar(shown);
  bone("shaft").scale.set(shown, shown * len, shown);
  for (const n of ["driver", "iron", "putter"] as const) {
    const b = bone(n);
    b.position.copy(tip);
    b.quaternion.copy(level);
    b.scale.setScalar(armed && (n === kind || (n === "iron" && kind === "wedge")) ? 1 : 0.0001);
  }
}

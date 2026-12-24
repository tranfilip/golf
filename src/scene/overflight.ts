/**
 * Camera of the home page. It glides over the first hole of a course, and on its way to another course it climbs until
 * nothing but sky is in the picture. That is where one course is swapped for the other, so nobody sees it happen.
 * Frame: x east, y north, z up.
 */
import { clamp, lerp, lineLength, long, pointOnLine, smoothstep, type Vec2 } from "@/game/geom";
import { gapTo } from "@/game/solids";
import type { HoleWorld } from "@/game/world";

type Spot = { x: number; y: number; z: number };
/** Where the camera stands and which way it looks. It looks down with a `pitch` above zero and up with one below. */
export type View = Spot & { yaw: number; pitch: number };

const RAD = Math.PI / 180;
export const newView = (): View => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 });
export const copyView = (out: View, v: View): View => Object.assign(out, v);

/** Turns the camera from where it stands towards a place. */
export function face(out: View, at: Spot): View {
  const flat = long(at.x - out.x, at.y - out.y);
  out.yaw = Math.atan2(at.y - out.y, at.x - out.x);
  out.pitch = Math.atan2(out.z - at.z, flat);
  return out;
}

/** Metres above the ground and above everything that stands there except trees, and metres up for each metre closer to a wall. */
const ABOVE = { ground: 5, roof: 3, slope: 0.6 };
/** Height a camera at `z` has to climb to, so that it passes over houses. It grows evenly on the way to one, like a tent over it. */
function roof(world: HoleWorld, x: number, y: number, z: number): number {
  let up = z;
  for (const { solid, z: ground } of world.things) {
    const top = ground + solid.to + ABOVE.roof;
    const far = solid.reach + (top - up) / ABOVE.slope;
    if (top <= up || (solid.x - x) ** 2 + (solid.y - y) ** 2 > far * far) continue;
    up = Math.max(up, top - Math.max(0, gapTo(solid, x, y)) * ABOVE.slope);
  }
  return up;
}

/** Metres ahead of the camera in which no house may stand in the way, and the steps in which it looks for one. */
const AHEAD = { far: 40, step: 5 };

/** Seconds of the glide from the tee to the green and back. */
const LAP = 64;
/** Metres above the ground: low behind the tee, where golfer and cart stand, and higher over the rest of the hole. A narrow picture needs a little more. */
const HIGH = { tee: [9, 12], hole: [21, 27] } as const;
/** Metres before and behind the camera over which the bends of a hole are evened out. */
const EVEN = 80;
/** Metres it stays behind the place it flies over at most. In a low picture that place is then a little below the one it looks at. */
const BEHIND = 42;

const here: Vec2 = [0, 0];
const back: Vec2 = [0, 0];
const ahead: Vec2 = [0, 0];
/**
 * Over the hole, behind the tee at first. `at` receives the place it looks at.
 * @param pitch how far below the horizon that place is seen. It never changes, so neither does the horizon.
 */
export function glide(out: View, at: Spot, world: HoleWorld, seconds: number, pitch: number, aspect: number): View {
  const { line } = world.hole;
  const total = lineLength(line);
  const go = 0.5 - 0.5 * Math.cos((seconds / LAP) * Math.PI * 2);
  const s = total * go;
  pointOnLine(line, s, here);
  pointOnLine(line, Math.max(0, s - EVEN), back);
  pointOnLine(line, Math.min(total, s + EVEN), ahead);
  at.z = world.height(here[0], here[1]);
  const narrow = 1 - smoothstep((aspect - 0.5) / 1);
  const high = lerp(lerp(...HIGH.tee, narrow), lerp(...HIGH.hole, narrow), smoothstep((s - 15) / 130));
  const slope = Math.tan(pitch);
  const flat = Math.min(BEHIND, high / slope);
  const yaw = Math.atan2(ahead[1] - back[1], ahead[0] - back[0]) + 0.2 * Math.sin(seconds * 0.13 + 0.6);
  const [dx, dy] = [Math.cos(yaw), Math.sin(yaw)];
  out.x = here[0] - dx * flat;
  out.y = here[1] - dy * flat;
  out.z = Math.max(at.z + high, world.height(out.x, out.y) + ABOVE.ground);
  // Houses in front of it have to stay below the place it looks at.
  for (let d = 0; d <= AHEAD.far; d += AHEAD.step) out.z = roof(world, out.x + dx * d, out.y + dy * d, out.z - d * slope) + d * slope;
  const reach = (out.z - at.z) / slope;
  at.x = out.x + dx * reach;
  at.y = out.y + dy * reach;
  return face(out, at);
}

/** Metres it rises and moves back while the other course is still being made. */
const LIFT = { up: 11, back: 9 };
/** Rises a little and keeps looking at the same place, `k` from 0 to 1. This is the first answer to a pick. */
export function lifted(v: View, at: Spot, k: number): View {
  if (k <= 0) return v;
  v.x -= Math.cos(v.yaw) * LIFT.back * k;
  v.y -= Math.sin(v.yaw) * LIFT.back * k;
  v.z += LIFT.up * k;
  return face(v, at);
}

/** Seconds of the way up into the sky and of the way down from it. */
export const UP = 1.15;
export const DOWN = 2.3;
/** Metres up and ahead on the way into the sky, and how far above and behind its goal the camera comes out of it. */
const CLIMB = { up: 95, ahead: 45 };
const DIVE = { up: 90, back: 28, turn: 0.5 };
/** Degrees above the horizon at which there are neither hills nor clouds any more. */
const CLEAR = 17;

/** Pitch at which all of the picture is sky. `below` is the share of its height that lies under the point the camera looks at. */
export const skyPitch = (fov: number, below: number): number => -Math.atan(2 * below * Math.tan((fov * RAD) / 2)) - CLEAR * RAD;

/** From wherever the camera was up into the sky. */
export function climb(out: View, from: View, sky: number, k: number): View {
  const go = k * k;
  out.x = from.x + Math.cos(from.yaw) * CLIMB.ahead * go;
  out.y = from.y + Math.sin(from.yaw) * CLIMB.ahead * go;
  out.z = from.z + CLIMB.up * go;
  out.yaw = from.yaw;
  out.pitch = lerp(from.pitch, sky, smoothstep(k));
  return out;
}

/** Out of the sky to the view `to`, which may already be moving. */
export function dive(out: View, to: View, world: HoleWorld, sky: number, k: number): View {
  const left = (1 - clamp(k, 0, 1)) ** 3;
  out.yaw = to.yaw + DIVE.turn * left;
  out.x = to.x - Math.cos(out.yaw) * DIVE.back * left;
  out.y = to.y - Math.sin(out.yaw) * DIVE.back * left;
  out.z = roof(world, out.x, out.y, to.z + DIVE.up * left);
  out.pitch = lerp(sky, to.pitch, smoothstep(k * 1.35));
  return out;
}

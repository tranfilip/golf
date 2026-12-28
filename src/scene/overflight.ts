/**
 * Where the camera stands for the pictures behind the home page: over the first hole of a course, see Studio.tsx.
 * Frame: x east, y north, z up.
 */
import { lerp, lineLength, long, pointOnLine, smoothstep, type Vec2 } from "@/game/geom";
import { gapTo } from "@/game/solids";
import { TREE_SIZE } from "@/game/woods";
import type { HoleWorld, Tree } from "@/game/world";

type Spot = { x: number; y: number; z: number };
/** Where the camera stands and which way it looks. It looks down with a `pitch` above zero and up with one below. */
export type View = Spot & { yaw: number; pitch: number };

export const newView = (): View => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 });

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

/**
 * Whether a tree stands between the camera and what it looks at, or right in front of it. In the game such a tree turns to glass and
 * the camera soon leaves it behind. In a picture that stands still it would only look like a mistake.
 */
export function blocks(tree: Tree, eye: Spot, at: Spot): boolean {
  const { wide, top } = TREE_SIZE[tree.look];
  const [ax, ay, dx, dy] = [tree.x - eye.x, tree.y - eye.y, at.x - eye.x, at.y - eye.y];
  const t = Math.min(1.02, Math.max(0, (ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  const z = lerp(eye.z, at.z, t);
  // The trunk below the crown would be seen through as well, so it does not matter which part of the tree it is.
  return long(ax - dx * t, ay - dy * t) < wide * tree.s + 1.6 && z < tree.z + top * tree.s + 1;
}

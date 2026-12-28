/**
 * Where the camera stands for the pictures of the courses on the home page, see Studio.tsx: over the fairway, looking at a green from a
 * height from which one sees what lies around it. Nothing in here needs a graphics chip, so tests can look at every picture beforehand.
 * Frame: x east, y north, z up.
 */
import { long } from "../game/geom.ts";
import { gapTo, type Solid } from "../game/solids.ts";
import { Surf } from "../game/surface.ts";
import { TREE_SIZE } from "../game/woods.ts";
import type { HoleWorld, Tree } from "../game/world.ts";

export type Spot = { x: number; y: number; z: number };
/** Metres to the place it looks at, and degrees: how steeply it looks down, and how far it is turned from the way of the ball, seen from above against the clock. */
export type Stand = { dist: number; pitch: number; turn: number };
/** The camera and the place it looks at. */
export type View = { eye: Spot; at: Spot };
/** Shape of the picture: its width for a height of one, its field of view up and down in degrees, and the place it looks at as shares of its width and height. */
export type Lens = { aspect: number; fov: number; x: number; y: number };

const RAD = Math.PI / 180;
/** Metres above the ground, above roofs, and on the way in which no roof may come close. */
const ABOVE = { ground: 5, roof: 4, ahead: 45 };
/** A tree or a thing smaller than this is no house. */
const HOUSE = 3;

const roofsOf = (world: HoleWorld) => world.things.filter(({ solid }) => solid.reach > HOUSE && solid.to > 2);

/** Direction in which the last stroke of a hole goes. */
export function wayTo({ hole: { line, pin } }: HoleWorld): number {
  const from = line[line.length - 2];
  return Math.atan2(pin[1] - from[1], pin[0] - from[0]);
}

export function viewOf(world: HoleWorld, { dist, pitch, turn }: Stand): View {
  const [x, y] = world.hole.pin;
  const at = { x, y, z: world.height(x, y) };
  const yaw = wayTo(world) + turn * RAD;
  const [dx, dy] = [Math.cos(yaw), Math.sin(yaw)];
  const flat = dist * Math.cos(pitch * RAD);
  const eye = { x: x - dx * flat, y: y - dy * flat, z: at.z + dist * Math.sin(pitch * RAD) };
  eye.z = Math.max(eye.z, world.height(eye.x, eye.y) + ABOVE.ground);
  for (const { solid, z } of roofsOf(world))
    for (let d = 0; d <= ABOVE.ahead; d += 5) if (gapTo(solid, eye.x + dx * d, eye.y + dy * d) < 2) eye.z = Math.max(eye.z, z + solid.to + ABOVE.roof);
  return { eye, at };
}

/** Whether a tree stands between the camera and the green, or right in front of the lens. In a picture that stands still it would only look like a mistake. */
export function blocks(tree: Pick<Tree, "x" | "y" | "z" | "s" | "look">, { eye, at }: View): boolean {
  const { wide, top } = TREE_SIZE[tree.look];
  const [ax, ay, dx, dy] = [tree.x - eye.x, tree.y - eye.y, at.x - eye.x, at.y - eye.y];
  const t = Math.min(1.02, Math.max(0, (ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  const z = eye.z + (at.z - eye.z) * t;
  return long(ax - dx * t, ay - dy * t) < wide * tree.s + 1.6 && z < tree.z + top * tree.s + 1;
}

/** What a picture shows, as shares of its area. `close` is what stands right in front of the camera, `blocked` the number of trees that have to go. */
export type Contents = { sky: number; house: number; tree: number; water: number; sand: number; lawn: number; open: number; close: number; blocked: number; clear: boolean };

const KINDS: Partial<Record<number, "water" | "sand" | "lawn">> = {
  [Surf.Water]: "water", [Surf.Ice]: "water", [Surf.Bunker]: "sand", [Surf.Fairway]: "lawn", [Surf.Green]: "lawn", [Surf.Fringe]: "lawn", [Surf.Semi]: "lawn", [Surf.Tee]: "lawn",
};
const CELL = 8;
/** Metres in which something fills the picture instead of standing in it, and those behind which everything is haze. */
const [CLOSE, FAR] = [22, 700];
/** Rays across the longer side of the picture. */
const RAYS = 30;

/** Sends rays through a picture and looks at what they hit. */
export function look(world: HoleWorld, view: View, lens: Lens): Contents {
  const { eye, at } = view;
  const trees = new Map<string, Tree[]>();
  for (const tree of [...world.trees, ...world.far])
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const key = `${Math.floor(tree.x / CELL) + i} ${Math.floor(tree.y / CELL) + j}`;
        const list = trees.get(key);
        if (list) list.push(tree);
        else trees.set(key, [tree]);
      }
  const roofs = roofsOf(world);
  const flat = long(at.x - eye.x, at.y - eye.y);
  const [fx, fy] = [(at.x - eye.x) / flat, (at.y - eye.y) / flat];
  const down = Math.atan2(eye.z - at.z, flat);
  const [sin, cos] = [Math.sin(down), Math.cos(down)];
  const high = 2 * Math.tan((lens.fov * RAD) / 2);
  const [rows, columns] = lens.aspect < 1 ? [RAYS, Math.max(8, Math.round(RAYS * lens.aspect))] : [Math.max(8, Math.round(RAYS / lens.aspect)), RAYS];
  const out = { sky: 0, house: 0, tree: 0, water: 0, sand: 0, lawn: 0, open: 0, close: 0, blocked: 0, clear: true };
  const hit = (u: number, v: number): [kind: keyof typeof out, far: number] => {
    // To the right and up on the picture, away from the place that the camera looks at.
    const [dx, dy, dz] = [fx * (cos + v * sin) + fy * u, fy * (cos + v * sin) - fx * u, -sin + v * cos];
    for (let t = 1.5; t < FAR; t += Math.max(1, t * 0.025)) {
      const [x, y, z] = [eye.x + dx * t, eye.y + dy * t, eye.z + dz * t];
      const ground = world.height(x, y);
      if (z < ground) return [KINDS[world.surfaceAt(x, y)] ?? "open", t];
      if (z > ground + 40) {
        if (dz > 0) return ["sky", t];
        continue;
      }
      for (const tree of trees.get(`${Math.floor(x / CELL)} ${Math.floor(y / CELL)}`) ?? []) {
        const { wide, base, top } = TREE_SIZE[tree.look];
        if (long(x - tree.x, y - tree.y) < wide * tree.s * 0.85 && z > ground + base * tree.s && z < ground + top * tree.s && !blocks(tree, view)) return ["tree", t];
      }
      for (const { solid, z: foot } of roofs) if (isIn(solid, x, y) && z < foot + solid.to) return ["house", t];
    }
    return [dz > -0.02 ? "sky" : "open", FAR];
  };
  const each = 1 / (rows * columns);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const [kind, far] = hit(((i + 0.5) / columns - lens.x) * high * lens.aspect, (lens.y - (j + 0.5) / rows) * high);
      (out[kind] as number) += each;
      if (far < CLOSE && (kind === "tree" || kind === "house")) out.close += each;
    }
  const [front] = [hit(0, 0.004)];
  out.clear = front[0] !== "house" && front[1] > flat * 0.9;
  out.blocked = world.trees.filter((t) => blocks(t, view)).length;
  return out;
}
const isIn = (solid: Solid, x: number, y: number) => (x - solid.x) ** 2 + (y - solid.y) ** 2 < solid.reach ** 2 && gapTo(solid, x, y) < 0;

/** How much there is to see. Water, trees and sand make a picture, a roof in front of the lens or nothing but grass spoil it. */
export function worth({ sky, house, tree, water, sand, lawn, open, close, blocked, clear }: Contents): number {
  return (
    4 * Math.min(water, 0.22) + 3.5 * Math.min(tree, 0.24) + 14 * Math.min(sand, 0.03) + 1.6 * Math.min(lawn, 0.3) + 2 * Math.min(house, 0.04)
    - 6 * Math.max(0, house - 0.07) - 14 * close - 1.5 * Math.max(0, open - 0.45) - 2 * Math.max(0, sky - 0.3) - 0.05 * blocked - (clear ? 0 : 3)
  );
}

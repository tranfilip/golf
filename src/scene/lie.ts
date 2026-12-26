/** How the ball lies: on a tee, sunk into the grass or in the sand. All sizes are in radii of the ball. */
import * as THREE from "three";
import type { ClubId } from "@/game/clubs";
import { hash2 } from "@/game/geom";
import { live } from "@/game/live";
import { tonesOf } from "@/game/look";
import { C } from "@/game/palette";
import { BALL_RADIUS } from "@/game/physics";
import { Surf, type SurfId } from "@/game/surface";
import type { HoleWorld } from "@/game/world";
import { blob, build, leaf, turned, type Part } from "./shapes";

/** Never smaller than a few pixels, whatever the distance to the camera. */
export const ballSize = (x: number, y: number, z: number): number =>
  Math.max(BALL_RADIUS, Math.hypot(live.camera.x - x, live.camera.y - y, live.camera.z - z) * 0.0062);

/** Every hole starts with the ball on a tee. */
export const onTee = (world: HoleWorld, x: number, y: number): boolean => {
  const [tx, ty] = world.hole.line[0];
  return Math.hypot(tx - x, ty - y) < 0.3;
};
/** Height of the tee above the grass. For the driver it stands out, for an iron it is pushed in. */
export const teeHeight = (club: ClubId): number => (club === "driver" ? 2 : club.startsWith("wood") || club === "hybrid" ? 1.25 : 0.75);

/** How deep the ball sits. */
export function sinkOf(lie: SurfId): number {
  switch (lie) {
    case Surf.Tall: return 0.5;
    case Surf.Rough: return 0.3;
    case Surf.Forest: case Surf.Wetland: case Surf.Field: return 0.85;
    case Surf.Semi: return 0.12;
    case Surf.Bunker: return 0.75;
    case Surf.Fairway: return 0.22;
    case Surf.Ice: return 0;
    default: return 0.06;
  }
}
/** Height of the ring of blades that the ball brings along, 0 where the grass is too short for that. */
export function bladesOf(lie: SurfId, frozen: boolean): number {
  switch (lie) {
    case Surf.Forest: case Surf.Wetland: case Surf.Field: return 1;
    case Surf.Rough: case Surf.Tall: return frozen ? 1 : 0;
    case Surf.Semi: return frozen ? 0.6 : 0;
    case Surf.Fairway: return 0.28;
    default: return 0;
  }
}
/** How high the grass that stands there closes around the ball, 0 where there is none: up to its lower third, about to the middle of it, or almost over it. */
export function closesOver(lie: SurfId): number {
  switch (lie) {
    case Surf.Semi: return 0.55;
    case Surf.Rough: return 1.1;
    case Surf.Tall: return 1.8;
    default: return 0;
  }
}
/** Whether a ball in this place is hard to find. */
export const isHidden = (lie: SurfId): boolean => sinkOf(lie) + closesOver(lie) + bladesOf(lie, false) > 1;

/** A small arrow that points down at a ball in the grass, its tip at the origin. White around, yellow inside. */
export function pointer(): { rim: THREE.BufferGeometry; core: THREE.BufferGeometry } {
  const arrow = (grow: number) => {
    const s = new THREE.Shape();
    // Three round corners.
    const corners = [[0, 0.1], [0.62, 1.08], [-0.62, 1.08]] as const;
    corners.forEach(([x, y], i) => {
      const [bx, by] = corners[(i + 1) % 3];
      const way = Math.atan2(by - y, bx - x) - Math.PI / 2;
      const back = way - (Math.PI * 2) / 3;
      const r = 0.13 + grow;
      s.absarc(x, y, r, back, way, false);
    });
    s.closePath();
    return new THREE.ShapeGeometry(s, 8);
  };
  return { rim: arrow(0.1), core: arrow(0) };
}

/** Wooden tee. Its dish is at the origin, the point far below. */
export const teePeg = (): THREE.BufferGeometry =>
  build([
    { geo: turned([[0, -4.4], [0.13, -3.9], [0.17, -1.3], [0.22, -0.75], [0.5, -0.16], [0.6, -0.06], [0.6, 0.02], [0.5, 0.03], [0.32, -0.08], [0, -0.13]], 22), color: C.red },
    { geo: turned([[0.184, -1.12], [0.19, -1.1], [0.2, -0.92], [0.196, -0.9]], 22), color: C.white },
  ]);

/** Ring of blades that lean away from the ball. One unit high. */
export function blades(color: string, dark: string): THREE.BufferGeometry {
  const parts: Part[] = [];
  const n = 26;
  for (let i = 0; i < n; i++) {
    const [a, b] = [hash2(i, 1, 41), hash2(i, 2, 41)];
    const way = ((i + a * 0.8) / n) * Math.PI * 2;
    const far = 1.02 + b * 0.75;
    const high = 1.15 + a * 0.75;
    parts.push({ geo: leaf(0.27, high, 0.14).translate(0, -0.12, 0), color: i % 3 ? color : dark, at: [Math.cos(way) * far, 0, Math.sin(way) * far], turn: [Math.sin(way) * (0.2 + b * 0.4), way, -Math.cos(way) * (0.2 + b * 0.4)] });
  }
  return build(parts);
}

/** Small crater a ball makes when it drops into sand. */
export function crater(): THREE.BufferGeometry {
  const { sand, sand2 } = tonesOf(undefined);
  const parts: Part[] = [{ geo: turned([[1.02, 0.28], [1.4, 0.42], [1.75, 0.3], [2.25, -0.06]].reverse() as [number, number][], 32), color: sand }];
  for (let i = 0; i < 9; i++) {
    const way = (i / 9) * Math.PI * 2 + hash2(i, 3, 41);
    const far = 2.1 + hash2(i, 4, 41) * 0.9;
    const s = 0.12 + hash2(i, 5, 41) * 0.14;
    parts.push({ geo: blob(1), scale: [s * 0.6, s * 0.42, s * 0.6], color: sand2, at: [Math.cos(way) * far, 0.03, Math.sin(way) * far], turn: [0, way * 3, 0] });
  }
  return build(parts);
}

/** Where the tee is `t` seconds after the ball has left it. `thrown` says whether it gets knocked out or only tipped over. */
export function flyTee(peg: THREE.Object3D, base: { x: number; y: number; z: number; ground: number }, yaw: number, r: number, t: number, thrown: boolean): void {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  if (!thrown) {
    const tip = 0.55 * (1 - Math.exp(-t * 26) * Math.cos(t * 34));
    peg.position.set(base.x, base.z, -base.y);
    peg.quaternion.setFromAxisAngle(AXIS.set(-s, 0, -c), -tip);
    return;
  }
  // Out of the ground, a few turns in the air, then it lies in the grass.
  const [ahead, side, up] = [1.5, -0.8, 3.4];
  const end = 0.74;
  const k = Math.min(t, end);
  const [f, l] = [ahead * k, side * k];
  const high = Math.max(up * k - 4.9 * k * k, 0) + Math.max(0, base.z - base.ground) * (1 - k / end) + r * 0.25 * (k / end);
  peg.position.set(base.x + c * f - s * l, base.ground + high, -(base.y + s * f + c * l));
  peg.quaternion.setFromAxisAngle(AXIS.set(-s, 0.25, -c).normalize(), -(k / end) * (Math.PI * 4.5));
}
const AXIS = new THREE.Vector3();

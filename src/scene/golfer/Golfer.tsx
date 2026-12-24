"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { clamp, long, smoothstep } from "@/game/geom";
import { nowSeconds } from "@/game/live";
import { FLOOR, gripOf, STANCE, type CartState, type GolferState } from "@/game/trip";
import { headOf } from "../clubheads";
import { fromShelf } from "../packed";
import { brightMaterial, outlineOf } from "../shapes";
import { pressAt, pressedShadow } from "../shadow";
import { BONES, golferGeometry } from "./body";
import { A, applyPose, combine, copy, poseOf, TAKEN, twirl, type Pose } from "./pose";

/** Seconds of the passage from one act to the next. */
const PASSAGE: Partial<Record<GolferState["act"], number>> = { swing: 0.12, address: 0.32, walk: 0.24, climb: 0.2, ride: 0.2, draw: 0.24, stow: 0.24 };
const UP = new THREE.Vector3(0, 1, 0);

/** The golfer. Reads his state every frame and glides from pose to pose. */
export function Golfer({ state, cart, floor }: { state: GolferState; cart: CartState; floor(x: number, y: number): number }) {
  const rig = useMemo(() => {
    const geometry = fromShelf("golfer", golferGeometry);
    const material = brightMaterial(0.12);
    const shadow = pressedShadow();
    const root = new THREE.Group();
    const bones = BONES.map(() => new THREE.Bone());
    const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
    const outline = outlineOf(geometry);
    const meshes = [new THREE.SkinnedMesh(geometry, material), new THREE.SkinnedMesh(outline, shadow.material)].map((mesh) => {
      mesh.frustumCulled = false;
      mesh.bind(skeleton, new THREE.Matrix4());
      return mesh;
    });
    meshes[1].renderOrder = 2;
    root.add(...bones, ...meshes);
    const tilt = new THREE.Quaternion();
    return { geometry, outline, material, shadow, root, bones, skeleton, tilt, still: new THREE.Quaternion(), euler: new THREE.Euler(0, 0, 0, "YXZ"), key: "", since: 0, x: NaN, y: NaN, poses: null as null | { now: Pose; from: Pose; shown: Pose } };
  }, []);
  useEffect(
    () => () => {
      rig.geometry.dispose();
      rig.outline.dispose();
      rig.material.dispose();
      rig.shadow.material.dispose();
      rig.skeleton.dispose();
    },
    [rig],
  );

  useFrame((_, rawDt) => {
    const g = state;
    const now = nowSeconds();
    const dt = Math.min(rawDt, 0.05);
    const [cos, sin] = [Math.cos(g.face), Math.sin(g.face)];
    const ground = floor(g.x, g.y);
    /** Height of the ground next to the golfer: metres to his left and in front of him. */
    const under = (left: number, front: number) => floor(g.x + cos * front - sin * left, g.y + sin * front + cos * left) - ground;

    const stroke = g.act === "address" || g.act === "swing";
    const { far, ahead } = STANCE[gripOf(g.club)];
    const tilt = cart.tilt;
    const goal = poseOf(g, now, { steer: tilt?.steer ?? cart.steer, push: tilt?.dip ?? 0 }, stroke ? clamp(under(ahead, far) + (g.tee ?? 0) * 0.8, -0.3, 0.3) : 0);

    // Whatever he has been doing fades out while the next act already runs at its own pace.
    const key = `${g.act}${g.act === "address" ? `${g.club}${g.back > 0}` : ""}`;
    if (!rig.poses) rig.poses = { now: copy(goal), from: copy(goal), shown: copy(goal) };
    const { now: pose, from, shown } = rig.poses;
    const moved = !(long(g.x - rig.x, g.y - rig.y) < 2);
    if (key !== rig.key) {
      combine(from, pose, goal, (a, b) => (moved ? 0 : a - b));
      rig.since = now;
      rig.key = key;
    }
    const left = 1 - smoothstep((now - rig.since) / (PASSAGE[g.act] ?? 0.3));
    const direct = g.act === "swing" || g.act === "walk" || g.act === "climb" || g.act === "draw" || g.act === "stow" || (g.act === "address" && g.back > 0);
    const rate = direct || moved ? 1 : 1 - Math.exp(-16 * dt);
    combine(shown, goal, from, (a, b) => a + b * left);
    combine(pose, pose, shown, (a, b) => a + (b - a) * rate);
    combine(shown, pose, pose, (a) => a);
    [rig.x, rig.y] = [g.x, g.y];

    // Feet and club feel the ground, unless he sits in the cart or flies through the air.
    const seated = clamp((g.up ?? 0) / FLOOR, 0, 1);
    if (g.act !== "ride" && g.act !== "climb" && g.act !== "triumph") {
      const feet = [shown.footL, shown.footR].map((f) => {
        const h = clamp(under(f[0], f[2]), -0.25, 0.25);
        const slope = clamp((under(f[0] + Math.sin(f[3]) * 0.12, f[2] + Math.cos(f[3]) * 0.12) - h) / 0.12, -0.6, 0.6);
        f[1] += h;
        f[4] -= Math.atan(slope) * (1 - smoothstep((f[1] - h - A) / 0.08));
        return h;
      });
      const sink = Math.min(...feet) * 0.75 + Math.max(...feet) * 0.25;
      shown.hips[1] += Math.min(0, sink);
      settle(shown, under);
    }
    const wink = now % 3.7;
    const blink = wink < 0.13 ? Math.abs(wink / 0.065 - 1) : 1;
    const armed = g.armed !== false && !(g.act === "draw" && g.t < TAKEN * 0.95) && !(g.act === "stow" && g.t > (1 - TAKEN) * 0.78);
    applyPose(rig.bones, shown, headOf(g.club), armed, blink);

    // In the cart he leans with it.
    let y = ground;
    rig.tilt.identity();
    if (tilt && seated > 0) {
      const [dx, dy] = [g.x - cart.x, g.y - cart.y];
      const [cc, cs] = [Math.cos(cart.yaw), Math.sin(cart.yaw)];
      const nose = tilt.nose + Math.tan(tilt.dip);
      const side = tilt.side - Math.tan(tilt.lean);
      y += (tilt.y + nose * (dx * cc + dy * cs) + side * (-dx * cs + dy * cc) - ground) * seated;
      // The same turns as the cart, seen from the golfer who may look elsewhere.
      rig.tilt.setFromEuler(rig.euler.set(Math.atan(side) * seated, cart.yaw, Math.atan(nose) * seated));
      rig.tilt.multiply(rig.still.setFromAxisAngle(UP, -cart.yaw));
    }
    rig.root.position.set(g.x, y + (g.up ?? 0), -g.y);
    rig.root.quaternion.setFromAxisAngle(UP, g.face + Math.PI / 2 + (g.act === "triumph" ? twirl(g.t) : 0)).premultiply(rig.tilt);
    pressAt(rig.shadow, g.x, g.y, floor);
  });

  return <primitive object={rig.root} />;
}

/** The head of the club never dips into the ground, a club used as a cane stands right on it. */
function settle(p: Pose, under: (left: number, front: number) => number): void {
  const len = p.len[0];
  const size = Math.hypot(...p.dir);
  for (let i = 0; i < 2; i++) {
    const tip = p.dir.map((d, k) => p.grip[k] + (d / size) * len);
    const base = clamp(under(tip[0], tip[2]), -0.4, 0.4);
    if (p.rest[0] > 0.9) {
      const h = clamp(p.grip[1] - base - 0.004, 0, len * 0.999);
      const flat = long(p.dir[0], p.dir[2]) || 1;
      const out = Math.sqrt(len * len - h * h);
      [p.dir[0], p.dir[1], p.dir[2]] = [((p.dir[0] / flat) * out) / len * size, (-h / len) * size, ((p.dir[2] / flat) * out) / len * size];
      continue;
    }
    const deep = base + 0.012 - tip[1];
    if (deep <= 0) return;
    for (const v of [p.grip, p.handL, p.handR]) v[1] += deep;
  }
}

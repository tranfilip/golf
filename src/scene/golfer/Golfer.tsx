"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { CartState, GolferState } from "@/game/trip";
import { gripOf } from "@/game/trip";
import { brightMaterial } from "../shapes";
import { pressAt, pressedShadow } from "../shadow";
import { BONES, golferGeometry } from "./body";
import { applyPose, blend, copy, poseOf, twirl, type Pose } from "./pose";

/** The golfer. Reads his state every frame and glides from pose to pose. */
export function Golfer({ state, cart, height }: { state: GolferState; cart: CartState; height(x: number, y: number): number }) {
  const rig = useMemo(() => {
    const geometry = golferGeometry();
    const material = brightMaterial(0.12);
    const shadow = pressedShadow(1);
    const root = new THREE.Group();
    const bones = BONES.map(() => new THREE.Bone());
    const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
    const meshes = [material, shadow.material].map((m) => {
      const mesh = new THREE.SkinnedMesh(geometry, m);
      mesh.frustumCulled = false;
      mesh.bind(skeleton, new THREE.Matrix4());
      return mesh;
    });
    meshes[1].renderOrder = 2;
    root.add(...bones, ...meshes);
    return { geometry, material, shadow, root, bones, skeleton, pose: null as Pose | null, act: "" };
  }, []);
  useEffect(
    () => () => {
      rig.geometry.dispose();
      rig.material.dispose();
      rig.shadow.material.dispose();
      rig.skeleton.dispose();
    },
    [rig],
  );

  useFrame(({ clock }, rawDt) => {
    const g = state;
    const now = clock.elapsedTime;
    const goal = poseOf(g, now, cart.steer);
    // Strokes follow the clock exactly, everything else is smoothed.
    const direct = g.act === "swing" || (g.act === "address" && g.back > 0 && rig.act === "address");
    const rate = g.act === "walk" || g.act === "ride" ? 16 : g.act === "climb" || g.act === "triumph" ? 18 : 11;
    if (!rig.pose) rig.pose = copy(goal);
    else blend(rig.pose, goal, direct ? 1 : 1 - Math.exp(-rate * Math.min(rawDt, 0.05)));
    if (g.act === "address" && g.back > 0) rig.act = "address";
    else if (g.act !== "swing") rig.act = "";
    const wink = now % 3.7;
    const blink = wink < 0.13 ? Math.abs(wink / 0.065 - 1) : 1;
    applyPose(rig.bones, rig.pose, gripOf(g.club), g.armed !== false, blink);
    const ground = height(g.x, g.y);
    rig.root.position.set(g.x, ground + (g.up ?? 0), -g.y);
    rig.root.rotation.y = g.face + Math.PI / 2 + (g.act === "triumph" ? twirl(g.t) : 0);
    pressAt(rig.shadow, g.x, g.y, height);
  });

  return <primitive object={rig.root} />;
}

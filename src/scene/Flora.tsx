"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Theme } from "@/game/course/types";
import { live } from "@/game/live";
import { forGood, takeOff } from "./chip";
import { shapeOf, tuftsOf } from "./groundwork";
import type { Clumps } from "./meadow";
import type { Model } from "./packed";
import { detail } from "./quality";
import { floraMaterial, tuftMaterial } from "./wind";

/** One mesh for every patch of a hole. */
function usePatches<T>(all: T[], shape: (one: T) => THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh[] {
  const patches = useMemo(
    () =>
      all.map((one) => {
        const mesh = new THREE.Mesh(shape(one), mat);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        return mesh;
      }),
    // How they are made never changes.
    [all],
  );
  useEffect(() => () => patches.forEach((p) => takeOff(p.geometry)), [patches]);
  return patches;
}

/** Long grass of the rough. All clumps are copies of one model, one draw call for every patch in sight. */
function Tufts({ tufts, theme }: { tufts: Clumps[]; theme?: Theme }) {
  const kit = forGood("tufts", () => {
    const [clear, reach] = [{ value: new THREE.Vector2() }, { value: new THREE.Vector2() }];
    return { clear, reach, mat: tuftMaterial(reach, clear) };
  });
  const patches = usePatches(tufts, (t) => tuftsOf(t, theme), kit.mat);
  useFrame(() => {
    kit.clear.value.set(live.ball.x, -live.ball.y);
    const { grass, tufts: reach } = detail();
    kit.reach.value.fromArray(reach);
    hideFar(patches, reach[1]);
    for (const { geometry } of patches) (geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(geometry.getAttribute("foot").count * grass);
  });
  return (
    <group>
      {patches.map((p) => (
        <primitive key={p.uuid} object={p} />
      ))}
    </group>
  );
}
/** Skips the patches whose plants are too far away to be seen at all. */
function hideFar(patches: THREE.Mesh[], far: number): void {
  const cam = live.camera;
  for (const p of patches) {
    const { center, radius } = p.geometry.boundingSphere!;
    const x = center.x - cam.x;
    const y = center.z + cam.y;
    const z = center.y - cam.z;
    p.visible = x * x + y * y + z * z < (far + radius) ** 2;
  }
}

/** Grass, flowers, reeds and lilies. Patches further away than the plants can be seen are skipped entirely. */
export function Flora({ plants, tufts, theme }: { plants: Model[]; tufts: Clumps[]; theme?: Theme }) {
  const { reach, mat } = forGood("flora", () => {
    const reach = { value: new THREE.Vector2() };
    return { reach, mat: floraMaterial(reach) };
  });
  const patches = usePatches(plants, shapeOf, mat);
  useFrame(() => {
    const { plants: share, flora } = detail();
    reach.value.fromArray(flora);
    hideFar(patches, flora[1]);
    // The plants stand in the list one after the other, three corners make a triangle.
    for (const { geometry } of patches) geometry.setDrawRange(0, Math.ceil((geometry.getAttribute("position").count / 3) * share) * 3);
  });
  return (
    <group>
      {patches.map((p) => (
        <primitive key={p.uuid} object={p} />
      ))}
      <Tufts tufts={tufts} theme={theme} />
    </group>
  );
}

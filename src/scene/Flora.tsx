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
        mesh.name = "plants";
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

/** Long grass of the rough. All clumps are copies of one model and are drawn in one go, those of a patch only while it is in sight. */
function Tufts({ tufts, theme }: { tufts: Clumps[]; theme?: Theme }) {
  const kit = forGood("tufts", () => {
    const [clear, reach] = [{ value: new THREE.Vector2() }, { value: new THREE.Vector2() }];
    return { clear, reach, mat: tuftMaterial(reach, clear) };
  });
  const all = useMemo(() => {
    const mesh = new THREE.Mesh(tuftsOf(tufts, theme), kit.mat);
    mesh.name = "tufts";
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // The patches out of the picture have been left out already.
    mesh.frustumCulled = false;
    return { mesh, shown: new Float64Array(tufts.length).fill(-1) };
  }, [tufts, theme, kit]);
  useEffect(() => () => takeOff(all.mesh.geometry), [all]);
  // After the camera has been moved, see `Director`.
  useFrame(({ camera }) => {
    kit.clear.value.set(live.ball.x, -live.ball.y);
    const { grass, tufts: reach } = detail();
    kit.reach.value.fromArray(reach);
    camera.updateMatrixWorld();
    EDGES.setFromProjectionMatrix(VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let same = true;
    tufts.forEach(({ look, ball: [x, y, z, r] }, i) => {
      BALL.center.set(x, y, z);
      BALL.radius = r;
      const many = isNear(BALL, reach[1]) && EDGES.intersectsSphere(BALL) ? Math.ceil((look.length / 2) * grass) : 0;
      same &&= all.shown[i] === many;
      all.shown[i] = many;
    });
    if (same) return;
    const { geometry } = all.mesh;
    const [feet, looks] = [geometry.getAttribute("foot"), geometry.getAttribute("look")] as THREE.InstancedBufferAttribute[];
    let used = 0;
    tufts.forEach(({ foot, look }, i) => {
      const many = all.shown[i];
      for (let k = 0; k < many * 4; k++) feet.array[used * 4 + k] = foot[k];
      for (let k = 0; k < many * 2; k++) looks.array[used * 2 + k] = look[k];
      used += many;
    });
    (geometry as THREE.InstancedBufferGeometry).instanceCount = used;
    all.mesh.visible = used > 0;
    for (const data of [feet, looks]) {
      data.clearUpdateRanges();
      data.addUpdateRange(0, used * data.itemSize);
      data.needsUpdate = true;
    }
  });
  return <primitive object={all.mesh} />;
}
const [EDGES, VIEW, BALL] = [new THREE.Frustum(), new THREE.Matrix4(), new THREE.Sphere()];
/** Whether something of a patch is close enough to be seen at all. */
function isNear({ center, radius }: THREE.Sphere, far: number): boolean {
  const cam = live.camera;
  const x = center.x - cam.x;
  const y = center.z + cam.y;
  const z = center.y - cam.z;
  return x * x + y * y + z * z < (far + radius) ** 2;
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
    for (const p of patches) p.visible = isNear(p.geometry.boundingSphere!, flora[1]);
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

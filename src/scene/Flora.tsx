"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Theme } from "@/game/course/types";
import { live } from "@/game/live";
import { forGood, takeOff } from "./chip";
import { shapeOf, tuftBookOf, tuftsOf } from "./groundwork";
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

/**
 * Long grass of the rough. All clumps are copies of one model and are drawn in one go, those of a patch only while it is in
 * sight. The graphics chip knows all of them from the start, and is only told the numbers of those that are to be seen.
 */
function Tufts({ tufts, theme }: { tufts: Clumps[]; theme?: Theme }) {
  const kit = forGood("tufts", () => {
    const book: { value: THREE.Texture | null } = { value: null };
    const [clear, reach] = [{ value: new THREE.Vector2() }, { value: new THREE.Vector2() }];
    return { book, clear, reach, mat: tuftMaterial(book, reach, clear) };
  });
  const all = useMemo(() => {
    const mesh = new THREE.Mesh(tuftsOf(tufts, theme), kit.mat);
    mesh.name = "tufts";
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // The patches out of the picture have been left out already.
    mesh.frustumCulled = false;
    const book = (kit.book.value = tuftBookOf(tufts));
    let from = 0;
    /** Number of the first clump of each patch. */
    const first = tufts.map(({ look }) => (from += look.length / 2) - look.length / 2);
    return { mesh, book, first, shown: new Float64Array(tufts.length).fill(-1) };
  }, [tufts, theme, kit]);
  useEffect(() => () => {
    takeOff(all.mesh.geometry);
    all.book.dispose();
  }, [all]);
  // After the camera has been moved, see `Director`.
  useFrame(({ camera }) => {
    kit.book.value = all.book;
    kit.clear.value.set(live.ball.x, -live.ball.y);
    const { grass, tufts: reach } = detail();
    kit.reach.value.fromArray(reach);
    camera.updateMatrixWorld();
    EDGES.setFromProjectionMatrix(VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let same = true;
    for (let i = 0; i < tufts.length; i++) {
      const { look, ball } = tufts[i];
      BALL.center.set(ball[0], ball[1], ball[2]);
      BALL.radius = ball[3];
      const many = isNear(BALL, reach[1]) && EDGES.intersectsSphere(BALL) ? Math.ceil((look.length / 2) * grass) : 0;
      same &&= all.shown[i] === many;
      all.shown[i] = many;
    }
    if (same) return;
    const geometry = all.mesh.geometry as THREE.InstancedBufferGeometry;
    const numbers = geometry.getAttribute("tuft") as THREE.InstancedBufferAttribute;
    let used = 0;
    for (let i = 0; i < tufts.length; i++) for (let k = 0; k < all.shown[i]; k++) numbers.array[used++] = all.first[i] + k;
    geometry.instanceCount = used;
    all.mesh.visible = used > 0;
    // All of the list, see `Roll` in ledger.ts.
    numbers.needsUpdate = true;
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

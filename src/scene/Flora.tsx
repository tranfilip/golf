"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Theme } from "@/game/course/types";
import { live } from "@/game/live";
import { clump, type Clumps } from "./meadow";
import { modelOut, type Model } from "./packed";
import { floraMaterial, tuftMaterial } from "./wind";

const NEAR = 52;
const FAR = 84;
/** The same for clumps of grass: there are many of them, but nobody can tell them from the ground far away. */
const TUFTS = { near: 40, far: 66 };

/** Long grass of the rough. All clumps are copies of one model, one draw call for every patch in sight. */
function Tufts({ tufts, theme }: { tufts: Clumps[]; theme?: Theme }) {
  const kit = useMemo(() => {
    const clear = { value: new THREE.Vector2() };
    return { clear, model: clump(theme), mat: tuftMaterial(TUFTS.near, TUFTS.far, clear) };
  }, [theme]);
  useEffect(
    () => () => {
      kit.model.dispose();
      kit.mat.dispose();
    },
    [kit],
  );
  const patches = useMemo(
    () =>
      tufts.map(({ foot, look, ball }) => {
        const g = new THREE.InstancedBufferGeometry();
        for (const name of ["position", "normal", "color"]) g.setAttribute(name, kit.model.getAttribute(name));
        g.setIndex(kit.model.index);
        g.setAttribute("foot", new THREE.InstancedBufferAttribute(foot, 4));
        g.setAttribute("look", new THREE.InstancedBufferAttribute(look, 2));
        g.instanceCount = foot.length / 4;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(ball[0], ball[1], ball[2]), ball[3]);
        const mesh = new THREE.Mesh(g, kit.mat);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        return mesh;
      }),
    [tufts, kit],
  );
  useEffect(() => () => patches.forEach((p) => p.geometry.dispose()), [patches]);
  useFrame(() => {
    kit.clear.value.set(live.ball.x, -live.ball.y);
    hideFar(patches, TUFTS.far);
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
  const mat = useMemo(() => floraMaterial(NEAR, FAR), []);
  useEffect(() => () => mat.dispose(), [mat]);
  const patches = useMemo(
    () =>
      plants.map((p) => {
        const mesh = new THREE.Mesh(modelOut(p), mat);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        return mesh;
      }),
    [plants, mat],
  );
  useEffect(() => () => patches.forEach((p) => p.geometry.dispose()), [patches]);
  useFrame(() => hideFar(patches, FAR));
  return (
    <group>
      {patches.map((p) => (
        <primitive key={p.uuid} object={p} />
      ))}
      <Tufts tufts={tufts} theme={theme} />
    </group>
  );
}

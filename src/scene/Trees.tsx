"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { hash2 } from "@/game/geom";
import { live } from "@/game/live";
import { C } from "@/game/palette";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld, Tree } from "@/game/world";
import { build, flatMaterial, rough } from "./shapes";

const MAX_TREES = 620;

function treeGeometries(): THREE.BufferGeometry[] {
  const cone = (r: number, h: number, y: number, tones: readonly [string, string, string], turn: number) => ({
    geo: new THREE.ConeGeometry(r, h, 7), color: tones, at: [0, y, 0] as [number, number, number],
    turn: [0, turn, 0] as [number, number, number],
  });
  const ball = (r: number, at: [number, number, number], tones: readonly [string, string, string], seed: number, tall = 1) => ({
    geo: rough(new THREE.IcosahedronGeometry(1, 1), 0.16, seed), color: tones, at,
    scale: [r, r * tall, r] as [number, number, number],
  });
  const trunk = (r: number, h: number, color: string) => ({
    geo: new THREE.CylinderGeometry(r * 0.72, r, h, 6), color, at: [0, h / 2 - 0.3, 0] as [number, number, number],
  });
  const [s0, s1, s2] = C.spruce;
  return [
    build([
      trunk(0.32, 2, C.bark),
      cone(2.25, 4.2, 3.3, [s0, s0, s1], 0),
      cone(1.8, 3.8, 5.6, [s0, s1, s1], 0.5),
      cone(1.25, 3.4, 8.1, [s0, s1, s2], 1),
    ]),
    build([
      trunk(0.36, 3.4, C.bark),
      ball(2.5, [0, 5, 0], C.leaf, 1, 0.92),
      ball(1.7, [1.2, 6.5, 0.5], C.leaf, 2, 0.9),
      ball(1.5, [-1.1, 6.2, -0.7], C.leaf, 3, 0.95),
    ]),
    build([
      trunk(0.2, 4.6, C.birchBark),
      { geo: new THREE.CylinderGeometry(0.185, 0.195, 0.24, 6), color: C.ink, at: [0, 1.3, 0] },
      { geo: new THREE.CylinderGeometry(0.175, 0.185, 0.18, 6), color: C.ink, at: [0, 2.2, 0] },
      ball(1.65, [0, 5.6, 0], C.birch, 4, 1.5),
      ball(1.05, [0.5, 7.7, 0.2], C.birch, 5, 1.3),
    ]),
    build([ball(1.15, [0, 0.75, 0], C.bush, 6, 0.85), ball(0.8, [0.85, 0.55, 0.35], C.bush, 7, 0.85)]),
  ];
}

type Slot = { tree: Tree; mesh: THREE.InstancedMesh; index: number; turn: number; show: number };

/** All trees of the hole in four instanced meshes. Those that block the view shrink away. */
export function Trees({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const kit = useMemo(() => ({ geos: treeGeometries(), mat: flatMaterial() }), []);
  useEffect(
    () => () => {
      kit.geos.forEach((g) => g.dispose());
      kit.mat.dispose();
    },
    [kit],
  );

  const { meshes, slots } = useMemo(() => {
    const chosen = world.trees
      .map((tree) => ({ tree, d: world.lineDistance(tree.x, tree.y) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_TREES)
      .map((t) => t.tree);
    const slots: Slot[] = [];
    const tint = new THREE.Color();
    const meshes = kit.geos.map((geo, kind) => {
      const list = chosen.filter((t) => t.kind === kind);
      const mesh = new THREE.InstancedMesh(geo, kit.mat, Math.max(1, list.length));
      mesh.count = list.length;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      list.forEach((tree, index) => {
        const h = hash2(Math.round(tree.x * 3), Math.round(tree.y * 3));
        const slot: Slot = { tree, mesh, index, turn: h * 6.28, show: 1 };
        write(slot, terrain);
        const v = 0.9 + hash2(Math.round(tree.x), Math.round(tree.y), 4) * 0.2;
        mesh.setColorAt(index, tint.setRGB(v * (0.94 + h * 0.14), v, v * (0.92 + h * 0.1)));
        slots.push(slot);
      });
      return mesh;
    });
    return { meshes, slots };
  }, [world, terrain, kit]);
  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes]);

  useFrame((_, dt) => {
    const cam = live.camera;
    const { x: bx, y: by, z: bz } = live.ball;
    const dx = bx - cam.x;
    const dy = by - cam.y;
    const len2 = dx * dx + dy * dy || 1;
    for (const s of slots) {
      const { tree } = s;
      const t = ((tree.x - cam.x) * dx + (tree.y - cam.y) * dy) / len2;
      let hide = false;
      if (t > -0.3 && t < 1.12) {
        const c = Math.min(1, Math.max(0, t));
        const side = Math.hypot(tree.x - cam.x - dx * c, tree.y - cam.y - dy * c);
        const sight = cam.z + (bz - cam.z) * c;
        const wide = tree.kind === 3 ? 1.4 : 3.2 * tree.s;
        hide = side < wide + 1 && sight < tree.z + (tree.kind === 3 ? 2 : 10.5) * tree.s;
      }
      const goal = hide ? 0 : 1;
      if (s.show === goal) continue;
      const step = dt * 5;
      s.show = goal > s.show ? Math.min(1, s.show + step) : Math.max(0, s.show - step);
      write(s, terrain);
      s.mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </group>
  );
}

const dummy = new THREE.Object3D();
function write(s: Slot, terrain: Terrain) {
  const k = Math.max(0.0001, s.tree.s * s.show);
  dummy.position.set(s.tree.x, terrain.heightAt(s.tree.x, s.tree.y) - 0.05, -s.tree.y);
  dummy.rotation.set(0, s.turn, 0);
  dummy.scale.set(k, k, k);
  dummy.updateMatrix();
  s.mesh.setMatrixAt(s.index, dummy.matrix);
}

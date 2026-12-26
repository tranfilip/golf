"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { MOWN, PLOT, TALL, type Lawn as Grass } from "@/game/lawn";
import { live } from "@/game/live";
import { clamp } from "@/game/geom";
import type { Terrain } from "@/game/terrain";
import { bladeMaterial, levelOf, nest, nestOf, relief, squareOf, standing, WIDER, type Reach } from "./blades";
import { forGood } from "./chip";
import { heightsOf } from "./groundwork";
import { DETAIL, detail } from "./quality";
import { fields } from "./sward";

/** All squares of one kind of grass: shapes for every distance, and as many meshes as there are squares in sight. */
type Field = { side: number; most: number; reach: Reach; shapes: THREE.InstancedBufferGeometry[]; mat: THREE.Material; pool: THREE.Mesh[] };
function field(kind: "blades" | "stalks"): Field {
  const reach = kind === "blades" ? fields.uReach : { value: new THREE.Vector2(1, 2) };
  const [most] = DETAIL.high[kind];
  return { side: kind === "blades" ? PLOT : PLOT * WIDER, most, reach, shapes: squareOf(kind, most), mat: bladeMaterial(kind, reach), pool: [] };
}
const kit = () => {
  const around = new THREE.Mesh(nestOf(), bladeMaterial("nest", { value: new THREE.Vector2(1, 2) }));
  around.frustumCulled = false;
  around.receiveShadow = true;
  return { blades: field("blades"), stalks: field("stalks"), around, group: new THREE.Group() };
};

/** Puts a mesh on every square within reach that has such grass. Goes through all of them for every picture, so it must not leave anything behind. */
function spread(f: Field, group: THREE.Group, amount: readonly [number, number, number], grass: Grass, terrain: Terrain, kind: number): void {
  const many = amount[0];
  const near = amount[1];
  const far = amount[2];
  const { shore: { x: x0, y: y0 } } = terrain;
  const { plots, across } = grass;
  const { side, pool } = f;
  const wide = side / PLOT;
  const rows = plots.length / across;
  const { x, y, z } = live.camera;
  // Fewer blades near the camera means that they begin to thin out earlier.
  const full = near * Math.sqrt(many / f.most);
  f.reach.value.set(full, far);
  let used = 0;
  const i0 = Math.max(0, Math.floor((x - far - x0) / side));
  const i1 = Math.min(Math.ceil(across / wide) - 1, Math.floor((x + far - x0) / side));
  const j0 = Math.max(0, Math.floor((y - far - y0) / side));
  const j1 = Math.min(Math.ceil(rows / wide) - 1, Math.floor((y + far - y0) / side));
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      let grows = 0;
      for (let v = j * wide; v < Math.min(rows, (j + 1) * wide); v++) for (let u = i * wide; u < Math.min(across, (i + 1) * wide); u++) grows |= plots[v * across + u];
      if (!(grows & kind)) continue;
      const px = x0 + i * side;
      const py = y0 + j * side;
      const dx = x - clamp(x, px, px + side);
      const dy = y - clamp(y, py, py + side);
      const flat = dx * dx + dy * dy;
      if (flat > far * far) continue;
      const ground = terrain.heightAt(px + side / 2, py + side / 2);
      // Slopes may bring it closer.
      const away = Math.sqrt(flat + Math.max(0, Math.abs(z - ground) - side * 0.3) ** 2);
      if (away > far) continue;
      const mesh = (pool[used] ??= square(f, group));
      used++;
      mesh.geometry = f.shapes[levelOf((full / Math.max(full, away)) ** 2)];
      mesh.position.set(px, ground, -py);
      mesh.updateMatrixWorld();
      mesh.visible = true;
    }
  for (let i = used; i < pool.length; i++) pool[i].visible = false;
}
function square({ shapes, mat }: Field, group: THREE.Group): THREE.Mesh {
  const mesh = new THREE.Mesh(shapes[0], mat);
  mesh.receiveShadow = true;
  // Before the ground, which then has nothing to paint behind them.
  mesh.renderOrder = -1;
  group.add(mesh);
  return mesh;
}

/** Rough, first cut and tall grass around the camera. Everything on it is the same on every hole, only the maps differ. */
export function Lawn({ terrain, lawn }: { terrain: Terrain; lawn: Grass }) {
  const { blades, stalks, around, group } = forGood("lawn", kit);
  const heights = useMemo(() => heightsOf(lawn, terrain.shore), [lawn, terrain]);
  useLayoutEffect(() => {
    relief.uHeights.value = heights;
    relief.uLevel.value.set(lawn.low, lawn.unit);
    return () => heights.dispose();
  }, [heights, lawn]);
  useLayoutEffect(() => {
    // One of each is always there, so that the shaders can be made ahead.
    for (const f of [blades, stalks]) f.pool[0] ??= square(f, group);
  }, [blades, stalks, group]);
  useEffect(() => () => void (nest.uHeld.value.y = 0), []);
  useFrame(() => {
    const now = detail();
    spread(blades, group, now.blades, lawn, terrain, MOWN);
    spread(stalks, group, now.stalks, lawn, terrain, TALL);
    around.visible = nest.uHeld.value.y > 0.02;
    const { golfer, cart } = live;
    standing.uBodies.value[0].set(golfer.x, golfer.y, 0.95, 0.2);
    standing.uBodies.value[1].set(cart.x, cart.y, 0.75, 0.62);
  });
  return (
    <group>
      <primitive object={group} />
      <primitive object={around} />
    </group>
  );
}

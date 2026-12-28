"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { MOWN, PLOT, TALL, type Lawn as Grass } from "@/game/lawn";
import { live } from "@/game/live";
import { clamp } from "@/game/geom";
import type { Terrain } from "@/game/terrain";
import { bladeMaterial, handfulOf, levelOf, nest, nestOf, relief, squareOf, standing, WIDER, type Bunch, type Reach, type Share } from "./blades";
import { forGood } from "./chip";
import { heightsOf } from "./groundwork";
import { DETAIL, detail } from "./quality";
import { fields } from "./sward";

/** All squares of one kind of grass. `next` holds the number of each of those in sight, its level and where it begins with the height of the ground, the closest ones first. `now` is what is being drawn. */
type Field = { side: number; many: number; reach: Reach; levels: Share[]; bunches: (Bunch & { mesh: THREE.Mesh; used: number })[]; used: number; rings: Uint8Array; next: Float32Array; now: Float32Array };
function field(kind: "blades" | "stalks", group: THREE.Group): Field {
  const reach = kind === "blades" ? fields.uReach : { value: new THREE.Vector2(1, 2) };
  const [many, , far] = DETAIL.high[kind];
  const side = kind === "blades" ? PLOT : PLOT * WIDER;
  const most = Math.ceil((2 * far) / side + 1) ** 2;
  const { seeds, levels, bunches } = squareOf(kind, many, most);
  const mat = bladeMaterial(kind, reach, seeds);
  return {
    side, many, reach, levels, used: 0, rings: new Uint8Array(most), next: new Float32Array(most * SIZE), now: new Float32Array(most * SIZE + 1),
    bunches: bunches.map((bunch) => {
      const mesh = new THREE.Mesh(bunch.shape, mat);
      mesh.name = kind;
      mesh.receiveShadow = true;
      // Before the ground, which then has nothing to paint behind them.
      mesh.renderOrder = -1;
      // The squares out of the picture have been left out already.
      mesh.frustumCulled = false;
      group.add(mesh);
      return { ...bunch, mesh, used: 0 };
    }),
  };
}
const kit = () => {
  const around = new THREE.Mesh(nestOf(), bladeMaterial("nest", { value: new THREE.Vector2(1, 2) }));
  around.name = "nest";
  around.frustumCulled = false;
  around.receiveShadow = true;
  const group = new THREE.Group();
  return { blades: field("blades", group), stalks: field("stalks", group), around, group };
};

const [EDGES, VIEW, BALL] = [new THREE.Frustum(), new THREE.Matrix4(), new THREE.Sphere()];
/** Finds every square within reach and in the picture that has such grass. Goes through all of them for every picture, so it must not leave anything behind. */
function spread(f: Field, amount: readonly [number, number, number], grass: Grass, terrain: Terrain, kind: number): void {
  const many = amount[0];
  const near = amount[1];
  const far = amount[2];
  const { shore: { x: x0, y: y0 } } = terrain;
  const { plots, across } = grass;
  const { side } = f;
  const wide = side / PLOT;
  const rows = plots.length / across;
  const { x, y, z } = live.camera;
  // Fewer blades near the camera means that they begin to thin out earlier.
  const full = near * Math.sqrt(many / f.many);
  f.reach.value.set(full, far);
  f.used = 0;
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
      // Hills go up and down within a square.
      BALL.center.set(px + side / 2, ground + 0.4, -py - side / 2);
      BALL.radius = side * 0.71 + 1.3;
      if (EDGES.intersectsSphere(BALL)) put(f, j * Math.ceil(across / wide) + i, levelOf((full / Math.max(full, away)) ** 2), px, ground, py, away / side);
    }
  show(f);
}
/** The closer a square is, the earlier it gets drawn. What stands behind it is not painted then. */
function put(f: Field, square: number, level: number, px: number, ground: number, py: number, away: number): void {
  const { next, rings } = f;
  const ring = Math.floor(away);
  let at = f.used++;
  for (; at > 0 && rings[at - 1] > ring; at--) {
    rings[at] = rings[at - 1];
    next.copyWithin(at * SIZE, (at - 1) * SIZE, at * SIZE);
  }
  rings[at] = ring;
  const k = at * SIZE;
  next[k] = square;
  next[k + 1] = level;
  next[k + 2] = px;
  next[k + 3] = ground;
  next[k + 4] = py;
}
/** Tells the graphics chip where the tufts stand. Mostly the camera stands still or the same squares stay in the picture, then there is nothing to tell. */
function show({ used, next, now, levels, bunches }: Field): void {
  let same = now[used * SIZE] === END;
  for (let i = 0; i < used * SIZE && same; i++) same = now[i] === next[i];
  if (same) return;
  for (let i = 0; i < used * SIZE; i++) now[i] = next[i];
  now[used * SIZE] = END;
  for (const bunch of bunches) bunch.used = 0;
  for (let i = 0; i < used * SIZE; i += SIZE) {
    const { bunch, handfuls } = levels[next[i + 1]];
    const b = bunches[bunch];
    if (!b.used) b.mesh.position.set(next[i + 2], next[i + 3], -next[i + 4]);
    for (let k = 0; k < handfuls; k++) b.plots.array[b.used++] = handfulOf(next[i], k, b.handful);
  }
  for (const { mesh, shape, plots, handful, used } of bunches) {
    mesh.visible = used > 0;
    if (!used) continue;
    shape.instanceCount = used * handful;
    // All of the list, see `Roll` in ledger.ts.
    plots.needsUpdate = true;
  }
}
/** Numbers for each square in `next` and `now`. */
const SIZE = 5;
/** Comes after the last square of `now`. */
const END = -1e9;

/** Rough, first cut and tall grass around the camera. Everything on it is the same on every hole, only the maps differ. */
export function Lawn({ terrain, lawn }: { terrain: Terrain; lawn: Grass }) {
  const { blades, stalks, around, group } = forGood("lawn", kit);
  const heights = useMemo(() => heightsOf(lawn, terrain.shore), [lawn, terrain]);
  useLayoutEffect(() => {
    relief.uHeights.value = heights;
    relief.uLevel.value.set(lawn.low, lawn.unit);
    return () => heights.dispose();
  }, [heights, lawn]);
  useEffect(() => () => void (nest.uHeld.value.y = 0), []);
  // After the camera has been moved, see `Director`.
  useFrame(({ camera }) => {
    const now = detail();
    camera.updateMatrixWorld();
    EDGES.setFromProjectionMatrix(VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    spread(blades, now.blades, lawn, terrain, MOWN);
    spread(stalks, now.stalks, lawn, terrain, TALL);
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

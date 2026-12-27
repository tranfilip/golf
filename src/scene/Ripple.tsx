"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { lerp } from "@/game/geom";
import { nowSeconds } from "@/game/live";
import { C } from "@/game/palette";
import { CUP_RADIUS } from "@/game/physics";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { UNTOUCHED } from "./film";

/** Most rings that follow each other. */
const RINGS = 3;
const CORNERS = 64;
/** Radius of a ring when it leaves the rim of the cup and when it is gone, and how wide its line is, in metres. */
const FROM = CUP_RADIUS * 1.1;
const TO = 0.75;
const LINE = 0.03;
/** Height above the ground, as low as the shadow of the ball. */
const LIFT = 0.02;
/** Seconds a ring takes, and seconds from one to the next. */
const LASTS = 0.6;
const APART = 0.15;

/** `at` is the time, `x` and `y` the place, null for the cup. `size` is that of the rings compared to those around the cup. */
const run = { at: -Infinity, rings: 0, x: null as number | null, y: 0, size: 1 };
/** Sends rings out of the cup over the green, the first one in this very picture. */
export const ripple = (rings: number) => void Object.assign(run, { at: nowSeconds(), rings, x: null, size: 1 });
/** The same on the water of a puddle, where the ball has met it. */
export const rippleAt = (x: number, y: number, rings: number, size: number) => void Object.assign(run, { at: nowSeconds(), rings, x, y, size });

/** Thin rings that spread from the cup like on water when the ball drops, or over a puddle. They are there from the start and only wait, hidden, for their moment. */
export function Ripple({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const { group, rings } = useMemo(() => {
    const index: number[] = [];
    for (let i = 0; i < CORNERS; i++) {
      const [a, b] = [2 * i, 2 * ((i + 1) % CORNERS)];
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const group = new THREE.Group();
    const rings = Array.from({ length: RINGS }, () => {
      const at = new THREE.BufferAttribute(new Float32Array(CORNERS * 6), 3).setUsage(THREE.DynamicDrawUsage);
      const geometry = new THREE.BufferGeometry().setAttribute("position", at).setIndex(index);
      const material = new THREE.MeshBasicMaterial({ color: C.white, transparent: true, fog: false, ...UNTOUCHED, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = "ripple";
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      mesh.visible = false;
      group.add(mesh);
      return { mesh, at, geometry, material };
    });
    return { group, rings };
  }, []);
  useEffect(
    () => () => {
      for (const { geometry, material } of rings) {
        geometry.dispose();
        material.dispose();
      }
    },
    [rings],
  );

  useFrame(() => {
    const age = nowSeconds() - run.at;
    const [px, py] = run.x === null ? world.hole.pin : [run.x, run.y];
    for (let n = 0; n < rings.length; n++) {
      const { mesh, at, material } = rings[n];
      const t = (age - n * APART) / LASTS;
      mesh.visible = n < run.rings && t >= 0 && t < 1;
      if (!mesh.visible) continue;
      material.opacity = (1 - t) * (run.x === null ? 1 : 0.6);
      // Quick at first, then slower and slower.
      const r = lerp(FROM, TO, 1 - (1 - t) ** 2) * run.size;
      // Every corner lies on the ground as it is drawn, so the ring follows the slope of the green.
      for (let i = 0; i < CORNERS; i++) {
        const a = (i / CORNERS) * Math.PI * 2;
        for (let k = 0; k < 2; k++) {
          const x = px + Math.cos(a) * (r + k * LINE);
          const y = py + Math.sin(a) * (r + k * LINE);
          at.setXYZ(2 * i + k, x, terrain.topAt(x, y) + LIFT, -y);
        }
      }
      at.needsUpdate = true;
    }
  });
  return <primitive object={group} />;
}

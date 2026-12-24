"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { long, smoothstep } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { C } from "@/game/palette";
import { useGame } from "@/game/store";
import { zoneOf, type Zone } from "@/game/stroke";
import type { HoleWorld } from "@/game/world";
import { useSettings } from "@/lib/settings";
import { ballSize } from "./lie";

/** Points of the ribbon, the last one is always the ball itself. */
const POINTS = 420;
/** Metres between two points. Together they are enough for the longest shot. */
const GAP = 0.8;
/** Seconds the whole ribbon stays after the ball has come down, and how long it then takes to fade. */
const STAY = 1.8;
const FADE = 1;
/** Seconds from the moment the ball has come down until nothing is left of the ribbon. */
export const TRACE_SECONDS = STAY + FADE;
const OPACITY = 0.92;
/** Half of its width as a share of the distance to the camera, so it is as easy to see far away as it is close by. */
const HALF = 0.0034;
/** Metres over which it grows from a point to its full width. */
const TIP = 14;

const COLOR: Record<Zone, string> = { perfect: C.trail, hook: C.yellow, slice: C.yellow, wildLeft: C.red, wildRight: C.red };

/** Ribbon along the whole flight of the ball. Its colour tells what became of the stroke, the same as the direction bar. */
export function Tracer({ world }: { world: HoleWorld }) {
  const mesh = useRef<THREE.Mesh>(null);
  const kit = useMemo(() => {
    const ribbon = new THREE.BufferGeometry();
    ribbon.setAttribute("position", new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < POINTS - 1; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    ribbon.setIndex(index);
    return { ribbon, material: new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, fog: false }) };
  }, []);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);
  const way = useRef({ world: null as HoleWorld | null, sim: null as typeof live.sim, at: new Float32Array(POINTS * 3), n: 0, from: 0, landed: 0 });
  const tmp = useMemo(() => ({ dir: new THREE.Vector3(), eye: new THREE.Vector3(), side: new THREE.Vector3() }), []);

  useFrame(({ camera }) => {
    const m = mesh.current;
    if (!m) return;
    const w = way.current;
    const { at } = w;
    const { sim } = live;
    if (w.world !== world) {
      w.world = world;
      w.n = 0;
    }
    if (sim && sim !== w.sim) {
      // A new stroke. The colour has to be kept, the bar is back in the middle before the ribbon is gone.
      w.n = w.landed = 0;
      kit.material.color.set(COLOR[zoneOf(useGame.getState().sway)]);
    }
    w.sim = sim;
    if (sim && !sim.rolling && !sim.captured) {
      const { x, y } = live.ball;
      const z = live.ball.z + ballSize(x, y, live.ball.z);
      const last = 3 * (w.n - 2);
      // The newest point travels with the ball until it is far enough from the one before.
      if (w.n < 2 || (w.n < POINTS && long(long(x - at[last], y - at[last + 1]), z - at[last + 2]) > GAP)) w.n++;
      const i = 3 * (w.n - 1);
      at[i] = x;
      at[i + 1] = y;
      at[i + 2] = z;
    }
    const now = nowSeconds();
    // A ball that ends in water is gone the moment it comes down.
    if (w.n && !w.landed && (!sim || sim.landed)) w.landed = now;
    const left = w.landed ? 1 - smoothstep((now - w.landed - STAY) / FADE) : 1;
    if (left <= 0) w.n = 0;
    m.visible = w.n > 2 && useSettings.getState().tracer && !live.still;
    if (!m.visible) return;
    kit.material.opacity = OPACITY * left;

    const pos = kit.ribbon.getAttribute("position") as THREE.BufferAttribute;
    const { dir, eye, side } = tmp;
    for (let i = 0; i < w.n; i++) {
      const [p, a, b] = [3 * i, 3 * Math.max(0, i - 1), 3 * Math.min(w.n - 1, i + 1)];
      dir.set(at[b] - at[a], at[b + 2] - at[a + 2], at[a + 1] - at[b + 1]);
      eye.set(camera.position.x - at[p], camera.position.y - at[p + 2], camera.position.z + at[p + 1]);
      const half = eye.length() * HALF * Math.min(1, (i * GAP) / TIP);
      side.crossVectors(dir, eye).normalize().multiplyScalar(half);
      pos.setXYZ(2 * i, at[p] + side.x, at[p + 2] + side.y, side.z - at[p + 1]);
      pos.setXYZ(2 * i + 1, at[p] - side.x, at[p + 2] - side.y, -side.z - at[p + 1]);
    }
    kit.ribbon.setDrawRange(0, 6 * (w.n - 1));
    pos.needsUpdate = true;
  });

  return <mesh ref={mesh} geometry={kit.ribbon} material={kit.material} frustumCulled={false} renderOrder={3} visible={false} />;
}

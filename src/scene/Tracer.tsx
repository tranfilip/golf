"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { live, nowSeconds } from "@/game/live";
import { C } from "@/game/palette";
import { isAiming, useGame } from "@/game/store";
import { zoneOf, type Zone } from "@/game/stroke";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { useSettings } from "@/lib/settings";
import { UNTOUCHED } from "./film";
import { ballSize } from "./lie";
import { POINTS, ribbon, Trace } from "./trace";

const COLOR: Record<Zone, string> = { perfect: C.trail, hook: C.yellow, slice: C.yellow, wildLeft: C.red, wildRight: C.red };

/** Line along the flight of the ball, like on television. Its colour tells what became of the stroke, the same as the direction bar. */
export function Tracer({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const mesh = useRef<THREE.Mesh>(null);
  const kit = useMemo(() => {
    const band = new THREE.BufferGeometry();
    band.setAttribute("position", new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < POINTS - 1; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    band.setIndex(index);
    return { band, material: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.92, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, fog: false, ...UNTOUCHED }) };
  }, []);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);
  const trace = useMemo(() => new Trace(), []);
  const now = useRef({ world: null as HoleWorld | null, sim: null as typeof live.sim });

  useFrame(({ camera, size }) => {
    const m = mesh.current;
    if (!m) return;
    const was = now.current;
    if (was.world !== world) {
      was.world = world;
      was.sim = null;
      trace.clear();
    }
    if (live.sim && live.sim !== was.sim) {
      // The colour has to be kept, the bar is back in the middle before the line is gone.
      kit.material.color.set(COLOR[zoneOf(useGame.getState().sway)]);
      trace.clear();
      // A putt never flies.
      if (live.sim.rolling) trace.land(0, 0, 0, 0);
      was.sim = live.sim;
    }
    // A shot that has been called off in the middle of its flight never lands.
    if (was.sim && !live.sim && trace.landed === null && isAiming(useGame.getState().phase)) {
      was.sim = null;
      trace.clear();
    }
    const { sim } = was;
    const time = nowSeconds();
    if (sim && trace.landed === null) {
      const { ball } = live;
      // Through the middle of the ball as it is drawn.
      if (sim.landed) {
        const [x, y] = sim.landed;
        const z = terrain.topAt(x, y);
        trace.land(x, y, z + ballSize(x, y, z), time);
      } else if (live.sim) trace.follow(ball.x, ball.y, ball.z + ballSize(ball.x, ball.y, ball.z));
    }
    const start = trace.start(time);
    m.visible = trace.n > 1 && start < trace.n - 1 && useSettings.getState().tracer && !live.still;
    if (!m.visible) return;
    const pos = kit.band.getAttribute("position") as THREE.BufferAttribute;
    const first = ribbon(pos, trace, start, camera as THREE.PerspectiveCamera, size.height);
    kit.band.setDrawRange(6 * first, 6 * (trace.n - 1 - first));
    pos.needsUpdate = true;
    // The corners are given in the frame of the camera.
    m.matrix.copy(camera.matrixWorld);
    m.matrixWorldNeedsUpdate = true;
  });

  return <mesh name="tracer" ref={mesh} geometry={kit.band} material={kit.material} matrixAutoUpdate={false} frustumCulled={false} renderOrder={3} visible={false} />;
}

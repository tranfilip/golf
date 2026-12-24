"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clamp, long } from "@/game/geom";
import { live, swayNow } from "@/game/live";
import { C } from "@/game/palette";
import { isAiming, useGame } from "@/game/store";
import type { Terrain } from "@/game/terrain";
import { drawAlways } from "./shapes";

const DOTS = 24;
/** A putt shows only its beginning: this share of the way, at least and at most so many metres. The rest has to be read. */
const PUTT = { share: 0.38, min: 0.8, max: 3 };

const far = (a: readonly number[], b: readonly number[]) => long(long(a[0] - b[0], a[1] - b[1]), a[2] - b[2]);

/**
 * Dotted path of the coming shot and a ring where the ball should land. While the line swings, all of it swings.
 * A putt has a small ring at the point it is aimed at instead, that one stays where the player has put it.
 */
export function Guide({ terrain }: { terrain: Terrain }) {
  const ring = useRef<THREE.Group>(null);
  const small = useRef<THREE.Mesh>(null);
  const kit = useMemo(() => {
    const dotMat = new THREE.MeshBasicMaterial({ color: C.white, depthTest: true, fog: false });
    const dots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), dotMat, DOTS);
    drawAlways(dots);
    const over = { depthTest: false, transparent: true, fog: false } as const;
    return {
      dots, dotMat,
      ring: new THREE.RingGeometry(0.72, 1, 48).rotateX(-Math.PI / 2),
      core: new THREE.CircleGeometry(0.26, 24).rotateX(-Math.PI / 2),
      ringMat: new THREE.MeshBasicMaterial({ color: C.yellow, ...over }),
      /** For putts: a stronger line, as white as the dots. */
      small: new THREE.RingGeometry(0.62, 1, 48).rotateX(-Math.PI / 2),
      smallMat: new THREE.MeshBasicMaterial({ color: C.white, ...over }),
    };
  }, []);
  useEffect(
    () => () => {
      kit.dots.geometry.dispose();
      kit.dots.dispose();
      for (const k of [kit.dotMat, kit.ring, kit.core, kit.ringMat, kit.small, kit.smallMat]) k.dispose();
    },
    [kit],
  );
  const o = useMemo(() => new THREE.Object3D(), []);
  const lengths = useRef<number[]>([]);

  useFrame(({ clock }) => {
    const { phase, overview, look } = useGame.getState();
    const still = live.guide;
    const show = isAiming(phase) && !!still && !live.still;
    const guide = show && phase === "line" ? look(swayNow()) : still;
    if (guide && phase === "line" && live.landing) live.landing = guide.land;
    kit.dots.visible = show;
    if (ring.current) ring.current.visible = show && !!live.landing;
    if (small.current) small.current.visible = show && !!live.target;
    if (!show || !guide) return;
    const { path } = guide;
    const putt = !live.landing;

    // Even spacing along the path, drifting forward to show the direction.
    let total = 0;
    const sums = lengths.current;
    sums.length = 0;
    sums.push(0);
    for (let i = 1; i < path.length; i++) {
      total += far(path[i], path[i - 1]);
      sums.push(total);
    }
    if (putt) total = Math.min(total, clamp(total * PUTT.share, PUTT.min, PUTT.max));
    const count = putt ? Math.min(DOTS, Math.max(4, Math.round(total / 0.28))) : DOTS - 5;
    const gap = total / count;
    const drift = (clock.elapsedTime * 0.7) % 1;
    let j = 1;
    for (let i = 0; i < DOTS; i++) {
      const s = (i + drift) * gap;
      let size = 0;
      if (i < count && s <= total) {
        while (j < path.length - 1 && sums[j] < s) j++;
        const t = (s - sums[j - 1]) / (sums[j] - sums[j - 1] || 1);
        const a = path[j - 1];
        const b = path[j];
        const x = a[0] + (b[0] - a[0]) * t;
        const y = a[1] + (b[1] - a[1]) * t;
        const z = putt ? terrain.topAt(x, y) + 0.05 : a[2] + (b[2] - a[2]) * t;
        const d = long(long(live.camera.x - x, live.camera.y - y), live.camera.z - z);
        size = d * (putt ? 0.0036 : 0.0042) * Math.min(1, s / gap, (total - s) / gap + 0.25);
        o.position.set(x, z, -y);
      }
      o.scale.setScalar(Math.max(0, size));
      o.updateMatrix();
      kit.dots.setMatrixAt(i, o.matrix);
    }
    kit.dots.instanceMatrix.needsUpdate = true;

    const goal = live.landing ?? live.target;
    const mark = live.landing ? ring.current : small.current;
    if (mark && goal) {
      const [x, y] = goal;
      const z = terrain.heightAt(x, y);
      const d = long(long(live.camera.x - x, live.camera.y - y), live.camera.z - z);
      const s = d * (putt ? 0.02 : overview ? 0.018 : 0.024) * (1 + 0.06 * Math.sin(clock.elapsedTime * 4));
      mark.position.set(x, z + (putt ? 0.02 : 0.15), -y);
      mark.scale.setScalar(s);
    }
  });

  return (
    <group>
      <primitive object={kit.dots} />
      <group ref={ring} renderOrder={5}>
        <mesh geometry={kit.ring} material={kit.ringMat} renderOrder={5} />
        <mesh geometry={kit.core} material={kit.ringMat} renderOrder={5} />
      </group>
      <mesh ref={small} geometry={kit.small} material={kit.smallMat} renderOrder={5} />
    </group>
  );
}

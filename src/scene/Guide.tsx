"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clubById } from "@/game/clubs";
import { long } from "@/game/geom";
import { live, swayNow } from "@/game/live";
import { C } from "@/game/palette";
import { isAiming, useGame } from "@/game/store";
import { drift } from "@/game/stroke";
import type { Terrain } from "@/game/terrain";
import { UNTOUCHED } from "./film";
import { drawAlways } from "./shapes";

const DOTS = 24;
/** The end of the line and the ring around it lie this high above the ground, in metres. */
const LIFT = 0.05;
const UP = new THREE.Vector3(0, 1, 0);

const far = (a: readonly number[], b: readonly number[]) => long(long(a[0] - b[0], a[1] - b[1]), a[2] - b[2]);

/**
 * Dotted path of the coming shot and a ring flat on the ground around its last point. While the line swings, all of it swings.
 * A flying ball gets a ring where it should land. A putt has a small one at the point it is aimed at, and the line runs straight
 * there: where the green takes the ball has to be read.
 */
export function Guide({ terrain }: { terrain: Terrain }) {
  const ring = useRef<THREE.Group>(null);
  const small = useRef<THREE.Mesh>(null);
  const kit = useMemo(() => {
    const dotMat = new THREE.MeshBasicMaterial({ color: C.white, depthTest: true, fog: false, ...UNTOUCHED });
    const dots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), dotMat, DOTS);
    dots.name = "aim-dots";
    drawAlways(dots);
    // On ground that falls away from the camera the ring is seen from below.
    const over = { depthTest: false, transparent: true, fog: false, side: THREE.DoubleSide, forceSinglePass: true, ...UNTOUCHED } as const;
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
  const normal = useMemo(() => new THREE.Vector3(), []);
  /** Last point of the line, and the whole line of a putt. */
  const tip = useMemo<[number, number, number]>(() => [0, 0, 0], []);
  const straight = useMemo<[number, number, number][]>(() => [[0, 0, 0], tip], [tip]);

  useFrame(({ clock }) => {
    const { phase, overview, look, sway } = useGame.getState();
    const still = live.guide;
    const show = isAiming(phase) && !!still && !live.still;
    const putt = !live.landing;
    const guide = show && phase === "line" && !putt ? look(swayNow()) : still;
    if (guide && phase === "line" && live.landing) live.landing = guide.land;
    kit.dots.visible = show;
    if (ring.current) ring.current.visible = show && !!live.landing;
    if (small.current) small.current.visible = show && !!live.target;
    const goal = live.landing ?? live.target;
    if (!show || !guide || !goal) return;
    [tip[0], tip[1]] = goal;
    if (putt) {
      const { x, y, z } = live.ball;
      // Turned around the ball by as much as the stroke will be, see `strike`.
      const off = drift(phase === "line" ? swayNow() : phase === "aim" ? 0 : sway) * clubById("putter").push * (Math.PI / 180);
      const [c, s] = [Math.cos(off), Math.sin(off)];
      const [dx, dy] = [goal[0] - x, goal[1] - y];
      tip[0] = x + dx * c - dy * s;
      tip[1] = y + dx * s + dy * c;
      straight[0][0] = x;
      straight[0][1] = y;
      straight[0][2] = z;
    }
    // The flight knows the ground as it is, the picture draws it in facets. The line ends on what is seen.
    tip[2] = terrain.topAt(tip[0], tip[1]) + LIFT;
    const path = putt ? straight : guide.path;
    const last = path.length - 1;
    const point = (i: number) => (i === last ? tip : path[i]);

    // Even spacing along the path, drifting forward to show the direction.
    let total = 0;
    const sums = lengths.current;
    sums.length = 0;
    sums.push(0);
    for (let i = 1; i < path.length; i++) {
      total += far(point(i), path[i - 1]);
      sums.push(total);
    }
    const count = putt ? Math.min(DOTS, Math.max(4, Math.round(total / 0.28))) : DOTS - 5;
    const gap = total / count;
    const flow = (clock.elapsedTime * 0.7) % 1;
    let j = 1;
    for (let i = 0; i < DOTS; i++) {
      const s = (i + flow) * gap;
      let size = 0;
      if (i < count && s <= total) {
        while (j < last && sums[j] < s) j++;
        const t = (s - sums[j - 1]) / (sums[j] - sums[j - 1] || 1);
        const a = path[j - 1];
        const b = point(j);
        const x = a[0] + (b[0] - a[0]) * t;
        const y = a[1] + (b[1] - a[1]) * t;
        const z = putt ? terrain.topAt(x, y) + LIFT : a[2] + (b[2] - a[2]) * t;
        const d = long(long(live.camera.x - x, live.camera.y - y), live.camera.z - z);
        size = d * (putt ? 0.0036 : 0.0042) * Math.min(1, s / gap, (total - s) / gap + 0.25);
        o.position.set(x, z, -y);
      }
      o.scale.setScalar(Math.max(0, size));
      o.updateMatrix();
      kit.dots.setMatrixAt(i, o.matrix);
    }
    kit.dots.instanceMatrix.needsUpdate = true;

    const mark = live.landing ? ring.current : small.current;
    if (mark) {
      const [x, y, z] = tip;
      const r = long(long(live.camera.x - x, live.camera.y - y), live.camera.z - z) * (putt ? 0.02 : overview ? 0.018 : 0.024);
      mark.position.set(x, z, -y);
      // Lies on the slope of the whole ground under it, a single facet would make it rock.
      normal.set(terrain.topAt(x - r, y) - terrain.topAt(x + r, y), 2 * r, terrain.topAt(x, y + r) - terrain.topAt(x, y - r)).normalize();
      mark.quaternion.setFromUnitVectors(UP, normal);
      mark.scale.setScalar(r * (1 + 0.06 * Math.sin(clock.elapsedTime * 4)));
    }
  });

  return (
    <group>
      <primitive object={kit.dots} />
      <group ref={ring} renderOrder={5}>
        <mesh name="aim-ring" geometry={kit.ring} material={kit.ringMat} renderOrder={5} />
        <mesh name="aim-ring" geometry={kit.core} material={kit.ringMat} renderOrder={5} />
      </group>
      <mesh name="putt-target" ref={small} geometry={kit.small} material={kit.smallMat} renderOrder={5} />
    </group>
  );
}

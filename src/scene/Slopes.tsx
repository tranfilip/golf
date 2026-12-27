"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clamp, hash2 } from "@/game/geom";
import { live } from "@/game/live";
import { isAiming, useGame } from "@/game/store";
import { Surf } from "@/game/surface";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { UNTOUCHED } from "./film";
import { drawAlways, outline } from "./shapes";
import { sky } from "./skylight";

const MARKS = 200;
const MARK = new THREE.Color("#74b545");
const NIGHT_MARK = new THREE.Color("#a6e06c");
type Mark = { x: number; y: number; z: number; yaw: number; steep: number; at: number };

/**
 * Small round arrowheads on the green that slide downhill while the player lines up a putt. The steeper the place, the
 * larger and quicker they are. They tell which way the green falls, how much the ball will turn is up to the player.
 */
export function Slopes({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const mesh = useMemo(() => {
    // The arrowhead lies flat and points along +x.
    const geo = new THREE.ShapeGeometry(outline([[0.62, 0], [-0.42, 0.44], [-0.16, 0], [-0.42, -0.44]], 0.17), 5).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: MARK, fog: false, ...UNTOUCHED, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const m = new THREE.InstancedMesh(geo, mat, MARKS);
    m.name = "slopes";
    drawAlways(m);
    m.visible = false;
    return m;
  }, []);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  const marks = useRef<{ world: HoleWorld | null; x: number; y: number; list: Mark[] }>({ world: null, x: 0, y: 0, list: [] });
  const o = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock }) => {
    const { phase, club } = useGame.getState();
    mesh.visible = club === "putter" && isAiming(phase) && !live.still;
    if (!mesh.visible) return;
    // Darker than a sunny green, brighter than one at night or under snow clouds.
    mesh.material.color.copy(MARK).lerp(NIGHT_MARK, sky.lamps);
    const { x, y } = live.ball;
    const seen = marks.current;
    if (seen.world !== world || Math.abs(seen.x - x) + Math.abs(seen.y - y) > 0.01) {
      seen.list = lay(world, terrain, x, y);
      seen.world = world;
      seen.x = x;
      seen.y = y;
    }
    const { list } = seen;
    mesh.count = list.length;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const k = (clock.elapsedTime * (0.25 + m.steep * 9) + m.at) % 1;
      const s = (k - 0.5) * 0.5;
      o.position.set(m.x + Math.cos(m.yaw) * s, m.z, -m.y - Math.sin(m.yaw) * s);
      o.rotation.y = m.yaw;
      o.scale.setScalar(clamp(m.steep * 6.5, 0.05, 0.36) * Math.min(1, 4 * k, 4 * (1 - k)));
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}

/** Places along the way from the ball to the hole. */
function lay(world: HoleWorld, terrain: Terrain, x: number, y: number): Mark[] {
  const [px, py] = world.hole.pin;
  const far = Math.hypot(px - x, py - y);
  const way = Math.atan2(py - y, px - x);
  const gap = Math.max(0.75, far / 17);
  const wide = clamp(far * 0.22, 1.4, 3);
  const out: Mark[] = [];
  for (let f = -gap; f < far + 1.6; f += gap)
    for (let s = -wide; s <= wide; s += gap) {
      const [i, j] = [Math.round(f / gap), Math.round(s / gap)];
      const [a, b] = [f + (hash2(i, j, 3) - 0.5) * gap * 0.6, s + (hash2(i, j, 4) - 0.5) * gap * 0.6];
      const mx = x + Math.cos(way) * a - Math.sin(way) * b;
      const my = y + Math.sin(way) * a + Math.cos(way) * b;
      if (out.length >= MARKS || world.surfaceAt(mx, my) !== Surf.Green || Math.hypot(mx - px, my - py) < 0.35) continue;
      const [sx, sy] = world.slope(mx, my);
      const steep = Math.hypot(sx, sy);
      if (steep > 0.004) out.push({ x: mx, y: my, z: terrain.heightAt(mx, my) + 0.025, yaw: Math.atan2(-sy, -sx), steep, at: hash2(i, j, 5) });
    }
  return out;
}

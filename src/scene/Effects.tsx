"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { live } from "@/game/live";
import { C } from "@/game/palette";
import { sky } from "./skylight";
import { drawAlways } from "./shapes";

type Kind = "rock" | "water" | "splash" | "leaf" | "party";
type Bit = { light: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; full: number; size: number; spin: number; color: string };

const POOL = 220;
const LOOK: Record<Kind, { colors: string[]; up: number; out: number; size: number; life: number }> = {
  rock: { colors: ["#e2c08a", "#c9a06a", "#efe0bf"], up: 2.4, out: 2.8, size: 0.17, life: 0.6 },
  water: { colors: [C.foam, C.water, C.white], up: 8.5, out: 2.4, size: 0.34, life: 0.95 },
  // Where a piece of turf falls into water.
  splash: { colors: [C.foam, C.sky, C.white], up: 4.4, out: 2.6, size: 0.17, life: 0.6 },
  leaf: { colors: [...C.leaf], up: 1.5, out: 3.2, size: 0.3, life: 1 },
  party: { colors: [C.yellow, C.red, C.white, C.water, C.fairway], up: 3.6, out: 1.5, size: 0.055, life: 2.4 },
};

type Throw = { kind: Kind; x: number; y: number; z: number; n: number };
/** What is to be thrown with the next picture. The same few places are used again and again, so nobody has to clean up in the middle of a shot. More than that at once cannot be told apart anyway. */
const queue: Throw[] = Array.from({ length: 12 }, () => ({ kind: "rock", x: 0, y: 0, z: 0, n: 0 }));
let waiting = 0;
/** Throws a handful of soft crumbs into the air. */
export function burst(kind: Kind, x: number, y: number, z: number, n: number): void {
  if (waiting === queue.length) return;
  const q = queue[waiting++];
  q.kind = kind;
  q.x = x;
  q.y = y;
  q.z = z;
  q.n = n;
}

const isFlying = (b: Bit) => b.life > 0;
export function Effects() {
  const { mesh, bits } = useMemo(() => {
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.62, 1), new THREE.MeshLambertMaterial({ emissive: "#ffffff", emissiveIntensity: 0.12 }), POOL);
    mesh.name = "burst";
    drawAlways(mesh);
    const bits: Bit[] = Array.from({ length: POOL }, () => ({ light: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, full: 1, size: 0, spin: 0, color: "" }));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(POOL * 3), 3).setUsage(THREE.DynamicDrawUsage);
    // A ball is round whatever its triangles say.
    mesh.geometry.setAttribute("normal", mesh.geometry.getAttribute("position").clone());
    mesh.geometry.normalizeNormals();
    mesh.visible = false;
    return { mesh, bits };
  }, []);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  const o = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    while (waiting > 0) {
      const q = queue[--waiting];
      const look = LOOK[q.kind];
      let left = q.n;
      // Crumbs keep a sensible size on the screen both next to the golfer and far down the fairway.
      const scale = q.kind === "party" ? 1 : Math.min(1.3, Math.max(0.3, Math.hypot(live.camera.x - q.x, live.camera.y - q.y, live.camera.z - q.z) / 26));
      for (let i = 0; i < POOL && left > 0; i++) {
        const b = bits[i];
        if (b.life > 0) continue;
        left--;
        const a = Math.random() * Math.PI * 2;
        const r = look.out * (0.4 + 0.6 * scale) * (0.3 + Math.random());
        b.light = q.kind === "party";
        b.x = q.x;
        b.y = q.y;
        b.z = q.z + 0.1;
        b.vx = Math.cos(a) * r;
        b.vy = Math.sin(a) * r;
        b.vz = look.up * (0.45 + 0.55 * scale) * (0.5 + Math.random() * 0.7);
        b.life = b.full = look.life;
        b.size = look.size * scale * (0.6 + Math.random() * 0.8);
        b.spin = Math.random() * 6;
        b.color = look.colors[i % look.colors.length];
      }
    }
    if (!mesh.visible && !bits.some(isFlying)) return;
    // Confetti and drops can still be told apart at night.
    mesh.material.emissiveIntensity = 0.12 * (1 - 0.4 * sky.lamps);
    // Only those in the air are drawn, one after the other from the start of the list.
    let n = 0;
    for (const b of bits) {
      if (b.life <= 0) continue;
      b.life -= dt;
      // Paper sails down slowly, everything else just falls.
      b.vz = b.light ? Math.max(b.vz - 9 * dt, -0.9 - (b.spin % 1) * 0.5) : b.vz - 13 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      const s = b.life > 0 ? b.size * Math.min(1, (b.life / b.full) * 2.2) : 0;
      o.position.set(b.x, b.z, -b.y);
      o.rotation.set(b.spin + b.life * 7, b.spin * 2 + b.life * 5, 0);
      // Paper and leaves are flat, crumbs and drops are round.
      o.scale.set(s, b.light ? s * 0.25 : s, s);
      o.updateMatrix();
      mesh.setMatrixAt(n, o.matrix);
      mesh.setColorAt(n++, color.set(b.color));
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (n) mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}

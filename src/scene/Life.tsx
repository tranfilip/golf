"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Decor } from "@/game/decor";
import { hash2 } from "@/game/geom";
import { live } from "@/game/live";
import { rgb, type RGB } from "@/game/palette";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { duck } from "./models";
import { brightMaterial } from "./shapes";
import { breeze } from "./wind";

const FLOCKS = 3;
const PER_FLOCK = 9;
const BUTTERFLIES = 14;

/** Wings along ±z, nose towards +x. `flap` says how far a corner moves with the beat. */
function wings(tris: { p: [number, number, number]; flap: number }[][], colors: RGB[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const flap: number[] = [];
  const col: number[] = [];
  tris.forEach((t, i) => {
    for (const v of t) {
      pos.push(...v.p);
      flap.push(v.flap);
      col.push(...colors[i % colors.length]);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("flap", new THREE.Float32BufferAttribute(flap, 1));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function birdGeometry(): THREE.BufferGeometry {
  const v = (x: number, y: number, z: number, flap = 0) => ({ p: [x, y, z] as [number, number, number], flap });
  const dark = rgb("#3a5560");
  const light = rgb("#eef4f2");
  const tris = [
    [v(0.5, 0, 0), v(-0.35, 0.09, 0), v(-0.3, -0.05, 0.1)], [v(0.5, 0, 0), v(-0.3, -0.05, -0.1), v(-0.35, 0.09, 0)],
    [v(-0.3, 0, 0), v(-0.72, 0, 0.13), v(-0.72, 0, -0.13)],
    ...[1, -1].flatMap((s) => [
      [v(0.2, 0.02, 0), v(-0.18, 0.02, 0), v(0.1, 0.05, s * 0.55, 0.5)],
      [v(-0.18, 0.02, 0), v(-0.12, 0.05, s * 0.5, 0.5), v(0.1, 0.05, s * 0.55, 0.5)],
      [v(0.1, 0.05, s * 0.55, 0.5), v(-0.12, 0.05, s * 0.5, 0.5), v(-0.2, 0, s * 1.12, 1)],
    ]),
  ];
  return wings(tris, [light, light, dark, light, light, dark, light, light, dark]);
}

function butterflyGeometry(): THREE.BufferGeometry {
  const v = (x: number, z: number, flap: number, y = 0) => ({ p: [x, y, z] as [number, number, number], flap });
  const w = rgb("#ffffff");
  const ink = rgb("#3a2f2a");
  const tris = [
    ...[1, -1].flatMap((s) => [
      [v(0.02, s * 0.01, 0), v(0.16, s * 0.2, 1), v(-0.02, s * 0.22, 1)],
      [v(-0.02, s * 0.01, 0), v(-0.02, s * 0.18, 0.85), v(-0.15, s * 0.13, 0.7)],
    ]),
    [v(0.11, 0, 0, 0.012), v(-0.11, 0.012, 0), v(-0.11, -0.012, 0)],
  ];
  return wings(tris, [w, w, w, w, ink]);
}

/** Wings beat in the vertex shader, only the bodies are moved from here. */
function wingMaterial(speed: number, reach: number, glide: boolean): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = breeze;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float flap;\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float own = instanceMatrix[3].x * 0.37 + float(gl_InstanceID) * 1.7;
        float beat = sin(uTime * ${speed.toFixed(1)} + own);
        ${glide ? "beat = mix(0.32, beat, smoothstep(-0.35, 0.25, sin(uTime * 0.7 + float(gl_InstanceID / 9) * 2.0)));" : ""}
        transformed.y += beat * flap * ${reach.toFixed(2)};
        transformed.z *= 1.0 - abs(beat) * flap * ${(reach * 0.45).toFixed(2)};`,
      );
  };
  return mat;
}

/** Birds in loose flocks, ducks on the ponds and butterflies over the flower beds. */
export function Life({ world, terrain, decor }: { world: HoleWorld; terrain: Terrain; decor: Decor }) {
  const kit = useMemo(() => {
    const birds = new THREE.InstancedMesh(birdGeometry(), wingMaterial(7.5, 0.55, true), FLOCKS * PER_FLOCK);
    const flies = new THREE.InstancedMesh(butterflyGeometry(), wingMaterial(17, 0.2, false), BUTTERFLIES);
    const paint = new THREE.Color();
    const looks = ["#ffd23e", "#ffffff", "#ff8a5c", "#8fc7ff", "#ffb3c8"];
    for (let i = 0; i < BUTTERFLIES; i++) flies.setColorAt(i, paint.set(looks[i % looks.length]));
    const swimmers = decor.ponds.flatMap((p) => Array.from({ length: p.count }, (_, i) => ({ p, i, level: terrain.heightAt(p.x, p.y) })));
    const material = brightMaterial(0.15);
    const ducks = [true, false].map((drake) => {
      const list = swimmers.filter((s) => (s.i % 2 === 0) === drake);
      const mesh = new THREE.InstancedMesh(duck(drake), material, Math.max(1, list.length));
      mesh.count = list.length;
      return { mesh, list };
    });
    for (const m of [birds, flies, ...ducks.map((d) => d.mesh)]) m.frustumCulled = false;
    return { birds, flies, ducks, material };
  }, [decor, terrain]);
  useEffect(
    () => () => {
      for (const m of [kit.birds, kit.flies, ...kit.ducks.map((d) => d.mesh)]) {
        m.geometry.dispose();
        m.dispose();
      }
      (kit.birds.material as THREE.Material).dispose();
      (kit.flies.material as THREE.Material).dispose();
      kit.material.dispose();
    },
    [kit],
  );
  const o = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const line = world.hole.line;
    const mid = line[Math.floor(line.length / 2)];
    const place = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, yaw: number, bank: number, s: number) => {
      o.position.set(x, z, -y);
      o.rotation.set(bank, yaw, 0, "YXZ");
      o.scale.setScalar(s);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    };

    // Each flock follows its own wide loop around the hole.
    for (let f = 0; f < FLOCKS; f++) {
      const c = f === 0 ? line[0] : f === 1 ? mid : world.hole.pin;
      const [rx, ry] = [62 + f * 24, 48 + f * 17];
      const way = f % 2 ? -1 : 1;
      const a = way * t * (0.1 - f * 0.018) + f * 2.3;
      const vx = -Math.sin(a) * rx * way;
      const vy = Math.cos(a) * ry * way;
      const yaw = Math.atan2(vy, vx);
      const height = terrain.heightAt(c[0], c[1]) + 20 + f * 7 + Math.sin(t * 0.23 + f) * 3;
      for (let i = 0; i < PER_FLOCK; i++) {
        const row = Math.ceil(i / 2);
        const s = (i % 2 ? 1 : -1) * row * 2.1 + Math.sin(t * 0.9 + i * 1.7) * 0.5;
        const back = -row * 1.9 + Math.sin(t * 0.7 + i * 2.1) * 0.6;
        place(
          kit.birds, f * PER_FLOCK + i,
          c[0] + Math.cos(a) * rx + Math.cos(yaw) * back - Math.sin(yaw) * s,
          c[1] + Math.sin(a) * ry + Math.sin(yaw) * back + Math.cos(yaw) * s,
          height + Math.sin(t * 1.1 + i * 1.3) * 0.5, yaw, -way * 0.24, 1 + hash2(i, f, 5) * 0.25,
        );
      }
    }
    kit.birds.instanceMatrix.needsUpdate = true;

    for (const { mesh, list } of kit.ducks) {
      list.forEach(({ p, i, level }, k) => {
        // A family in a row: everybody swims the same slow loop a little later.
        const a = t * (0.9 / Math.max(3, p.r)) + p.seed - i * (1.05 / Math.max(2.4, p.r));
        const r = p.r * (0.78 + 0.18 * Math.sin(a * 3 + p.seed));
        const [x, y] = [p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.86];
        const yaw = Math.atan2(Math.cos(a) * 0.86, -Math.sin(a));
        place(mesh, k, x, y, level + 0.02 + Math.sin(t * 2.1 + i * 2) * 0.035, yaw, Math.sin(t * 1.7 + i) * 0.05, i > 1 ? 0.72 : 1.05);
      });
      if (list.length) mesh.instanceMatrix.needsUpdate = true;
    }

    const beds = decor.beds;
    kit.flies.visible = beds.length > 0;
    if (beds.length) {
      // Only the beds near the camera are worth visiting.
      const near = [...beds].sort((a, b) => Math.hypot(a[0] - live.camera.x, a[1] - live.camera.y) - Math.hypot(b[0] - live.camera.x, b[1] - live.camera.y));
      for (let i = 0; i < BUTTERFLIES; i++) {
        const b = near[i % Math.min(3, near.length)];
        const q = t * (0.5 + hash2(i, 1, 6) * 0.35) + i * 11;
        const x = b[0] + Math.sin(q * 1.3) * 3.2 + Math.sin(q * 3.1 + i) * 0.7;
        const y = b[1] + Math.cos(q * 0.9 + i) * 3.2 + Math.cos(q * 2.7) * 0.7;
        const next = q + 0.05;
        const yaw = Math.atan2(
          Math.cos(next * 0.9 + i) * 3.2 + Math.cos(next * 2.7) * 0.7 - (Math.cos(q * 0.9 + i) * 3.2 + Math.cos(q * 2.7) * 0.7),
          Math.sin(next * 1.3) * 3.2 + Math.sin(next * 3.1 + i) * 0.7 - (Math.sin(q * 1.3) * 3.2 + Math.sin(q * 3.1 + i) * 0.7),
        );
        place(kit.flies, i, x, y, terrain.heightAt(x, y) + 0.75 + Math.sin(q * 4.3) * 0.28 + Math.sin(q * 1.1) * 0.25, yaw, 0, 1);
      }
      kit.flies.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      <primitive object={kit.birds} />
      <primitive object={kit.flies} />
      {kit.ducks.map((d) => (
        <primitive key={d.mesh.uuid} object={d.mesh} />
      ))}
    </group>
  );
}

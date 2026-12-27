"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Decor } from "@/game/decor";
import { hash2 } from "@/game/geom";
import { live } from "@/game/live";
import { rgb, type RGB } from "@/game/palette";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { duck } from "./models";
import { detail } from "./quality";
import { brightMaterial, crowd, drawAlways } from "./shapes";
import { sky } from "./skylight";
import { breeze } from "./wind";

const FLOCKS = 3;
const PER_FLOCK = 9;
const BUTTERFLIES = 14;

type Corner = { x: number; y: number; z: number; flap: number };
/** Fans of triangles, one for each piece with a colour of its own. `flap` says how far a corner moves with the beat of the wings. */
function fans(pieces: { rim: Corner[]; color: RGB }[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const flap: number[] = [];
  const col: number[] = [];
  for (const { rim, color } of pieces)
    for (let i = 1; i < rim.length - 1; i++)
      for (const v of [rim[0], rim[i], rim[i + 1]]) {
        pos.push(v.x, v.y, v.z);
        flap.push(v.flap);
        col.push(...color);
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("flap", new THREE.Float32BufferAttribute(flap, 1));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Nose towards +x, wings along ±z. */
function birdGeometry(): THREE.BufferGeometry {
  const dark = rgb("#3a5560");
  const light = rgb("#eef4f2");
  /** Slice of a wing between two places along its length, swept back and narrower towards its round tip. */
  const slice = (s: number, from: number, to: number): Corner[] => {
    const at = (t: number, front: boolean): Corner => {
      const wide = 0.2 * Math.sqrt(Math.max(0, 1 - t ** 3));
      return { x: 0.02 + 0.16 * Math.sin(t * 2.4) - 0.26 * t * t + (front ? wide : -wide) * (1 - 0.35 * t), y: 0.02 + 0.05 * Math.sin(t * 3), z: s * (0.03 + t * 1.1), flap: t };
    };
    return [at(from, true), at(from, false), at(to, false), at(to, true)];
  };
  const steps = [0, 0.25, 0.5, 0.72, 0.88, 1];
  // Two round discs that stand on each other make a body that looks full from every side.
  const body = (up: number, side: number): Corner[] =>
    Array.from({ length: 14 }, (_, i) => {
      const a = (i / 14) * 6.283;
      return { x: 0.02 + Math.cos(a) * 0.48, y: Math.sin(a) * up, z: Math.sin(a) * side, flap: 0 };
    });
  const tail = [-1, -0.5, 0, 0.5, 1].map((t): Corner => ({ x: -0.76 + 0.08 * t * t, y: 0, z: t * 0.14, flap: 0 }));
  return fans([
    { rim: body(0.09, 0), color: light }, { rim: body(0, 0.1), color: light },
    { rim: [{ x: -0.36, y: 0, z: 0, flap: 0 }, ...tail], color: dark },
    ...[1, -1].flatMap((s) => steps.slice(1).map((to, i) => ({ rim: slice(s, steps[i], to), color: i < 3 ? light : dark }))),
  ]);
}

function butterflyGeometry(): THREE.BufferGeometry {
  const w = rgb("#ffffff");
  const ink = rgb("#3a2f2a");
  /** Round wing with its root at the body. */
  const wing = (s: number, x: number, z: number, long: number, wide: number, turn: number): Corner[] => [
    { x: x * 0.12, y: 0, z: 0, flap: 0 },
    ...Array.from({ length: 11 }, (_, i): Corner => {
      const a = (i / 10 - 0.5) * 4.6 + turn;
      const [u, v] = [Math.sin(a) * wide, Math.cos(a) * long];
      return { x: x + u, y: 0, z: s * Math.max(0.004, z + v), flap: Math.min(1, Math.max(0, (z + v) / 0.2)) };
    }),
  ];
  const body = Array.from({ length: 10 }, (_, i): Corner => {
    const a = (i / 10) * 6.283;
    return { x: Math.cos(a) * 0.115, y: 0.006, z: Math.sin(a) * 0.013, flap: 0 };
  });
  return fans([
    ...[1, -1].flatMap((s) => [{ rim: wing(s, 0.075, 0.115, 0.1, 0.075, 0.3), color: w }, { rim: wing(s, -0.07, 0.095, 0.075, 0.062, -0.3), color: w }]),
    { rim: body, color: ink },
  ]);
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

/** The model of a duck and a drake, built once and kept for the next pond. */
const ducklings: THREE.BufferGeometry[] = [];
const dummy = new THREE.Object3D();
function place(to: THREE.Matrix4, x: number, y: number, z: number, yaw: number, bank: number, s: number): THREE.Matrix4 {
  dummy.position.set(x, z, -y);
  dummy.rotation.set(bank, yaw, 0, "YXZ");
  dummy.scale.setScalar(s);
  dummy.updateMatrix();
  return to.copy(dummy.matrix);
}
const PLACE = new THREE.Matrix4();
/** Puts the flower beds next to the camera first. */
const toCamera = (b: readonly number[]) => (b[0] - live.camera.x) ** 2 + (b[1] - live.camera.y) ** 2;
const byCamera = (a: readonly number[], b: readonly number[]) => toCamera(a) - toCamera(b);

/** Birds in loose flocks, ducks on the ponds and butterflies over the flower beds. */
export function Life({ world, terrain, decor }: { world: HoleWorld; terrain: Terrain; decor: Decor }) {
  // Wings are the same everywhere, only the ponds belong to a hole.
  const wings = useMemo(() => {
    const birds = new THREE.InstancedMesh(birdGeometry(), wingMaterial(7.5, 0.55, true), FLOCKS * PER_FLOCK);
    const flies = new THREE.InstancedMesh(butterflyGeometry(), wingMaterial(17, 0.2, false), BUTTERFLIES);
    const paint = new THREE.Color();
    const looks = ["#ffd23e", "#ffffff", "#ff8a5c", "#8fc7ff", "#ffb3c8"];
    for (let i = 0; i < BUTTERFLIES; i++) flies.setColorAt(i, paint.set(looks[i % looks.length]));
    birds.name = "birds";
    flies.name = "butterflies";
    drawAlways(birds);
    drawAlways(flies);
    return { birds, flies, material: brightMaterial(0.15) };
  }, []);
  const ducks = useMemo(() => {
    const swimmers = decor.ponds.flatMap((p) => Array.from({ length: p.count }, (_, i) => ({ p, i, level: terrain.heightAt(p.x, p.y) })));
    return [true, false].map((drake) => {
      const list = swimmers.filter((s) => (s.i % 2 === 0) === drake);
      const mesh = new THREE.InstancedMesh((ducklings[drake ? 1 : 0] ??= duck(drake)), wings.material, Math.max(1, list.length));
      mesh.name = "ducks";
      const flock = crowd(mesh);
      for (const _ of list) flock.places.push(new THREE.Matrix4());
      return { ...flock, list };
    });
  }, [decor, terrain, wings]);
  useEffect(
    () => () => {
      for (const { mesh } of ducks) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
    },
    [ducks],
  );
  useEffect(
    () => () => {
      for (const m of [wings.birds, wings.flies]) {
        m.geometry.dispose();
        m.dispose();
        (m.material as THREE.Material).dispose();
      }
      wings.material.dispose();
    },
    [wings],
  );
  /** The three flower beds next to the camera, looked up now and then. */
  const near = useRef<{ at: number; beds: Decor["beds"] }>({ at: -1, beds: [] });
  useEffect(() => void (near.current.at = -1), [decor]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const line = world.hole.line;
    (wings.birds.material as THREE.MeshBasicMaterial).color.copy(sky.flat);
    (wings.flies.material as THREE.MeshBasicMaterial).color.copy(sky.flat);
    // At night and in bad weather they stay at home.
    const out = sky.light.night < 0.5 && Math.max(sky.rain, sky.snow, sky.fog) < 0.25;
    const { flocks, butterflies } = detail();
    wings.birds.visible = out;
    wings.birds.count = flocks * PER_FLOCK;
    wings.flies.count = butterflies;
    const mid = line[Math.floor(line.length / 2)];

    // Each flock follows its own wide loop around the hole.
    for (let f = 0; f < flocks; f++) {
      const c = f === 0 ? line[0] : f === 1 ? mid : world.hole.pin;
      const rx = 62 + f * 24;
      const ry = 48 + f * 17;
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
        wings.birds.setMatrixAt(f * PER_FLOCK + i, place(
          PLACE,
          c[0] + Math.cos(a) * rx + Math.cos(yaw) * back - Math.sin(yaw) * s,
          c[1] + Math.sin(a) * ry + Math.sin(yaw) * back + Math.cos(yaw) * s,
          height + Math.sin(t * 1.1 + i * 1.3) * 0.5, yaw, -way * 0.24, 1 + hash2(i, f, 5) * 0.25,
        ));
      }
    }
    wings.birds.instanceMatrix.needsUpdate = true;

    for (const { places, moved, list } of ducks) {
      for (let k = 0; k < list.length; k++) {
        const { p, i, level } = list[k];
        // A family in a row: everybody swims the same slow loop a little later.
        const a = t * (0.9 / Math.max(3, p.r)) + p.seed - i * (1.05 / Math.max(2.4, p.r));
        const r = p.r * (0.78 + 0.18 * Math.sin(a * 3 + p.seed));
        const x = p.x + Math.cos(a) * r;
        const y = p.y + Math.sin(a) * r * 0.86;
        const yaw = Math.atan2(Math.cos(a) * 0.86, -Math.sin(a));
        place(places[k], x, y, level + 0.02 + Math.sin(t * 2.1 + i * 2) * 0.035, yaw, Math.sin(t * 1.7 + i) * 0.05, i > 1 ? 0.72 : 1.05);
      }
      moved();
    }

    const beds = decor.beds;
    wings.flies.visible = beds.length > 0 && out;
    if (wings.flies.visible) {
      // Only the beds near the camera are worth visiting.
      if (near.current.at < 0 || t - near.current.at > 1) {
        near.current.at = t;
        near.current.beds = [...beds].sort(byCamera).slice(0, 3);
      }
      const visited = near.current.beds;
      for (let i = 0; i < butterflies; i++) {
        const b = visited[i % visited.length];
        const q = t * (0.5 + hash2(i, 1, 6) * 0.35) + i * 11;
        // Round and round inside the bed, further out there may be a bush.
        const wide = b[2] * 0.58;
        const small = b[2] * 0.12;
        const x = b[0] + Math.sin(q * 1.3) * wide + Math.sin(q * 3.1 + i) * small;
        const y = b[1] + Math.cos(q * 0.9 + i) * wide + Math.cos(q * 2.7) * small;
        const next = q + 0.05;
        const yaw = Math.atan2(
          (Math.cos(next * 0.9 + i) - Math.cos(q * 0.9 + i)) * wide + (Math.cos(next * 2.7) - Math.cos(q * 2.7)) * small,
          (Math.sin(next * 1.3) - Math.sin(q * 1.3)) * wide + (Math.sin(next * 3.1 + i) - Math.sin(q * 3.1 + i)) * small,
        );
        wings.flies.setMatrixAt(i, place(PLACE, x, y, terrain.heightAt(x, y) + 0.75 + Math.sin(q * 4.3) * 0.28 + Math.sin(q * 1.1) * 0.25, yaw, 0, 1));
      }
      wings.flies.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      <primitive object={wings.birds} />
      <primitive object={wings.flies} />
      {ducks.map((d) => (
        <primitive key={d.mesh.uuid} object={d.mesh} />
      ))}
    </group>
  );
}

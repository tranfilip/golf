"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Plant } from "@/game/decor";
import { live } from "@/game/live";
import { C, mix, rgb, shade, type RGB } from "@/game/palette";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { floraMaterial } from "./wind";

const PATCH = 44;
const NEAR = 52;
const FAR = 84;

const GRASS = [rgb(C.rough), rgb(C.rough2), rgb(C.rough3)];
const TIP = rgb("#a8df66");
const GOLD = rgb("#d9cf6a");
const PETALS = C.petals.map(rgb);
const STEM = rgb("#4a9a45");
const REED = rgb(C.reed);
const HEAD = rgb("#8a5a3c");
const PAD = [rgb("#4db35b"), rgb("#6cc65b")];
const FERN = rgb("#3f9550");
const CAP = rgb("#e5492f");
const WHITE = rgb(C.white);
const SUN = rgb(C.yellow);

/** Collects triangles of one patch. All plants of a patch end up in a single draw call. */
class Bed {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly root: number[] = [];
  readonly bend: number[] = [];
  private x = 0;
  private y = 0;
  private z = 0;
  private c = 1;
  private s = 0;

  at(p: Plant, ground: number): void {
    this.x = p.x;
    this.y = ground;
    this.z = -p.y;
    this.c = Math.cos(p.turn) * p.s;
    this.s = Math.sin(p.turn) * p.s;
  }

  /** Triangle in the frame of the plant. Height decides how much a corner sways. */
  tri(a: readonly number[], b: readonly number[], c: readonly number[], ca: RGB, cb = ca, cc = ca, k = Math.hypot(this.c, this.s)): void {
    for (const [p, col] of [[a, ca], [b, cb], [c, cc]] as const) {
      this.pos.push(this.x + p[0] * this.c - p[2] * this.s, this.y + p[1] * k, this.z + p[0] * this.s + p[2] * this.c);
      this.col.push(...col);
      this.root.push(this.x, this.y, this.z);
      this.bend.push(p[1] * k);
    }
  }

  blade(angle: number, lean: number, h: number, w: number, foot: RGB, tip: RGB, r = 0.04): void {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    this.tri([c * r - s * w, 0, s * r + c * w], [c * r + s * w, 0, s * r - c * w], [c * (r + lean), h, s * (r + lean)], foot, foot, tip);
  }
}

function grow(bed: Bed, p: Plant): void {
  const base = GRASS[Math.floor(p.tone * 2.99)] ?? GRASS[0];
  switch (p.kind) {
    case "tuft":
      for (let i = 0; i < 4; i++) bed.blade(i * 1.7 + p.tone * 4, 0.1 + (i % 2) * 0.07, 0.26 + (i % 3) * 0.07, 0.045, base, mix(base, TIP, 0.55));
      break;
    case "tall":
      for (let i = 0; i < 5; i++) bed.blade(i * 1.4 + p.tone * 4, 0.16 + (i % 2) * 0.1, 0.5 + (i % 3) * 0.13, 0.04, mix(base, GOLD, 0.35), GOLD, 0.06);
      break;
    case "flower": {
      const petal = PETALS[p.tone] ?? WHITE;
      for (let k = 0; k < 3; k++) {
        const [ox, oz] = [Math.cos(k * 2.1 + p.turn) * 0.24 * (k ? 1 : 0.2), Math.sin(k * 2.1 + p.turn) * 0.24 * (k ? 1 : 0.2)];
        const h = 0.26 + ((k * 7 + p.tone) % 3) * 0.06;
        bed.tri([ox - 0.015, 0, oz], [ox + 0.015, 0, oz], [ox, h, oz], STEM);
        // Five separate petals around a round middle.
        const r = 0.118;
        const dark = shade(petal, 0.86);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * 6.283 + k;
          const on = (turn: number, far: number, up: number) => [ox + Math.cos(a + turn) * r * far, h + up, oz + Math.sin(a + turn) * r * far];
          const [heart, tip] = [on(0, 0.12, 0.008), on(0, 1, 0.034)];
          bed.tri(heart, on(0.5, 0.74, 0.036), tip, dark, petal, petal);
          bed.tri(heart, tip, on(-0.5, 0.74, 0.036), dark, petal, petal);
        }
        const q = 0.036;
        for (let i = 0; i < 3; i++) {
          const on = (n: number) => [ox + Math.cos(n * 1.257) * q, h + 0.034, oz + Math.sin(n * 1.257) * q];
          bed.tri(on(0), on(i + 2), on(i + 1), p.tone === 1 ? HEAD : SUN);
        }
      }
      bed.blade(p.turn, 0.12, 0.17, 0.04, STEM, TIP);
      bed.blade(p.turn + 2.5, 0.12, 0.16, 0.04, STEM, TIP);
      break;
    }
    case "reed":
      for (let i = 0; i < 6; i++) bed.blade(i * 1.1 + p.turn, 0.12 + (i % 3) * 0.1, 1 + (i % 3) * 0.28, 0.035, shade(REED, 0.8), REED, 0.09);
      for (const [a, h] of [[0.6, 1.25], [3.4, 1.05]] as const) {
        const [x, z] = [Math.cos(a) * 0.1, Math.sin(a) * 0.1];
        bed.tri([x - 0.012, 0, z], [x + 0.012, 0, z], [x, h + 0.26, z], REED);
        for (const [ux, uz] of [[1, 0], [0, 1]]) {
          const w = 0.042;
          bed.tri([x - ux * w, h - 0.16, z - uz * w], [x + ux * w, h - 0.16, z + uz * w], [x + ux * w, h + 0.12, z + uz * w], HEAD);
          bed.tri([x - ux * w, h - 0.16, z - uz * w], [x + ux * w, h + 0.12, z + uz * w], [x - ux * w, h + 0.12, z - uz * w], HEAD);
        }
      }
      break;
    case "lily": {
      const r = 0.42;
      for (let i = 0; i < 7; i++) {
        const [a, b] = [(i / 8) * 6.283, ((i + 1) / 8) * 6.283];
        bed.tri([0, 0.05, 0], [Math.cos(b) * r, 0.05, Math.sin(b) * r], [Math.cos(a) * r, 0.05, Math.sin(a) * r], PAD[i % 2]);
      }
      if (p.tone === 1)
        for (let i = 0; i < 6; i++) {
          const a = i * 1.047;
          bed.tri([Math.cos(a - 0.4) * 0.06, 0.07, Math.sin(a - 0.4) * 0.06], [Math.cos(a + 0.4) * 0.06, 0.07, Math.sin(a + 0.4) * 0.06], [Math.cos(a) * 0.2, 0.22, Math.sin(a) * 0.2], i % 2 ? WHITE : PETALS[2]);
        }
      break;
    }
    case "fern":
      for (let i = 0; i < 6; i++) bed.blade(i * 1.05 + p.turn, 0.42, 0.28 + (i % 2) * 0.1, 0.08, shade(FERN, 0.8), mix(FERN, TIP, 0.35), 0.03);
      break;
    case "shroom":
      for (const [x, z, k] of [[0, 0, 1], [0.16, 0.1, 0.65]] as const) {
        for (const [ux, uz] of [[1, 0], [0, 1]]) {
          const w = 0.035 * k;
          bed.tri([x - ux * w, 0, z - uz * w], [x + ux * w, 0, z + uz * w], [x, 0.24 * k, z], WHITE);
        }
        for (let i = 0; i < 6; i++) {
          const [a, b] = [i * 1.047, (i + 1) * 1.047];
          const r = 0.13 * k;
          bed.tri([x, 0.24 * k, z], [x + Math.cos(b) * r, 0.14 * k, z + Math.sin(b) * r], [x + Math.cos(a) * r, 0.14 * k, z + Math.sin(a) * r], CAP);
        }
      }
      break;
  }
}

/** Grass, flowers, reeds and lilies. Patches further away than the plants can be seen are skipped entirely. */
export function Flora({ world, terrain, plants }: { world: HoleWorld; terrain: Terrain; plants: Plant[] }) {
  const { patches, mat } = useMemo(() => {
    const beds = new Map<string, Bed>();
    for (const p of plants) {
      const key = `${Math.floor(p.x / PATCH)}:${Math.floor(p.y / PATCH)}`;
      let bed = beds.get(key);
      if (!bed) beds.set(key, (bed = new Bed()));
      bed.at(p, terrain.heightAt(p.x, p.y) - 0.01);
      grow(bed, p);
    }
    const mat = floraMaterial(NEAR, FAR);
    const patches = [...beds.values()].map((b) => {
      const g = new THREE.BufferGeometry();
      const n = b.pos.length / 3;
      g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
      const up = new Int8Array(n * 3);
      for (let i = 1; i < up.length; i += 3) up[i] = 127;
      g.setAttribute("normal", new THREE.BufferAttribute(up, 3, true));
      g.setAttribute("color", new THREE.Float32BufferAttribute(b.col, 3));
      g.setAttribute("root", new THREE.Float32BufferAttribute(b.root, 3));
      g.setAttribute("bend", new THREE.Float32BufferAttribute(b.bend, 1));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      return mesh;
    });
    return { patches, mat };
  }, [plants, terrain]);
  void world;
  useEffect(
    () => () => {
      patches.forEach((p) => p.geometry.dispose());
      mat.dispose();
    },
    [patches, mat],
  );
  useFrame(() => {
    const cam = live.camera;
    for (const p of patches) {
      const { center, radius } = p.geometry.boundingSphere!;
      p.visible = Math.hypot(center.x - cam.x, -center.z - cam.y, center.y - cam.z) < FAR + radius;
    }
  });
  return (
    <group>
      {patches.map((p) => (
        <primitive key={p.uuid} object={p} />
      ))}
    </group>
  );
}

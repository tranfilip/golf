"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { TUFT, type Plant } from "@/game/decor";
import { hash2 } from "@/game/geom";
import { live } from "@/game/live";
import { C, mix, rgb, shade, type RGB } from "@/game/palette";
import type { Terrain } from "@/game/terrain";
import { floraMaterial, tuftMaterial } from "./wind";

const PATCH = 44;
const NEAR = 52;
const FAR = 84;
/** The same for clumps of grass: there are many of them, but nobody can tell them from the ground far away. */
const TUFTS = { patch: 26, near: 40, far: 66 };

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

/** Collects triangles of one patch after the other. All plants of a patch end up in a single draw call. */
class Bed {
  /** Corners in here so far. */
  private n = 0;
  private pos = new Float32Array(3 * 8192);
  private col = new Float32Array(3 * 8192);
  private root = new Float32Array(3 * 8192);
  private bend = new Float32Array(8192);
  private x = 0;
  private y = 0;
  private z = 0;
  private c = 1;
  private s = 0;
  private size = 1;

  at(p: Plant, ground: number): void {
    this.x = p.x;
    this.y = ground;
    this.z = -p.y;
    this.c = Math.cos(p.turn) * p.s;
    this.s = Math.sin(p.turn) * p.s;
    this.size = p.s;
  }

  /** Triangle in the frame of the plant. Height decides how much a corner sways. */
  tri(a: readonly number[], b: readonly number[], c: readonly number[], ca: RGB, cb = ca, cc = ca): void {
    if (this.n + 3 > this.bend.length) this.widen();
    this.corner(a, ca);
    this.corner(b, cb);
    this.corner(c, cc);
  }

  private corner(p: readonly number[], color: RGB): void {
    const { pos, col, root, n } = this;
    const [i, up] = [n * 3, p[1] * this.size];
    pos[i] = this.x + p[0] * this.c - p[2] * this.s;
    pos[i + 1] = this.y + up;
    pos[i + 2] = this.z + p[0] * this.s + p[2] * this.c;
    col[i] = color[0];
    col[i + 1] = color[1];
    col[i + 2] = color[2];
    root[i] = this.x;
    root[i + 1] = this.y;
    root[i + 2] = this.z;
    this.bend[n] = up;
    this.n++;
  }

  private widen(): void {
    const twice = (from: Float32Array) => {
      const to = new Float32Array(from.length * 2);
      to.set(from);
      return to;
    };
    [this.pos, this.col, this.root, this.bend] = [twice(this.pos), twice(this.col), twice(this.root), twice(this.bend)];
  }

  blade(angle: number, lean: number, h: number, w: number, foot: RGB, tip: RGB, r = 0.04): void {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    this.tri([c * r - s * w, 0, s * r + c * w], [c * r + s * w, 0, s * r - c * w], [c * (r + lean), h, s * (r + lean)], foot, foot, tip);
  }

  /** Hands over what has been collected and starts again. */
  finish(): THREE.BufferGeometry {
    const { n } = this;
    const g = new THREE.BufferGeometry();
    const up = new Int8Array(n * 3);
    for (let i = 1; i < up.length; i += 3) up[i] = 127;
    g.setAttribute("position", new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(up, 3, true));
    g.setAttribute("color", new THREE.BufferAttribute(this.col.slice(0, n * 3), 3));
    g.setAttribute("root", new THREE.BufferAttribute(this.root.slice(0, n * 3), 3));
    g.setAttribute("bend", new THREE.BufferAttribute(this.bend.slice(0, n), 1));
    g.computeBoundingSphere();
    this.n = 0;
    return g;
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
          const heart = on(0, 0.12, 0.008);
          const rim = [on(0.52, 0.66, 0.034), on(0.3, 0.97, 0.036), on(-0.3, 0.97, 0.036), on(-0.52, 0.66, 0.034)];
          for (let n = 0; n < 3; n++) bed.tri(heart, rim[n], rim[n + 1], dark, petal, petal);
        }
        const q = 0.036;
        for (let i = 0; i < 6; i++) {
          const on = (n: number) => [ox + Math.cos(n * 0.785) * q, h + 0.034, oz + Math.sin(n * 0.785) * q];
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
          // A round cob, seen from the side.
          const rim = Array.from({ length: 10 }, (_, i) => {
            const t = (i / 10) * 6.283;
            const w = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.6 * 0.042;
            return [x + ux * w, h - 0.02 + Math.sin(t) * 0.15, z + uz * w];
          });
          for (let i = 1; i < 9; i++) bed.tri(rim[0], rim[i], rim[i + 1], HEAD);
        }
      }
      break;
    case "lily": {
      const r = 0.42;
      for (let i = 0; i < 16; i++) {
        const [a, b] = [(i / 18) * 6.283, ((i + 1) / 18) * 6.283];
        bed.tri([0, 0.05, 0], [Math.cos(b) * r, 0.05, Math.sin(b) * r], [Math.cos(a) * r, 0.05, Math.sin(a) * r], mix(PAD[0], PAD[1], 0.5 + 0.5 * Math.cos(i * 0.8)));
      }
      if (p.tone === 1)
        for (let i = 0; i < 6; i++) {
          const a = i * 1.047;
          const on = (turn: number, far: number, up: number) => [Math.cos(a + turn) * far, up, Math.sin(a + turn) * far];
          const rim = [on(-0.5, 0.13, 0.13), on(-0.22, 0.2, 0.21), on(0.22, 0.2, 0.21), on(0.5, 0.13, 0.13)];
          for (let k = 0; k < 3; k++) bed.tri(on(0, 0.03, 0.06), rim[k], rim[k + 1], i % 2 ? WHITE : PETALS[2]);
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
        // A round cap, brighter at the top.
        const lit = mix(CAP, SUN, 0.25);
        for (let i = 0; i < 10; i++) {
          const on = (n: number, far: number, up: number) => [x + Math.cos(n * 0.6283) * far * k, up * k, z + Math.sin(n * 0.6283) * far * k];
          const [a, b, c, d] = [on(i, 0.135, 0.135), on(i + 1, 0.135, 0.135), on(i + 1, 0.085, 0.215), on(i, 0.085, 0.215)];
          bed.tri(a, c, b, CAP, lit, CAP);
          bed.tri(a, d, c, CAP, lit, lit);
          bed.tri(d, [x, 0.245 * k, z], c, lit);
        }
      }
      break;
  }
}

/** One clump of grass: broad blades that bend outwards, dark at the foot and light at the tips. */
function clump(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const [foot, middle, tip] = [shade(GRASS[2], 0.62), shade(GRASS[0], 0.96), mix(GRASS[1], TIP, 0.85)];
  const N = 9;
  for (let i = 0; i < N; i++) {
    const [a, b] = [hash2(i, 1, 71), hash2(i, 2, 71)];
    const way = ((i + a * 0.7) / N) * Math.PI * 2;
    const [c, s] = [Math.cos(way), Math.sin(way)];
    const [high, lean, wide, out] = [0.34 + 0.26 * b, 0.12 + 0.22 * a, 0.042, 0.05 + 0.08 * b];
    const at = pos.length / 3;
    // Two corners at the foot, two where the blade begins to bend, one at the tip.
    for (const [r, y, w, tone] of [[out, 0, wide, foot], [out + lean * 0.35, high * 0.6, wide * 0.8, middle], [out + lean, high, 0, tip]] as const)
      for (const side of w ? [1, -1] : [0]) {
        pos.push(c * r - s * w * side, y, s * r + c * w * side);
        col.push(...tone);
      }
    index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3, at + 2, at + 3, at + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

/** Long grass of the rough. All clumps are copies of one model, one draw call for every patch in sight. */
function Tufts({ terrain, tufts }: { terrain: Terrain; tufts: Float32Array }) {
  const kit = useMemo(() => {
    const clear = { value: new THREE.Vector2() };
    return { clear, model: clump(), mat: tuftMaterial(TUFTS.near, TUFTS.far, clear) };
  }, []);
  useEffect(
    () => () => {
      kit.model.dispose();
      kit.mat.dispose();
    },
    [kit],
  );
  const patches = useMemo(() => {
    const lists = new Map<string, number[]>();
    for (let i = 0; i < tufts.length; i += TUFT) {
      const key = `${Math.floor(tufts[i] / TUFTS.patch)}:${Math.floor(tufts[i + 1] / TUFTS.patch)}`;
      const list = lists.get(key);
      if (list) list.push(i);
      else lists.set(key, [i]);
    }
    return [...lists.values()].map((list) => {
      const foot = new Float32Array(list.length * 4);
      const look = new Float32Array(list.length * 2);
      const box = new THREE.Box3();
      list.forEach((i, n) => {
        const [x, y, size, turn, tone] = tufts.subarray(i, i + TUFT);
        const z = terrain.heightAt(x, y) - 0.02;
        foot.set([x, z, -y, size], n * 4);
        look.set([turn, tone], n * 2);
        box.expandByPoint(CORNER.set(x, z, -y));
      });
      const g = new THREE.InstancedBufferGeometry();
      for (const name of ["position", "normal", "color"]) g.setAttribute(name, kit.model.getAttribute(name));
      g.setIndex(kit.model.index);
      g.setAttribute("foot", new THREE.InstancedBufferAttribute(foot, 4));
      g.setAttribute("look", new THREE.InstancedBufferAttribute(look, 2));
      g.instanceCount = list.length;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      g.boundingSphere.radius += 1;
      const mesh = new THREE.Mesh(g, kit.mat);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      return mesh;
    });
  }, [tufts, terrain, kit]);
  useEffect(() => () => patches.forEach((p) => p.geometry.dispose()), [patches]);
  useFrame(() => {
    kit.clear.value.set(live.ball.x, -live.ball.y);
    hideFar(patches, TUFTS.far);
  });
  return (
    <group>
      {patches.map((p) => (
        <primitive key={p.uuid} object={p} />
      ))}
    </group>
  );
}
const CORNER = new THREE.Vector3();

/** Skips the patches whose plants are too far away to be seen at all. */
function hideFar(patches: THREE.Mesh[], far: number): void {
  const cam = live.camera;
  for (const p of patches) {
    const { center, radius } = p.geometry.boundingSphere!;
    const [x, y, z] = [center.x - cam.x, center.z + cam.y, center.y - cam.z];
    p.visible = x * x + y * y + z * z < (far + radius) ** 2;
  }
}

/** Grass, flowers, reeds and lilies. Patches further away than the plants can be seen are skipped entirely. */
export function Flora({ terrain, plants, tufts }: { terrain: Terrain; plants: Plant[]; tufts: Float32Array }) {
  const mat = useMemo(() => floraMaterial(NEAR, FAR), []);
  useEffect(() => () => mat.dispose(), [mat]);
  const patches = useMemo(() => {
    const patches = new Map<string, Plant[]>();
    for (const p of plants) {
      const key = `${Math.floor(p.x / PATCH)}:${Math.floor(p.y / PATCH)}`;
      const list = patches.get(key);
      if (list) list.push(p);
      else patches.set(key, [p]);
    }
    const bed = new Bed();
    return [...patches.values()].map((list) => {
      for (const p of list) {
        bed.at(p, terrain.heightAt(p.x, p.y) - 0.01);
        grow(bed, p);
      }
      const mesh = new THREE.Mesh(bed.finish(), mat);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      return mesh;
    });
  }, [plants, terrain, mat]);
  useEffect(() => () => patches.forEach((p) => p.geometry.dispose()), [patches]);
  useFrame(() => hideFar(patches, FAR));
  return (
    <group>
      {patches.map((p) => (
        <primitive key={p.uuid} object={p} />
      ))}
      <Tufts terrain={terrain} tufts={tufts} />
    </group>
  );
}

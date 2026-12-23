"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { hash2, noise2 } from "@/game/geom";
import { live } from "@/game/live";
import { C } from "@/game/palette";
import { Surf } from "@/game/surface";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld, Tree } from "@/game/world";
import { build, rough, turned, type Part, type XYZ } from "./shapes";
import { treeMaterial } from "./wind";

/** Trees closer to the hole than this get the full model. */
const NEAR = 62;
const MAX_NEAR = 420;
const MAX_FAR = 1500;

type Tones = readonly [string, string, string];
/** One storey of a conifer: a skirt with a thick cut rim, lighter along the edge where the light catches it. */
const tier = (r: number, h: number, y: number, [low, mid, top]: Tones, turn: number, sides = 8): Part => ({
  geo: turned([[0, h * 0.2], [r * 0.84, 0], [r, h * 0.05], [r * 0.93, h * 0.17], [r * 0.4, h * 0.62], [0, h]], sides),
  color: ([, my], [, ny]) => (ny < -0.2 ? low : my < y + h * 0.15 ? top : mid), at: [0, y, 0], turn: [(turn % 0.9) * 0.05, turn, (0.4 - (turn % 0.7)) * 0.07],
});
/** Round crown with a flat underside, dark below and light on top. */
const crown = (r: number, at: XYZ, [low, mid, top]: Tones, seed: number, tall = 1, detail = 1): Part => {
  const geo = rough(new THREE.IcosahedronGeometry(1, detail), detail ? 0.14 : 0.08, seed);
  const p = geo.getAttribute("position");
  for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.45) p.setY(i, -0.45 + (p.getY(i) + 0.45) * 0.35);
  return {
    geo, at, scale: [r, r * tall, r], turn: [0, seed * 1.7, 0],
    color: ([, y], [, ny]) => {
      const lit = ((y - at[1]) / (r * tall)) * 0.55 + ny * 0.6;
      return lit > 0.42 ? top : lit > -0.22 ? mid : low;
    },
  };
};
/** Trunk that gets wider at the root. It has to reach well into the crown, whose underside is flat. */
const trunk = (r: number, h: number, color: string, at: XYZ = [0, 0, 0], turn: XYZ = [0, 0, 0], sides = 7): Part => ({
  geo: turned(turn[2] || turn[0] ? [[r, 0], [r * 0.68, h]] : [[r * 1.6, 0], [r * 1.12, 0.42], [r * 0.9, h * 0.5], [r * 0.72, h]], sides).translate(0, -h / 2, 0),
  color, at: [at[0], at[1] + h / 2 - 0.3, at[2]], turn,
});
const dots = (n: number, r: number, y: number, tall: number, size: number, colors: readonly string[]): Part[] =>
  Array.from({ length: n }, (_, i) => {
    const a = i * 2.4;
    const v = 0.15 + 0.75 * hash2(i, 5, 3);
    const flat = Math.sqrt(1 - v * v);
    return {
      geo: new THREE.OctahedronGeometry(size, 0), color: colors[i % colors.length],
      at: [Math.cos(a) * r * flat, y + r * tall * v, Math.sin(a) * r * flat] as XYZ,
    };
  });

type Look = { near: () => THREE.BufferGeometry; far: () => THREE.BufferGeometry };
const S = C.spruce;
const FIR = [S[0], S[2], "#66c385"] as const;
const cone = (r: number, h: number, y: number, [low, mid, top]: Tones, turn: number, sides = 7): Part => ({
  geo: new THREE.ConeGeometry(r, h, sides), color: ([, my], [, ny]) => (ny < -0.2 ? low : my < y ? mid : top), at: [0, y, 0], turn: [0, turn, 0],
});

/** Full model and a simple one for the distance. Sizes follow the crowns the ball can hit. */
const LOOKS = {
  spruce: {
    near: () =>
      build([
        trunk(0.34, 2.2, C.barkDark),
        tier(2.45, 3.3, 1.35, S, 0.2), tier(2.05, 3, 3.2, S, 0.65), tier(1.6, 2.8, 5, S, 1.25, 7), tier(1.1, 2.7, 6.9, S, 0.35, 7),
      ]),
    far: () => build([trunk(0.35, 2, C.barkDark, undefined, undefined, 4), cone(2.3, 5, 3.6, S, 0, 5), cone(1.5, 4.6, 7.2, S, 0.6, 5)]),
  },
  fir: {
    near: () =>
      build([
        trunk(0.3, 1.6, C.bark), tier(2.2, 2.9, 0.85, FIR, 0.2, 7), tier(1.7, 2.6, 2.7, FIR, 0.9, 7), tier(1.1, 2.6, 4.5, FIR, 0.4, 7),
      ]),
    far: () => build([cone(2.1, 4, 2.8, FIR, 0, 5), cone(1.2, 3.4, 5.6, FIR, 0.6, 5)]),
  },
  pine: {
    near: () =>
      build([
        trunk(0.3, 7.6, "#b0693f"), trunk(0.13, 2.2, "#b0693f", [0.4, 4.2, 0], [0, 0, -0.9]),
        crown(1.9, [0.1, 7.7, 0], C.pine, 11, 0.62), crown(1.35, [-0.8, 6.6, 0.5], C.pine, 12, 0.6), crown(1.15, [1.35, 6.1, -0.2], C.pine, 13, 0.6),
      ]),
    far: () => build([trunk(0.32, 7.5, "#b0693f", undefined, undefined, 4), crown(1.9, [0.2, 7.6, 0], C.pine, 11, 0.66, 0), crown(1.5, [-0.7, 6.6, 0.4], C.pine, 12, 0.62, 0)]),
  },
  round: {
    near: () =>
      build([
        trunk(0.36, 4.7, C.bark), trunk(0.16, 2, C.bark, [0.35, 2.4, 0.1], [0.1, 0, -0.75], 5),
        crown(2.25, [0, 5, 0], C.leaf, 1, 0.9), crown(1.6, [1.35, 6, 0.55], C.leaf, 2, 0.88), crown(1.5, [-1.15, 6.1, -0.7], C.leaf, 3, 0.92),
        crown(1.2, [-0.5, 4.5, 1.5], C.leaf, 4, 0.85), crown(1.15, [0.2, 7.1, 0], C.leaf, 5, 0.85),
      ]),
    far: () => build([trunk(0.4, 5, C.bark, undefined, undefined, 4), crown(2.6, [0, 5.4, 0], C.leaf, 1, 0.95, 0), crown(1.5, [0.6, 7.1, 0.2], C.leaf, 5, 0.9, 0)]),
  },
  oak: {
    near: () =>
      build([
        trunk(0.52, 5, C.barkDark), trunk(0.2, 2.4, C.barkDark, [0.5, 2, 0], [0, 0, -0.85], 5), trunk(0.2, 2.2, C.barkDark, [-0.45, 2.1, 0.2], [0.2, 0, 0.85], 5),
        crown(2.0, [0, 5.4, 0], C.oak, 21, 0.85), crown(1.7, [1.75, 4.8, 0.3], C.oak, 22, 0.8), crown(1.7, [-1.7, 4.9, -0.2], C.oak, 23, 0.8),
        crown(1.5, [0.2, 4.6, -1.7], C.oak, 24, 0.8), crown(1.4, [-0.2, 4.4, 1.7], C.oak, 25, 0.8), crown(1.35, [0.4, 6.9, 0], C.oak, 26, 0.8),
      ]),
    far: () => build([trunk(0.5, 5, C.barkDark, undefined, undefined, 4), crown(2.2, [-1.3, 5, 0], C.oak, 21, 0.85, 0), crown(2.1, [1.4, 4.9, 0.4], C.oak, 22, 0.85, 0), crown(1.8, [0.2, 6.5, 0.1], C.oak, 26, 0.82, 0)]),
  },
  maple: {
    near: () =>
      build([
        trunk(0.3, 4.6, C.bark), crown(2.0, [0, 5, 0], C.maple, 31, 1.05), crown(1.35, [0.95, 6.3, 0.3], C.maple, 32, 0.95), crown(1.3, [-0.85, 6, -0.5], C.maple, 33, 1),
      ]),
    far: () => build([trunk(0.32, 4.8, C.bark, undefined, undefined, 4), crown(2.1, [-0.2, 5, 0], C.maple, 31, 1.05, 0), crown(1.5, [0.6, 6.4, 0.2], C.maple, 32, 1, 0)]),
  },
  cherry: {
    near: () =>
      build([
        trunk(0.3, 4.4, C.barkDark), trunk(0.16, 2, C.barkDark, [0.35, 1.7, 0], [0, 0, -0.8], 5), trunk(0.15, 1.8, C.barkDark, [-0.3, 1.8, 0.1], [0, 0, 0.8], 5),
        crown(1.75, [0, 4.6, 0], C.cherry, 41, 0.8), crown(1.35, [1.35, 4.2, 0.3], C.cherry, 42, 0.78), crown(1.35, [-1.3, 4.3, -0.2], C.cherry, 43, 0.78), crown(1.1, [0.1, 5.7, 0.2], C.cherry, 44, 0.8),
      ]),
    far: () => build([trunk(0.3, 4.6, C.barkDark, undefined, undefined, 4), crown(1.7, [-0.9, 4.4, 0], C.cherry, 41, 0.8, 0), crown(1.6, [1, 4.4, 0.2], C.cherry, 42, 0.8, 0), crown(1.3, [0, 5.5, 0], C.cherry, 44, 0.8, 0)]),
  },
  poplar: {
    near: () =>
      build([trunk(0.3, 3.6, C.bark), crown(1.35, [0, 4.2, 0], C.poplar, 51, 1.7), crown(1.15, [0.12, 6.8, 0.1], C.poplar, 52, 1.8), crown(0.72, [0, 9.1, 0], C.poplar, 53, 1.7)]),
    far: () => build([trunk(0.3, 4.4, C.bark, undefined, undefined, 4), crown(1.35, [0, 5.8, 0], C.poplar, 51, 3, 0)]),
  },
  willow: {
    near: () => {
      const skirt = Array.from({ length: 9 }, (_, i): Part => {
        const a = (i / 9) * 6.283;
        return { ...crown(0.72, [Math.cos(a) * 2, 3.7 - (i % 3) * 0.25, Math.sin(a) * 2], C.willow, 61 + i, 2.5) };
      });
      return build([trunk(0.42, 5, C.barkDark), crown(2.35, [0, 5.4, 0], C.willow, 60, 0.72), ...skirt]);
    },
    far: () => build([trunk(0.42, 5, C.barkDark, undefined, undefined, 4), crown(2.2, [0, 5.3, 0], C.willow, 60, 0.75, 0), crown(1.5, [-1.4, 3.8, 0.3], C.willow, 61, 1.25, 0), crown(1.5, [1.4, 3.7, -0.2], C.willow, 62, 1.25, 0)]),
  },
  birch: {
    near: () =>
      build([
        trunk(0.2, 5, C.birchBark),
        ...[1.0, 1.75, 2.35, 3.1].map((y, i): Part => ({ geo: new THREE.CylinderGeometry(0.182 - i * 0.008, 0.19 - i * 0.008, 0.13 + (i % 2) * 0.08, 6), color: C.ink, at: [0, y, 0] })),
        crown(1.5, [0, 5.4, 0], C.birch, 4, 1.3), crown(1.1, [0.55, 7.1, 0.2], C.birch, 5, 1.25), crown(0.9, [-0.6, 6.4, -0.3], C.birch, 6, 1.2),
      ]),
    far: () => build([trunk(0.22, 5.4, C.birchBark, undefined, undefined, 4), crown(1.5, [0, 5.4, 0], C.birch, 4, 1.3, 0), crown(1.1, [0.3, 7.2, 0.1], C.birch, 5, 1.2, 0)]),
  },
  bush: {
    near: () => build([crown(1.1, [0, 0.72, 0], C.bush, 6, 0.82), crown(0.8, [0.85, 0.52, 0.35], C.bush, 7, 0.85), crown(0.7, [-0.75, 0.45, 0.3], C.bush, 8, 0.8)]),
    far: () => build([crown(1.1, [0, 0.7, 0], C.bush, 6, 0.8, 0), crown(0.8, [0.8, 0.5, 0.3], C.bush, 7, 0.8, 0)]),
  },
  blossom: {
    near: () =>
      build([
        crown(1.05, [0, 0.75, 0], C.bush, 9, 0.85), crown(0.75, [-0.8, 0.5, 0.2], C.bush, 10, 0.85),
        ...dots(16, 1.02, 0.72, 0.84, 0.15, ["#ff7f9f", "#ffffff", "#ff7f9f"]),
      ]),
    far: () => build([crown(1.2, [0, 0.7, 0], ["#4fae54", "#6cc65b", "#ff9db3"], 9, 0.78, 0)]),
  },
} satisfies Record<string, Look>;
type Name = keyof typeof LOOKS;
const NAMES = Object.keys(LOOKS) as Name[];

/** The map knows spruce, broadleaf, birch and bush. The rest of the variety is ours. */
function lookOf(world: HoleWorld, t: Tree): Name {
  const h = hash2(Math.round(t.x * 3), Math.round(t.y * 3), 71);
  const stand = noise2(t.x / 38, t.y / 38, 72);
  if (t.kind === 0) return stand > 0.25 ? (h < 0.75 ? "pine" : "spruce") : h < 0.68 ? "spruce" : "fir";
  if (t.kind === 2) return "birch";
  if (t.kind === 3) return h < 0.36 ? "blossom" : "bush";
  if (world.inside(t.x, t.y) && world.waterDistance(t.x, t.y) < 8 && h < 0.5) return "willow";
  if (stand > 0.45 && h < 0.7) return "poplar";
  return h < 0.4 ? "round" : h < 0.74 ? "oak" : h < 0.84 ? "maple" : h < 0.94 ? "cherry" : "poplar";
}

/** Woods on the hills around, far beyond the playable part. Only for the eye. */
function horizon(world: HoleWorld, terrain: Terrain): Tree[] {
  const out: Tree[] = [];
  const [x0, y0, x1, y1] = world.view;
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const r0 = Math.min(x1 - x0, y1 - y0) / 2;
  for (let i = 0; i < 2600 && out.length < 620; i++) {
    const a = hash2(i, 1, 81) * 6.283;
    const r = r0 * 0.9 + hash2(i, 2, 81) ** 1.4 * 520;
    const [x, y] = [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    if (noise2(x / 95, y / 95, 82) < 0.08 || world.lineDistance(x, y) < 150) continue;
    if (x > x0 && x < x1 && y > y0 && y < y1 && (world.exactSurface(x, y) !== Surf.Rough || world.pathDistance(x, y) < 3)) continue;
    const pick = hash2(i, 3, 81);
    out.push({ x, y, z: terrain.heightAt(x, y), kind: noise2(x / 140, y / 140, 83) > 0 ? 0 : pick < 0.8 ? 1 : 2, s: 1 + hash2(i, 4, 81) * 0.7 });
  }
  return out;
}

type Slot = { tree: Tree; mesh: THREE.InstancedMesh; index: number; turn: number; show: number; z: number };

/** All trees of the hole in instanced meshes, one per species and level of detail. Those that block the view shrink away. */
export function Trees({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const kit = useMemo(
    () => ({ near: NAMES.map((n) => LOOKS[n].near()), far: NAMES.map((n) => LOOKS[n].far()), mat: treeMaterial() }),
    [],
  );
  useEffect(
    () => () => {
      for (const g of [...kit.near, ...kit.far]) g.dispose();
      kit.mat.dispose();
    },
    [kit],
  );

  const { meshes, slots } = useMemo(() => {
    const ranked = world.trees.map((tree) => ({ tree, d: world.lineDistance(tree.x, tree.y) })).sort((a, b) => a.d - b.d);
    const near = ranked.slice(0, MAX_NEAR).filter((t) => t.d < NEAR);
    const far = [...ranked.slice(near.length, near.length + MAX_FAR - 620).map((t) => t.tree), ...horizon(world, terrain)];
    const slots: Slot[] = [];
    const tint = new THREE.Color();
    const meshes: THREE.InstancedMesh[] = [];
    for (const [trees, geos, detailed] of [[near.map((t) => t.tree), kit.near, true], [far, kit.far, false]] as const) {
      const sorted = NAMES.map((): Tree[] => []);
      for (const t of trees) sorted[NAMES.indexOf(lookOf(world, t))].push(t);
      sorted.forEach((list, kind) => {
        if (!list.length) return;
        const mesh = new THREE.InstancedMesh(geos[kind], kit.mat, list.length);
        // Trees that far away throw no shadow anybody would notice.
        mesh.castShadow = detailed;
        list.forEach((tree, index) => {
          const h = hash2(Math.round(tree.x * 3), Math.round(tree.y * 3));
          const slot: Slot = { tree, mesh, index, turn: h * 6.28, show: 1, z: terrain.heightAt(tree.x, tree.y) - 0.05 };
          write(slot);
          const v = 0.9 + hash2(Math.round(tree.x), Math.round(tree.y), 4) * 0.2;
          mesh.setColorAt(index, tint.setRGB(v * (0.95 + h * 0.12), v, v * (0.93 + h * 0.1)));
          // A ball far off the line may lie among the simple ones, those must not stand in the picture either.
          if (detailed || world.inside(tree.x, tree.y)) slots.push(slot);
        });
        mesh.computeBoundingSphere();
        meshes.push(mesh);
      });
    }
    return { meshes, slots };
  }, [world, terrain, kit]);
  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes]);

  useFrame((_, dt) => {
    const cam = live.camera;
    const { x: bx, y: by, z: bz } = live.focus;
    const dx = bx - cam.x;
    const dy = by - cam.y;
    const len2 = dx * dx + dy * dy || 1;
    for (const s of slots) {
      const { tree } = s;
      const t = ((tree.x - cam.x) * dx + (tree.y - cam.y) * dy) / len2;
      const bush = tree.kind === 3;
      // Nothing may stand between the camera and the action, nor right in front of the lens.
      let hide = Math.hypot(tree.x - cam.x, tree.y - cam.y) < (bush ? 1.6 : 3.4) * tree.s + 0.8 && cam.z < s.z + (bush ? 2.4 : 11) * tree.s;
      if (!hide && t > 0 && t < 1.02) {
        const side = Math.hypot(tree.x - cam.x - dx * t, tree.y - cam.y - dy * t);
        const sight = cam.z + (bz - cam.z) * t;
        hide = side < (bush ? 1.4 : 3) * tree.s + 0.6 && sight < s.z + (bush ? 2 : 10.5) * tree.s;
      }
      const goal = hide ? 0 : 1;
      if (s.show === goal) continue;
      const step = dt * 5;
      s.show = goal > s.show ? Math.min(1, s.show + step) : Math.max(0, s.show - step);
      write(s);
      s.mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </group>
  );
}

const dummy = new THREE.Object3D();
function write(s: Slot) {
  const k = Math.max(0.0001, s.tree.s * s.show);
  dummy.position.set(s.tree.x, s.z, -s.tree.y);
  dummy.rotation.set(0, s.turn, 0);
  dummy.scale.set(k, k, k);
  dummy.updateMatrix();
  s.mesh.setMatrixAt(s.index, dummy.matrix);
}

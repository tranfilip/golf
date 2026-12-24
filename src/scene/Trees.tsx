"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { hash2, noise2 } from "@/game/geom";
import { live } from "@/game/live";
import { C, mix, rgb } from "@/game/palette";
import { Surf } from "@/game/surface";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld, Tree } from "@/game/world";
import { blob, build, lumpy, spun, turned, type Part, type XYZ } from "./shapes";
import { treeMaterial } from "./wind";

/** Trees closer to the hole than this throw a shadow. */
const CASTING = 62;
const MAX_CASTING = 420;
const MAX_TREES = 1500;
/** How far from the camera each level of detail reaches, in metres. The last one goes on to the horizon. */
const REACH = [46, 120, 240] as const;
type Level = 0 | 1 | 2 | 3;
const LEVELS = [0, 1, 2, 3] as const;

type Tones = readonly [string, string, string];
const ease = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** One storey of a conifer: a skirt with a thick round rim, lighter along the edge where the light catches it. */
const tier = (r: number, h: number, y: number, tones: Tones, turn: number) => (d: Level): Part => {
  const [low, mid, top] = tones.map(rgb);
  return {
    geo: d === 0
      ? turned([[0, h * 0.2], [r * 0.8, 0], [r, h * 0.06], [r * 0.9, h * 0.2], [r * 0.42, h * 0.62], [r * 0.1, h * 0.96], [0, h]], 18)
      : d === 1
        ? spun([[0, h * 0.2], [r * 0.84, 0], [r, h * 0.07], [r * 0.9, h * 0.2], [r * 0.4, h * 0.62], [0, h]], 11)
        : spun([[0, h * 0.15], [r * 0.95, 0.04 * h], [r * 0.45, h * 0.58], [0, h]], d === 2 ? 8 : 6),
    color: tones[1],
    shade: ([, py], [, ny]) => mix(mix(top, mid, ease(y + h * 0.1, y + h * 0.36, py)), low, ease(-0.02, 0.5, -ny)),
    at: [0, y, 0], turn: [(turn % 0.9) * 0.05, turn, (0.4 - (turn % 0.7)) * 0.07],
  };
};
/** Round crown with a flat underside, dark below and light on top. */
const crown = (r: number, at: XYZ, tones: Tones, seed: number, tall = 1) => (d: Level): Part => {
  const geo = blob(d === 0 ? (r > 1.2 ? 3 : 2) : d === 3 ? 0 : 1);
  const p = geo.getAttribute("position");
  for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.45) p.setY(i, -0.45 + (p.getY(i) + 0.45) * 0.35);
  const [low, mid, top] = tones.map(rgb);
  return {
    geo: lumpy(geo, 0.07, seed), color: tones[1], at, scale: [r, r * tall, r], turn: [0, seed * 1.7, 0],
    shade: ([, y], [, ny]) => {
      const lit = ((y - at[1]) / (r * tall)) * 0.55 + ny * 0.6;
      return lit > 0.1 ? mix(mid, top, ease(0.14, 0.72, lit)) : mix(low, mid, ease(-0.5, 0.05, lit));
    },
  };
};
/** Trunk that gets wider at the root. It has to reach well into the crown, whose underside is flat. */
const trunk = (r: number, h: number, color: string, at: XYZ = [0, 0, 0], turn: XYZ = [0, 0, 0]) => (d: Level): Part => {
  const points = turn[2] || turn[0] ? ([[r, 0], [r * 0.68, h]] as const) : ([[r * 1.6, 0], [r * 1.12, 0.42], [r * 0.9, h * 0.5], [r * 0.72, h]] as const);
  return {
    geo: (d === 0 ? turned(points, 14) : spun(d > 1 ? [points[0], points[points.length - 1]] : points, d === 1 ? 8 : 5)).translate(0, -h / 2, 0),
    color, at: [at[0], at[1] + h / 2 - 0.3, at[2]], turn,
  };
};
const dots = (n: number, r: number, y: number, tall: number, size: number, colors: readonly string[], d: Level): Part[] =>
  Array.from({ length: n }, (_, i) => {
    const a = i * 2.4;
    const v = 0.15 + 0.75 * hash2(i, 5, 3);
    const flat = Math.sqrt(1 - v * v);
    return {
      geo: blob(d === 0 ? 1 : 0), scale: size, color: colors[i % colors.length],
      at: [Math.cos(a) * r * flat, y + r * tall * v, Math.sin(a) * r * flat] as XYZ,
    };
  });

type Piece = (d: Level) => Part;
/** `near` is the whole tree, `far` the few pieces that make up its shape from a distance. */
type Look = { near: Piece[]; far: Piece[]; dots?: (d: Level) => Part[] };
const S = C.spruce;
const FIR = [S[0], S[2], "#66c385"] as const;
const PINE = "#b0693f";

/** Sizes follow the crowns the ball can hit. */
const LOOKS = {
  spruce: {
    near: [trunk(0.34, 2.2, C.barkDark), tier(2.45, 3.3, 1.35, S, 0.2), tier(2.05, 3, 3.2, S, 0.65), tier(1.6, 2.8, 5, S, 1.25), tier(1.1, 2.7, 6.9, S, 0.35)],
    far: [trunk(0.35, 2, C.barkDark), tier(2.4, 4.6, 1.3, S, 0), tier(1.65, 4.9, 4.6, S, 0.6)],
  },
  fir: {
    near: [trunk(0.3, 1.6, C.bark), tier(2.2, 2.9, 0.85, FIR, 0.2), tier(1.7, 2.6, 2.7, FIR, 0.9), tier(1.1, 2.6, 4.5, FIR, 0.4)],
    far: [tier(2.15, 3.9, 0.85, FIR, 0), tier(1.35, 3.5, 3.6, FIR, 0.6)],
  },
  pine: {
    near: [
      trunk(0.3, 7.6, PINE), trunk(0.13, 2.2, PINE, [0.4, 4.2, 0], [0, 0, -0.9]),
      crown(1.9, [0.1, 7.7, 0], C.pine, 11, 0.62), crown(1.35, [-0.8, 6.6, 0.5], C.pine, 12, 0.6), crown(1.15, [1.35, 6.1, -0.2], C.pine, 13, 0.6),
    ],
    far: [trunk(0.32, 7.5, PINE), crown(1.9, [0.2, 7.6, 0], C.pine, 11, 0.66), crown(1.5, [-0.7, 6.6, 0.4], C.pine, 12, 0.62)],
  },
  round: {
    near: [
      trunk(0.36, 4.7, C.bark), trunk(0.16, 2, C.bark, [0.35, 2.4, 0.1], [0.1, 0, -0.75]),
      crown(2.25, [0, 5, 0], C.leaf, 1, 0.9), crown(1.6, [1.35, 6, 0.55], C.leaf, 2, 0.88), crown(1.5, [-1.15, 6.1, -0.7], C.leaf, 3, 0.92),
      crown(1.2, [-0.5, 4.5, 1.5], C.leaf, 4, 0.85), crown(1.15, [0.2, 7.1, 0], C.leaf, 5, 0.85),
    ],
    far: [trunk(0.4, 5, C.bark), crown(2.6, [0, 5.4, 0], C.leaf, 1, 0.95), crown(1.5, [0.6, 7.1, 0.2], C.leaf, 5, 0.9)],
  },
  oak: {
    near: [
      trunk(0.52, 5, C.barkDark), trunk(0.2, 2.4, C.barkDark, [0.5, 2, 0], [0, 0, -0.85]), trunk(0.2, 2.2, C.barkDark, [-0.45, 2.1, 0.2], [0.2, 0, 0.85]),
      crown(2.0, [0, 5.4, 0], C.oak, 21, 0.85), crown(1.7, [1.75, 4.8, 0.3], C.oak, 22, 0.8), crown(1.7, [-1.7, 4.9, -0.2], C.oak, 23, 0.8),
      crown(1.5, [0.2, 4.6, -1.7], C.oak, 24, 0.8), crown(1.4, [-0.2, 4.4, 1.7], C.oak, 25, 0.8), crown(1.35, [0.4, 6.9, 0], C.oak, 26, 0.8),
    ],
    far: [trunk(0.5, 5, C.barkDark), crown(2.2, [-1.3, 5, 0], C.oak, 21, 0.85), crown(2.1, [1.4, 4.9, 0.4], C.oak, 22, 0.85), crown(1.8, [0.2, 6.5, 0.1], C.oak, 26, 0.82)],
  },
  maple: {
    near: [trunk(0.3, 4.6, C.bark), crown(2.0, [0, 5, 0], C.maple, 31, 1.05), crown(1.35, [0.95, 6.3, 0.3], C.maple, 32, 0.95), crown(1.3, [-0.85, 6, -0.5], C.maple, 33, 1)],
    far: [trunk(0.32, 4.8, C.bark), crown(2.1, [-0.2, 5, 0], C.maple, 31, 1.05), crown(1.5, [0.6, 6.4, 0.2], C.maple, 32, 1)],
  },
  cherry: {
    near: [
      trunk(0.3, 4.4, C.barkDark), trunk(0.16, 2, C.barkDark, [0.35, 1.7, 0], [0, 0, -0.8]), trunk(0.15, 1.8, C.barkDark, [-0.3, 1.8, 0.1], [0, 0, 0.8]),
      crown(1.75, [0, 4.6, 0], C.cherry, 41, 0.8), crown(1.35, [1.35, 4.2, 0.3], C.cherry, 42, 0.78), crown(1.35, [-1.3, 4.3, -0.2], C.cherry, 43, 0.78), crown(1.1, [0.1, 5.7, 0.2], C.cherry, 44, 0.8),
    ],
    far: [trunk(0.3, 4.6, C.barkDark), crown(1.7, [-0.9, 4.4, 0], C.cherry, 41, 0.8), crown(1.6, [1, 4.4, 0.2], C.cherry, 42, 0.8), crown(1.3, [0, 5.5, 0], C.cherry, 44, 0.8)],
  },
  poplar: {
    near: [trunk(0.3, 3.6, C.bark), crown(1.35, [0, 4.2, 0], C.poplar, 51, 1.7), crown(1.15, [0.12, 6.8, 0.1], C.poplar, 52, 1.8), crown(0.72, [0, 9.1, 0], C.poplar, 53, 1.7)],
    far: [trunk(0.3, 4.4, C.bark), crown(1.35, [0, 5.8, 0], C.poplar, 51, 3)],
  },
  willow: {
    near: [
      trunk(0.42, 5, C.barkDark), crown(2.35, [0, 5.4, 0], C.willow, 60, 0.72),
      ...Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * 6.283;
        return crown(0.72, [Math.cos(a) * 2, 3.7 - (i % 3) * 0.25, Math.sin(a) * 2], C.willow, 61 + i, 2.5);
      }),
    ],
    far: [trunk(0.42, 5, C.barkDark), crown(2.2, [0, 5.3, 0], C.willow, 60, 0.75), crown(1.5, [-1.4, 3.8, 0.3], C.willow, 61, 1.25), crown(1.5, [1.4, 3.7, -0.2], C.willow, 62, 1.25)],
  },
  birch: {
    near: [
      trunk(0.2, 5, C.birchBark),
      ...[1.0, 1.75, 2.35, 3.1].map((y, i): Piece => (d) => ({
        geo: new THREE.CylinderGeometry(0.184 - i * 0.008, 0.192 - i * 0.008, 0.13 + (i % 2) * 0.08, d ? 8 : 14, 1, true), color: C.ink, at: [0, y, 0],
      })),
      crown(1.5, [0, 5.4, 0], C.birch, 4, 1.3), crown(1.1, [0.55, 7.1, 0.2], C.birch, 5, 1.25), crown(0.9, [-0.6, 6.4, -0.3], C.birch, 6, 1.2),
    ],
    far: [trunk(0.22, 5.4, C.birchBark), crown(1.5, [0, 5.4, 0], C.birch, 4, 1.3), crown(1.1, [0.3, 7.2, 0.1], C.birch, 5, 1.2)],
  },
  bush: {
    near: [crown(1.1, [0, 0.72, 0], C.bush, 6, 0.82), crown(0.8, [0.85, 0.52, 0.35], C.bush, 7, 0.85), crown(0.7, [-0.75, 0.45, 0.3], C.bush, 8, 0.8)],
    far: [crown(1.1, [0, 0.7, 0], C.bush, 6, 0.8), crown(0.8, [0.8, 0.5, 0.3], C.bush, 7, 0.8)],
  },
  blossom: {
    near: [crown(1.05, [0, 0.75, 0], C.bush, 9, 0.85), crown(0.75, [-0.8, 0.5, 0.2], C.bush, 10, 0.85)],
    far: [crown(1.2, [0, 0.7, 0], ["#4fae54", "#6cc65b", "#ff9db3"], 9, 0.78)],
    dots: (d) => dots(d ? 11 : 18, 1.02, 0.72, 0.84, d ? 0.15 : 0.13, ["#ff7f9f", "#ffffff", "#ff7f9f"], d),
  },
} satisfies Record<string, Look>;
type Name = keyof typeof LOOKS;
const NAMES = Object.keys(LOOKS) as Name[];

/** Models are the same for every hole and take a while to build, so they stay. Their copies on the graphics chip do not, see `Trees`. */
const models = new Map<string, THREE.BufferGeometry>();
function modelOf(name: Name, level: Level): THREE.BufferGeometry {
  const key = `${name}${level}`;
  let geo = models.get(key);
  if (!geo) {
    const look: Look = LOOKS[name];
    geo = build([...(level < 2 ? look.near : look.far).map((piece) => piece(level)), ...(level < 2 ? (look.dots?.(level) ?? []) : [])]);
    models.set(key, geo);
  }
  return geo;
}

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

/** Highest crown and widest reach of a tree of size 1, for telling whether it is in the picture. */
const [TALL, WIDE] = [11, 5.6];
/** The choice of trees holds until the camera has moved or turned this much, so it looks a little beyond the edges. */
const [STEP, SWING] = [2.5, 0.06];

/** All trees of a hole, sorted out by what the camera sees. */
class Woods {
  readonly meshes: THREE.InstancedMesh[] = [];
  /** Models that only throw shadows. They are drawn in the one frame in which the shadow map is. */
  readonly casters: THREE.InstancedMesh[] = [];
  private readonly n: number;
  private readonly place: Float32Array;
  private readonly size: Float32Array;
  private readonly tint: Float32Array;
  /** Cosine and sine of the turn, times the size. */
  private readonly turn: Float32Array;
  private readonly kind: Uint8Array;
  private readonly bush: Uint8Array;
  private readonly inPlay: Uint8Array;
  private readonly show: Float32Array;
  private readonly level: Uint8Array;
  /** Position in its mesh, −1 for trees out of the picture. */
  private readonly slot: Int32Array;
  private readonly seen: Int32Array;
  private seenCount = 0;
  private readonly eye = new THREE.Vector3(Infinity, 0, 0);
  private readonly look = new THREE.Vector3();
  private lens = 0;
  private readonly slots: (THREE.InstancedMesh | undefined)[] = [];
  private readonly fill = new Int32Array(NAMES.length * LEVELS.length);

  constructor(world: HoleWorld, terrain: Terrain, readonly material: THREE.Material, readonly unseen: THREE.Material) {
    const ranked = world.trees.map((tree) => ({ tree, d: world.lineDistance(tree.x, tree.y) })).sort((a, b) => a.d - b.d);
    const casting = ranked.slice(0, MAX_CASTING).filter((t) => t.d < CASTING).length;
    const trees = [...ranked.slice(0, casting + MAX_TREES - 620).map((t) => t.tree), ...horizon(world, terrain)];
    const n = (this.n = trees.length);
    this.place = new Float32Array(n * 3);
    this.tint = new Float32Array(n * 3);
    this.turn = new Float32Array(n * 2);
    this.size = new Float32Array(n);
    this.show = new Float32Array(n).fill(1);
    this.kind = new Uint8Array(n);
    this.bush = new Uint8Array(n);
    this.inPlay = new Uint8Array(n);
    this.level = new Uint8Array(n).fill(9);
    this.slot = new Int32Array(n).fill(-1);
    this.seen = new Int32Array(n);
    const count = new Int32Array(NAMES.length);
    const throwing = new Int32Array(NAMES.length);
    trees.forEach((tree, i) => {
      const h = hash2(Math.round(tree.x * 3), Math.round(tree.y * 3));
      const v = 0.9 + hash2(Math.round(tree.x), Math.round(tree.y), 4) * 0.2;
      this.place.set([tree.x, terrain.heightAt(tree.x, tree.y) - 0.05, -tree.y], i * 3);
      this.tint.set([v * (0.95 + h * 0.12), v, v * (0.93 + h * 0.1)], i * 3);
      this.turn.set([Math.cos(h * 6.28) * tree.s, Math.sin(h * 6.28) * tree.s], i * 2);
      this.size[i] = tree.s;
      this.kind[i] = NAMES.indexOf(lookOf(world, tree));
      this.bush[i] = tree.kind === 3 ? 1 : 0;
      // Woods beyond the course are never in the way of anything.
      this.inPlay[i] = i < casting || world.inside(tree.x, tree.y) ? 1 : 0;
      count[this.kind[i]]++;
      if (i < casting) throwing[this.kind[i]]++;
    });
    const add = (kind: number, level: Level, size: number, mat: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(modelOf(NAMES[kind], level), mat, size);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      return mesh;
    };
    for (let kind = 0; kind < NAMES.length; kind++) {
      for (const level of LEVELS) {
        if (!count[kind]) {
          this.slots.push(undefined);
          continue;
        }
        const mesh = add(kind, level, count[kind], material);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count[kind] * 3), 3);
        mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        this.slots.push(mesh);
        this.meshes.push(mesh);
      }
      if (!throwing[kind]) continue;
      const caster = add(kind, 1, throwing[kind], unseen);
      caster.castShadow = true;
      let at = 0;
      for (let i = 0; i < casting; i++) if (this.kind[i] === kind) this.write(caster, at++, i);
      this.casters.push(caster);
    }
  }

  private write(mesh: THREE.InstancedMesh, at: number, i: number): void {
    const m = mesh.instanceMatrix.array;
    const o = at * 16;
    const k = Math.max(0.0001, this.show[i]);
    const [c, s] = [this.turn[i * 2] * k, this.turn[i * 2 + 1] * k];
    m[o] = m[o + 10] = c;
    m[o + 2] = -s;
    m[o + 8] = s;
    m[o + 5] = this.size[i] * k;
    m[o + 12] = this.place[i * 3];
    m[o + 13] = this.place[i * 3 + 1];
    m[o + 14] = this.place[i * 3 + 2];
    m[o + 15] = 1;
  }

  /** Whether a tree stands between the camera and the action, or right in front of the lens. */
  private inTheWay(i: number): boolean {
    const cam = live.camera;
    const { x: bx, y: by, z: bz } = live.focus;
    const x = this.place[i * 3];
    const y = -this.place[i * 3 + 2];
    const z = this.place[i * 3 + 1];
    const s = this.size[i];
    const bush = this.bush[i] === 1;
    const ax = x - cam.x;
    const ay = y - cam.y;
    const near = (bush ? 1.6 : 3.4) * s + 0.8;
    if (ax * ax + ay * ay < near * near && cam.z < z + (bush ? 2.4 : 11) * s) return true;
    const dx = bx - cam.x;
    const dy = by - cam.y;
    const t = (ax * dx + ay * dy) / (dx * dx + dy * dy || 1);
    if (t <= 0 || t >= 1.02) return false;
    const ox = ax - dx * t;
    const oy = ay - dy * t;
    const wide = (bush ? 1.4 : 3) * s + 0.6;
    return ox * ox + oy * oy < wide * wide && cam.z + (bz - cam.z) * t < z + (bush ? 2 : 10.5) * s;
  }

  /** Picks the trees in front of the camera and the model each of them deserves. */
  private choose(camera: THREE.PerspectiveCamera): void {
    camera.getWorldDirection(this.look);
    this.eye.copy(camera.position);
    this.lens = lensOf(camera);
    const { x: ex, y: ey, z: ez } = camera.position;
    const { x: fx, y: fy, z: fz } = this.look;
    // Taken from the lens itself, the picture may be slid aside to make room for a panel.
    EDGES.setFromProjectionMatrix(VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const zoom = Math.tan((camera.fov * Math.PI) / 360) / 0.466;
    this.fill.fill(0);
    this.seenCount = 0;
    for (let i = 0; i < this.n; i++) {
      const s = this.size[i];
      const r = (this.bush[i] ? 2 : WIDE + 1) * s + STEP;
      const px = this.place[i * 3];
      const py = this.place[i * 3 + 1] + (this.bush[i] ? 1 : TALL / 2) * s;
      const pz = this.place[i * 3 + 2];
      const [x, y, z] = [px - ex, py - ey, pz - ez];
      const deep = x * fx + y * fy + z * fz;
      let inside = deep > -r;
      const slack = -r - Math.abs(deep) * SWING * 1.5;
      for (let k = 0; k < 4 && inside; k++) {
        const { normal, constant } = EDGES.planes[k];
        inside = normal.x * px + normal.y * py + normal.z * pz + constant > slack;
      }
      if (!inside) {
        this.slot[i] = -1;
        this.level[i] = 9;
        continue;
      }
      const d = Math.sqrt(x * x + y * y + z * z) * zoom;
      let level = d < REACH[0] ? 0 : d < REACH[1] ? 1 : d < REACH[2] ? 2 : 3;
      // A tree near the border keeps the model it has.
      const was = this.level[i];
      if (was !== 9 && Math.abs(was - level) === 1 && Math.abs(d - REACH[Math.min(was, level)]) < REACH[Math.min(was, level)] * 0.07) level = was;
      const fresh = this.slot[i] < 0;
      this.level[i] = level;
      if (this.inPlay[i] && fresh) this.show[i] = this.inTheWay(i) ? 0 : 1;
      const m = this.kind[i] * LEVELS.length + level;
      const mesh = this.slots[m]!;
      const at = this.fill[m]++;
      this.slot[i] = at;
      this.write(mesh, at, i);
      const tint = mesh.instanceColor!.array;
      tint[at * 3] = this.tint[i * 3];
      tint[at * 3 + 1] = this.tint[i * 3 + 1];
      tint[at * 3 + 2] = this.tint[i * 3 + 2];
      this.seen[this.seenCount++] = i;
    }
    this.slots.forEach((mesh, m) => {
      if (!mesh) return;
      const count = this.fill[m];
      mesh.count = count;
      mesh.visible = count > 0;
      if (!count) return;
      const color = mesh.instanceColor!;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, count * 16);
      color.clearUpdateRanges();
      color.addUpdateRange(0, count * 3);
      mesh.instanceMatrix.needsUpdate = color.needsUpdate = true;
    });
  }

  update(camera: THREE.PerspectiveCamera, dt: number, shadows: boolean): void {
    for (const mesh of this.casters) mesh.visible = shadows;
    camera.updateMatrixWorld();
    camera.getWorldDirection(DIRECTION);
    if (this.eye.distanceToSquared(camera.position) > STEP * STEP || DIRECTION.dot(this.look) < Math.cos(SWING) || Math.abs(this.lens - lensOf(camera)) > 0.02)
      this.choose(camera);
    const step = dt * 5;
    for (let k = 0; k < this.seenCount; k++) {
      const i = this.seen[k];
      if (!this.inPlay[i]) continue;
      const goal = this.inTheWay(i) ? 0 : 1;
      const now = this.show[i];
      if (now === goal) continue;
      this.show[i] = goal > now ? Math.min(1, now + step) : Math.max(0, now - step);
      const mesh = this.slots[this.kind[i] * LEVELS.length + this.level[i]]!;
      this.write(mesh, this.slot[i], i);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    // The data of the models stays in memory for the next hole, only the copies on the graphics chip go.
    for (const mesh of [...this.meshes, ...this.casters]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }
}
const DIRECTION = new THREE.Vector3();
const VIEW = new THREE.Matrix4();
const EDGES = new THREE.Frustum();
/** Changes whenever the lens zooms or slides. */
const lensOf = ({ projectionMatrix: { elements: e } }: THREE.Camera) => e[0] + e[5] * 1.7 + e[8] * 2.3 + e[9] * 3.1;

/** All trees of the hole. Those far away are simple, those out of the picture are not drawn, and those that block the view shrink away. */
export function Trees({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const gl = useThree((s) => s.gl);
  const kit = useMemo(() => ({ mat: treeMaterial(), unseen: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }) }), []);
  useEffect(
    () => () => {
      kit.mat.dispose();
      kit.unseen.dispose();
    },
    [kit],
  );
  const woods = useMemo(() => new Woods(world, terrain, kit.mat, kit.unseen), [world, terrain, kit]);
  useEffect(() => () => woods.dispose(), [woods]);

  // After the camera has been moved, see `Director`.
  useFrame(({ camera }, dt) => woods.update(camera as THREE.PerspectiveCamera, dt, gl.shadowMap.needsUpdate));

  return (
    <group>
      {[...woods.meshes, ...woods.casters].map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </group>
  );
}

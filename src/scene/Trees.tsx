"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { hash2 } from "@/game/geom";
import { live } from "@/game/live";
import type { Terrain } from "@/game/terrain";
import { TREE_SIZE, type LookName } from "@/game/woods";
import type { HoleWorld } from "@/game/world";
import { DETAIL, detail, type Detail } from "./quality";
import { LEVELS, modelOf, type Level } from "./treemodels";
import { treeMaterial } from "./wind";
import { drawAlways } from "./shapes";

const NAMES = Object.keys(TREE_SIZE) as LookName[];

/** Trees closer to the hole than this throw a shadow. On lower levels of detail it is less, see quality.ts. */
const CASTING = DETAIL.high.shadow.trees;
const MAX_CASTING = 420;
const MAX_TREES = 1500;
/** What is left of a tree that stands in the way. Right in front of the lens there is nothing left of it. */
const GLASS = 0.17;
/** Trees of one model that can be glass at the same time. */
const PANES = 40;
/** Highest crown and widest reach of a tree of size 1, for telling whether it is in the picture. */
const [TALL, WIDE] = [11, 5.6];
/** The choice of trees holds until the camera has moved or turned this much, so it looks a little beyond the edges. */
const [STEP, SWING] = [2.5, 0.06];

/** All trees of a hole, sorted out by what the camera sees. */
class Woods {
  readonly meshes: THREE.InstancedMesh[] = [];
  /** Models that only throw shadows. They are drawn in the one frame in which the shadow map is. */
  readonly casters: THREE.InstancedMesh[] = [];
  /** Trees that stand in the way are drawn by these: first only how deep they are, then their colour, so that one sees through all of a crown at once. */
  readonly glass: { depth: THREE.InstancedMesh; color: THREE.InstancedMesh; seen: THREE.InstancedBufferAttribute }[] = [];
  private readonly panes = new Int32Array(NAMES.length * 2).fill(-1);
  private readonly shown = new Int32Array(NAMES.length * 2);
  /** During the first pictures every model is sent to the graphics chip, also those that are not needed yet. */
  private fresh = 3;
  private readonly n: number;
  private readonly place: Float32Array;
  private readonly size: Float32Array;
  private readonly tint: Float32Array;
  /** Cosine and sine of the turn, times the size. */
  private readonly turn: Float32Array;
  private readonly kind: Uint8Array;
  private readonly bush: Uint8Array;
  private readonly inPlay: Uint8Array;
  /** Share of the woods from which on a tree is there, 0 for all that somebody could play from or hit. */
  private readonly from: Float32Array;
  /** How far each caster of `casters` stands from the line of the hole, the closest first. */
  private readonly thrown: Float32Array[] = [];
  private detail = DETAIL.high;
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

  constructor(world: HoleWorld, terrain: Terrain, { mat, unseen, deep, clear }: Record<"mat" | "unseen" | "deep" | "clear", THREE.Material>) {
    const ranked = world.trees.map((tree) => ({ tree, d: world.lineDistance(tree.x, tree.y) })).sort((a, b) => a.d - b.d);
    const casting = ranked.slice(0, MAX_CASTING).filter((t) => t.d < CASTING).length;
    const trees = [...ranked.slice(0, casting + MAX_TREES - 620).map((t) => t.tree), ...world.far];
    const n = (this.n = trees.length);
    this.place = new Float32Array(n * 3);
    this.tint = new Float32Array(n * 3);
    this.turn = new Float32Array(n * 2);
    this.size = new Float32Array(n);
    this.show = new Float32Array(n).fill(1);
    this.kind = new Uint8Array(n);
    this.bush = new Uint8Array(n);
    this.inPlay = new Uint8Array(n);
    this.from = new Float32Array(n);
    this.level = new Uint8Array(n).fill(9);
    this.slot = new Int32Array(n).fill(-1);
    this.seen = new Int32Array(n);
    const count = new Int32Array(NAMES.length);
    const throwing = new Int32Array(NAMES.length);
    trees.forEach((tree, i) => {
      const h = hash2(Math.round(tree.x * 3), Math.round(tree.y * 3));
      const v = 0.88 + hash2(Math.round(tree.x), Math.round(tree.y), 4) * 0.22;
      // Some are a little more yellow, others a little more blue.
      const warm = hash2(Math.round(tree.x), Math.round(tree.y), 7) - 0.5;
      this.place.set([tree.x, terrain.heightAt(tree.x, tree.y) - 0.05, -tree.y], i * 3);
      this.tint.set([v * (0.99 + warm * 0.14), v, v * (0.98 - warm * 0.22)], i * 3);
      this.turn.set([Math.cos(h * 6.28) * tree.s, Math.sin(h * 6.28) * tree.s], i * 2);
      this.size[i] = tree.s;
      this.kind[i] = NAMES.indexOf(tree.look);
      this.bush[i] = tree.kind === 3 ? 1 : 0;
      // Woods beyond the course are never in the way of anything.
      this.inPlay[i] = i < casting || world.inside(tree.x, tree.y) ? 1 : 0;
      if (!this.inPlay[i]) this.from[i] = hash2(Math.round(tree.x * 2), Math.round(tree.y * 2), 9);
      count[this.kind[i]]++;
      if (i < casting) throwing[this.kind[i]]++;
    });
    const add = (kind: number, level: Level, size: number, mat: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(modelOf(NAMES[kind], level), mat, size);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.matrixAutoUpdate = false;
      drawAlways(mesh);
      mesh.visible = false;
      return mesh;
    };
    for (let kind = 0; kind < NAMES.length; kind++) {
      for (const level of LEVELS) {
        if (!count[kind]) {
          this.slots.push(undefined);
          continue;
        }
        const mesh = add(kind, level, count[kind], mat);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count[kind] * 3), 3);
        mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        this.slots.push(mesh);
        this.meshes.push(mesh);
      }
      if (count[kind])
        for (const level of [0, 1] as const) {
          const [depth, color] = [add(kind, level, PANES, deep), add(kind, level, PANES, clear)];
          const geo = new THREE.BufferGeometry();
          for (const [name, data] of Object.entries(depth.geometry.attributes)) geo.setAttribute(name, data);
          geo.setIndex(depth.geometry.index);
          const seen = new THREE.InstancedBufferAttribute(new Float32Array(PANES), 1).setUsage(THREE.DynamicDrawUsage);
          geo.setAttribute("seen", seen);
          depth.geometry = color.geometry = geo;
          color.instanceMatrix = depth.instanceMatrix;
          color.instanceColor = depth.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PANES * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
          depth.renderOrder = 7;
          color.renderOrder = 7.5;
          this.panes[kind * 2 + level] = this.glass.push({ depth, color, seen }) - 1;
        }
      if (!throwing[kind]) continue;
      const caster = add(kind, 1, throwing[kind], unseen);
      caster.castShadow = true;
      const thrown = new Float32Array(throwing[kind]);
      let at = 0;
      for (let i = 0; i < casting; i++) {
        if (this.kind[i] !== kind) continue;
        thrown[at] = ranked[i].d;
        this.write(caster, at++, i, 1);
      }
      this.casters.push(caster);
      this.thrown.push(thrown);
    }
  }

  private write(mesh: THREE.InstancedMesh, at: number, i: number, k: number): void {
    const m = mesh.instanceMatrix.array;
    const o = at * 16;
    const c = this.turn[i * 2] * k;
    const s = this.turn[i * 2 + 1] * k;
    m[o] = m[o + 10] = c;
    m[o + 2] = -s;
    m[o + 8] = s;
    m[o + 5] = this.size[i] * k;
    m[o + 12] = this.place[i * 3];
    m[o + 13] = this.place[i * 3 + 1];
    m[o + 14] = this.place[i * 3 + 2];
    m[o + 15] = 1;
  }

  /** How much of a tree may be seen: less of it when it stands between the camera and the action, nothing right in front of the lens. */
  private goalOf(i: number): number {
    const cam = live.camera;
    const { x: bx, y: by, z: bz } = live.focus;
    const s = this.size[i];
    const { wide, base, trunk, top } = TREE_SIZE[NAMES[this.kind[i]]];
    const ax = this.place[i * 3] - cam.x;
    const ay = -this.place[i * 3 + 2] - cam.y;
    const foot = this.place[i * 3 + 1];
    const low = foot + base * s;
    const high = foot + top * s;
    const near = ax * ax + ay * ay;
    if (near < (wide * s + 1.6) ** 2 && cam.z < high + 1 && (cam.z > low - 1.2 || near < (trunk * s + 1) ** 2)) return 0;
    const dx = bx - cam.x;
    const dy = by - cam.y;
    const t = (ax * dx + ay * dy) / (dx * dx + dy * dy || 1);
    if (t <= 0 || t >= 1.02) return 1;
    const ox = ax - dx * t;
    const oy = ay - dy * t;
    const off = ox * ox + oy * oy;
    const z = cam.z + (bz - cam.z) * t;
    if (z > high + 0.4) return 1;
    return off < (z > low - 1 ? wide * s + 0.5 : trunk * s + 0.4) ** 2 ? GLASS : 1;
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
    const { reach, woods } = this.detail;
    this.fill.fill(0);
    this.seenCount = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.from[i] > woods) {
        this.slot[i] = -1;
        this.level[i] = 9;
        continue;
      }
      const s = this.size[i];
      const r = (this.bush[i] ? 2 : WIDE + 1) * s + STEP;
      const px = this.place[i * 3];
      const py = this.place[i * 3 + 1] + (this.bush[i] ? 1 : TALL / 2) * s;
      const pz = this.place[i * 3 + 2];
      const x = px - ex;
      const y = py - ey;
      const z = pz - ez;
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
      let level = d < reach[0] ? 0 : d < reach[1] ? 1 : d < reach[2] ? 2 : 3;
      // A tree near the border keeps the model it has.
      const was = this.level[i];
      if (was !== 9 && Math.abs(was - level) === 1 && Math.abs(d - reach[Math.min(was, level)]) < reach[Math.min(was, level)] * 0.07) level = was;
      const fresh = this.slot[i] < 0;
      this.level[i] = level;
      if (this.inPlay[i] && fresh) this.show[i] = this.goalOf(i);
      const m = this.kind[i] * LEVELS.length + level;
      const mesh = this.slots[m]!;
      const at = this.fill[m]++;
      this.slot[i] = at;
      this.write(mesh, at, i, this.show[i] === 1 ? 1 : HIDDEN);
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

  update(camera: THREE.PerspectiveCamera, dt: number, shadows: boolean, now: Detail): void {
    if (now !== this.detail) {
      this.detail = now;
      this.level.fill(9);
      this.eye.x = Infinity;
    }
    this.casters.forEach((mesh, k) => {
      mesh.visible = shadows;
      if (!shadows) return;
      const first = this.thrown[k].findIndex((d) => d >= now.shadow.trees);
      mesh.count = first < 0 ? this.thrown[k].length : first;
    });
    camera.updateMatrixWorld();
    camera.getWorldDirection(DIRECTION);
    if (this.eye.distanceToSquared(camera.position) > STEP * STEP || DIRECTION.dot(this.look) < Math.cos(SWING) || Math.abs(this.lens - lensOf(camera)) > 0.02)
      this.choose(camera);
    const step = dt * 5;
    this.shown.fill(0);
    for (let k = 0; k < this.seenCount; k++) {
      const i = this.seen[k];
      if (!this.inPlay[i]) continue;
      const goal = this.goalOf(i);
      const was = this.show[i];
      if (was === 1 && goal === 1) continue;
      const now = goal > was ? Math.min(goal, was + step) : Math.max(goal, was - step);
      this.show[i] = now;
      if ((was === 1) !== (now === 1)) {
        // From here on it is drawn by the other kind of mesh.
        const mesh = this.slots[this.kind[i] * LEVELS.length + this.level[i]]!;
        const at = this.slot[i];
        this.write(mesh, at, i, now === 1 ? 1 : HIDDEN);
        mesh.instanceMatrix.addUpdateRange(at * 16, 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (now < 1 && now > 0.01) this.turnToGlass(i, now);
    }
    if (this.fresh > 0) {
      this.fresh--;
      for (const mesh of this.meshes) mesh.visible ||= this.fresh > 0;
      if (!this.fresh) for (const mesh of this.meshes) mesh.visible = mesh.count > 0;
    }
    for (let p = 0; p < this.panes.length; p++) {
      if (this.panes[p] < 0) continue;
      const { depth, color, seen } = this.glass[this.panes[p]];
      const count = this.shown[p];
      depth.visible = color.visible = count > 0 || this.fresh > 0;
      depth.count = color.count = count;
      if (!count) continue;
      depth.instanceMatrix.needsUpdate = depth.instanceColor!.needsUpdate = seen.needsUpdate = true;
    }
  }

  private turnToGlass(i: number, now: number): void {
    const p = this.kind[i] * 2 + Math.min(1, this.level[i]);
    const at = this.shown[p];
    if (at >= PANES) return;
    this.shown[p]++;
    const { depth, seen } = this.glass[this.panes[p]];
    this.write(depth, at, i, 1);
    const tint = depth.instanceColor!.array;
    for (let k = 0; k < 3; k++) tint[at * 3 + k] = this.tint[i * 3 + k];
    seen.array[at] = now;
  }

  dispose(): void {
    // The data of the models stays in memory for the next hole, only the copies on the graphics chip go.
    for (const mesh of [...this.meshes, ...this.casters]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const { depth, color } of this.glass) {
      depth.geometry.dispose();
      depth.dispose();
      color.dispose();
    }
  }
}
/** Size of a tree that is not drawn. */
const HIDDEN = 0.0001;
const DIRECTION = new THREE.Vector3();
const VIEW = new THREE.Matrix4();
const EDGES = new THREE.Frustum();
/** Changes whenever the lens zooms or slides. */
const lensOf = ({ projectionMatrix: { elements: e } }: THREE.Camera) => e[0] + e[5] * 1.7 + e[8] * 2.3 + e[9] * 3.1;

/** All trees of the hole. Those far away are simple, those out of the picture are not drawn, and those that block the view turn to glass. */
export function Trees({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const gl = useThree((s) => s.gl);
  const kit = useMemo(
    () => ({
      mat: treeMaterial(), unseen: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
      deep: Object.assign(treeMaterial(true), { colorWrite: false }), clear: treeMaterial(true),
    }),
    [],
  );
  useEffect(() => () => Object.values(kit).forEach((m) => m.dispose()), [kit]);
  const woods = useMemo(() => new Woods(world, terrain, kit), [world, terrain, kit]);
  useEffect(() => () => woods.dispose(), [woods]);

  // After the camera has been moved, see `Director`.
  useFrame(({ camera }, dt) => woods.update(camera as THREE.PerspectiveCamera, dt, gl.shadowMap.needsUpdate, detail()));

  return (
    <group>
      {[...woods.meshes, ...woods.casters, ...woods.glass.flatMap((g) => [g.depth, g.color])].map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </group>
  );
}

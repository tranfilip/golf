"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { hash2 } from "@/game/geom";
import { live } from "@/game/live";
import type { Terrain } from "@/game/terrain";
import { TREE_SIZE, type LookName } from "@/game/woods";
import type { HoleWorld } from "@/game/world";
import { LEVELS, modelOf, type Level } from "./treemodels";
import { treeMaterial } from "./wind";

const NAMES = Object.keys(TREE_SIZE) as LookName[];

/** Trees closer to the hole than this throw a shadow. */
const CASTING = 62;
const MAX_CASTING = 420;
const MAX_TREES = 1500;
/** How far from the camera each level of detail reaches, in metres. The last one goes on to the horizon. */
const REACH = [46, 120, 240] as const;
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
      this.kind[i] = NAMES.indexOf(tree.look);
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

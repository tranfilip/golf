"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { hash2 } from "@/game/geom";
import { live } from "@/game/live";
import type { Terrain } from "@/game/terrain";
import { TREE_SIZE, type LookName } from "@/game/woods";
import type { HoleWorld } from "@/game/world";
import { borrow, forGood, takeOff } from "./chip";
import { DETAIL, detail, isCovered, type Detail } from "./quality";
import { LEVELS, modelOf, type Level } from "./treemodels";
import { treeMaterial } from "./wind";
import { drawAlways, send } from "./shapes";

const NAMES = Object.keys(TREE_SIZE) as LookName[];

/** Trees closer to the hole than this throw a shadow. On lower levels of detail it is less, see quality.ts. */
const CASTING = DETAIL.high.shadow.trees;
const MAX_CASTING = 900;
const MAX_TREES = 1500;
/** Trees so close to the hole that they may stand in the way of the view, wherever the course ends, and how many of them at most. */
const CLOSE = { reach: 62, most: 420 };
/** What is left of a tree that stands in the way. Right in front of the lens there is nothing left of it. */
const GLASS = 0.17;
/** Trees of one model that can be glass at the same time. */
const PANES = 40;
/** Highest crown and widest reach of a tree of size 1, for telling whether it is in the picture. */
const [TALL, WIDE] = [11, 5.6];
/** The choice of trees holds until the camera has moved or turned this much, so it looks a little beyond the edges. */
const [STEP, SWING] = [2.5, 0.06];
/** Seconds in which a tree goes over from one model to another one, and how many of each model can do so at the same time. The rest would have to jump. */
const FADE = 0.45;
const FADERS = 96;
/** Metres in a single picture that are no way but a cut to another camera. Behind a cut all is new anyway. */
const CUT = 20;
/** Trees are drawn from the front to the back, sorted into so many rings of so many metres around the camera. What stands behind another one is not painted then. */
const RINGS = { many: 64, wide: 6 };
/** In place of a level: trees that are left out on this level of detail, and those out of the picture. */
const [GONE, AWAY] = [LEVELS.length, 9];

/** A model with room for something more about each tree. The model itself is shared with everybody. */
function withSeen(model: THREE.BufferGeometry, size: number): { geo: THREE.BufferGeometry; seen: THREE.InstancedBufferAttribute } {
  const geo = borrow(new THREE.BufferGeometry(), model);
  const seen = new THREE.InstancedBufferAttribute(new Float32Array(size), 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
  geo.setAttribute("seen", seen);
  return { geo, seen };
}
const colors = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(size * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
type Kit = Record<"mat" | "unseen" | "deep" | "clear" | "fading", THREE.Material>;

/** All trees of a hole, sorted out by what the camera sees. */
class Woods {
  readonly meshes: THREE.InstancedMesh[] = [];
  /** Models that only throw shadows. They are drawn in the one frame in which the shadow map is. */
  readonly casters: THREE.InstancedMesh[] = [];
  /** Trees that stand in the way are drawn by these: first only how deep they are, then their colour, so that one sees through all of a crown at once. */
  readonly glass: { depth: THREE.InstancedMesh; color: THREE.InstancedMesh; seen: THREE.InstancedBufferAttribute }[] = [];
  private readonly panes = new Int32Array(NAMES.length * 2).fill(-1);
  private readonly shown = new Int32Array(NAMES.length * 2);
  /** Trees on the way from one model to another are drawn by these, once with each of the two. */
  readonly faders: ({ mesh: THREE.InstancedMesh; seen: THREE.InstancedBufferAttribute } | undefined)[] = [];
  private readonly busy = new Int32Array(NAMES.length * LEVELS.length);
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
  /** The level each tree comes from and how far it is on its way, 1 when it has arrived. */
  private readonly before: Uint8Array;
  private readonly arrived: Float32Array;
  /** Position in its mesh, −1 for trees out of the picture. */
  private readonly slot: Int32Array;
  private readonly seen: Int32Array;
  private seenCount = 0;
  /** All trees, the closest ones first, and the ring of each of them. */
  private readonly order: Int32Array;
  private readonly ring: Uint8Array;
  private readonly rings = new Int32Array(RINGS.many + 1);
  private readonly eye = new THREE.Vector3(Infinity, 0, 0);
  private readonly look = new THREE.Vector3();
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  private lens = 0;
  private readonly slots: (THREE.InstancedMesh | undefined)[] = [];
  private readonly fill = new Int32Array(NAMES.length * LEVELS.length);

  constructor(world: HoleWorld, terrain: Terrain, { mat, unseen, deep, clear, fading }: Kit) {
    const ranked = world.trees.map((tree) => ({ tree, d: world.lineDistance(tree.x, tree.y) })).sort((a, b) => a.d - b.d);
    const close = ranked.slice(0, CLOSE.most).filter((t) => t.d < CLOSE.reach).length;
    const near = ranked.slice(0, close + MAX_TREES - 620);
    const casting = near.slice(0, MAX_CASTING).filter((t) => t.d < CASTING).length;
    const trees = [...near.map((t) => t.tree), ...world.far];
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
    this.level = new Uint8Array(n).fill(AWAY);
    this.before = new Uint8Array(n).fill(AWAY);
    this.arrived = new Float32Array(n).fill(1);
    this.slot = new Int32Array(n).fill(-1);
    this.seen = new Int32Array(n);
    this.order = new Int32Array(n);
    this.ring = new Uint8Array(n);
    const count = new Int32Array(NAMES.length);
    /** The first tree of each kind. */
    const one = new Int32Array(NAMES.length);
    const throwing = new Int32Array(NAMES.length);
    trees.forEach((tree, i) => {
      const h = hash2(Math.round(tree.x * 3), Math.round(tree.y * 3));
      const v = 0.72 + hash2(Math.round(tree.x), Math.round(tree.y), 4) * 0.22;
      // Some are a little more yellow, others a little more blue.
      const warm = hash2(Math.round(tree.x), Math.round(tree.y), 7) - 0.5;
      this.place.set([tree.x, terrain.heightAt(tree.x, tree.y) - 0.05, -tree.y], i * 3);
      this.tint.set([v * (0.99 + warm * 0.14), v, v * (0.98 - warm * 0.22)], i * 3);
      this.turn.set([Math.cos(h * 6.28) * tree.s, Math.sin(h * 6.28) * tree.s], i * 2);
      this.size[i] = tree.s;
      this.kind[i] = NAMES.indexOf(tree.look);
      this.bush[i] = tree.kind === 3 ? 1 : 0;
      // Woods beyond the course are never in the way of anything.
      this.inPlay[i] = i < close || world.inside(tree.x, tree.y) ? 1 : 0;
      if (!this.inPlay[i]) this.from[i] = hash2(Math.round(tree.x * 2), Math.round(tree.y * 2), 9);
      if (!count[this.kind[i]]++) one[this.kind[i]] = i;
      if (i < casting) throwing[this.kind[i]]++;
    });
    const add = (kind: number, level: Level, size: number, mat: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(modelOf(NAMES[kind], level), mat, size);
      mesh.name = mat === fading ? "trees-fading" : mat === clear || mat === deep ? "trees-glass" : mat === unseen ? "trees-shadow" : "trees";
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.matrixAutoUpdate = false;
      drawAlways(mesh);
      mesh.visible = false;
      // A real tree from the start, so that every model has something to show when all of them are drawn once, see warmup.ts.
      return this.write(mesh, 0, one[kind], 1);
    };
    for (let kind = 0; kind < NAMES.length; kind++) {
      for (const level of LEVELS) {
        if (!count[kind]) {
          this.slots.push(undefined);
          this.faders.push(undefined);
          continue;
        }
        const mesh = add(kind, level, count[kind], mat);
        // The models for those close by come first, for the same reason.
        mesh.renderOrder = 0.1 * (level + 1);
        mesh.instanceColor = colors(count[kind]);
        this.paint(mesh, 0, one[kind]);
        this.slots.push(mesh);
        this.meshes.push(mesh);
        const many = Math.min(FADERS, count[kind]);
        const fader = add(kind, level, many, fading);
        const { geo, seen } = withSeen(fader.geometry, many);
        fader.geometry = geo;
        fader.instanceColor = colors(many);
        this.paint(fader, 0, one[kind]);
        seen.array[0] = 1;
        this.faders.push({ mesh: fader, seen });
      }
      if (count[kind])
        for (const level of [0, 1] as const) {
          const [depth, color] = [add(kind, level, PANES, deep), add(kind, level, PANES, clear)];
          const { geo, seen } = withSeen(depth.geometry, PANES);
          depth.geometry = color.geometry = geo;
          color.instanceMatrix = depth.instanceMatrix;
          color.instanceColor = depth.instanceColor = colors(PANES);
          this.paint(color, 0, one[kind]);
          seen.array[0] = GLASS;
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

  private write(mesh: THREE.InstancedMesh, at: number, i: number, k: number): THREE.InstancedMesh {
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
    return mesh;
  }

  private paint(mesh: THREE.InstancedMesh, at: number, i: number): void {
    const tint = mesh.instanceColor!.array;
    for (let k = 0; k < 3; k++) tint[at * 3 + k] = this.tint[i * 3 + k];
  }

  /** Whether a tree is there with all of its one model, neither glass nor on the way to another one. */
  private whole(i: number): boolean {
    return this.show[i] === 1 && this.arrived[i] === 1;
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

  private sort({ x, z }: THREE.Vector3): void {
    const { place, ring, rings, order, n } = this;
    rings.fill(0);
    for (let i = 0; i < n; i++) {
      const dx = place[i * 3] - x;
      const dz = place[i * 3 + 2] - z;
      ring[i] = Math.min(RINGS.many - 1, Math.sqrt(dx * dx + dz * dz) / RINGS.wide);
      rings[ring[i] + 1]++;
    }
    for (let k = 0; k < RINGS.many; k++) rings[k + 1] += rings[k];
    for (let i = 0; i < n; i++) order[rings[ring[i]]++] = i;
  }

  /**
   * Picks the trees in front of the camera and the model each of them deserves.
   * @param calm whether somebody is looking at these very trees, then none of them may jump from one model to another
   */
  private choose(camera: THREE.PerspectiveCamera, calm: boolean): void {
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
    this.sort(camera.position);
    // By its number: an iterator over such a list makes something new for every tree.
    for (let q = 0; q < this.n; q++) {
      const i = this.order[q];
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
      this.slot[i] = -1;
      if (!inside) {
        this.level[i] = AWAY;
        this.arrived[i] = 1;
        continue;
      }
      const d = Math.sqrt(x * x + y * y + z * z) * zoom;
      let level = this.from[i] > woods ? GONE : d < reach[0] ? 0 : d < reach[1] ? 1 : d < reach[2] ? 2 : 3;
      // A tree near the border keeps the model it has.
      const was = this.level[i];
      if (was < GONE && level < GONE && Math.abs(was - level) === 1 && Math.abs(d - reach[Math.min(was, level)]) < reach[Math.min(was, level)] * 0.07) level = was;
      this.level[i] = level;
      if (was === AWAY) {
        if (this.inPlay[i]) this.show[i] = this.goalOf(i);
      } else if (!calm || this.show[i] < 1) this.arrived[i] = 1;
      else if (was !== level) {
        // Halfway there it may turn back, then it goes on from where it is.
        this.arrived[i] = this.before[i] === level ? 1 - this.arrived[i] : 0;
        this.before[i] = was;
      }
      if (level === GONE) {
        if (this.arrived[i] < 1) this.seen[this.seenCount++] = i;
        continue;
      }
      const m = this.kind[i] * LEVELS.length + level;
      const mesh = this.slots[m]!;
      const at = this.fill[m]++;
      this.slot[i] = at;
      this.write(mesh, at, i, this.whole(i) ? 1 : HIDDEN);
      this.paint(mesh, at, i);
      this.seen[this.seenCount++] = i;
    }
    for (let m = 0; m < this.slots.length; m++) {
      const mesh = this.slots[m];
      if (!mesh) continue;
      const count = this.fill[m];
      mesh.count = count;
      mesh.visible = count > 0;
      if (!count) continue;
      send(mesh.instanceMatrix, count);
      send(mesh.instanceColor!, count);
    }
  }

  update(camera: THREE.PerspectiveCamera, dt: number, shadows: boolean, now: Detail): void {
    if (now !== this.detail) {
      this.detail = now;
      this.eye.x = Infinity;
    }
    for (let k = 0; k < this.casters.length; k++) {
      const mesh = this.casters[k];
      mesh.visible = shadows;
      if (!shadows) continue;
      const thrown = this.thrown[k];
      let count = 0;
      while (count < thrown.length && thrown[count] < now.shadow.trees) count++;
      mesh.count = count;
    }
    camera.updateMatrixWorld();
    camera.getWorldDirection(DIRECTION);
    const calm = dt > 0 && !isCovered() && this.last.distanceToSquared(camera.position) < CUT * CUT;
    this.last.copy(camera.position);
    if (!(this.eye.distanceToSquared(camera.position) <= STEP * STEP) || DIRECTION.dot(this.look) < Math.cos(SWING) || Math.abs(this.lens - lensOf(camera)) > 0.02)
      this.choose(camera, calm);
    // Nobody sees it, so there is no need for a way from one to the other.
    const step = isCovered() ? 1 : dt * 5;
    this.shown.fill(0);
    this.busy.fill(0);
    for (let k = 0; k < this.seenCount; k++) {
      const i = this.seen[k];
      const whole = this.whole(i);
      if (this.inPlay[i]) {
        const goal = this.goalOf(i);
        const was = this.show[i];
        if (was < 1 || goal < 1) {
          const now = (this.show[i] = goal > was ? Math.min(goal, was + step) : Math.max(goal, was - step));
          // Glass has a mesh of its own, it does not wait for another model.
          if (now < 1) this.arrived[i] = 1;
          if (now < 1 && now > 0.01) this.turnToGlass(i, now);
        }
      }
      if (this.arrived[i] < 1) {
        this.arrived[i] = Math.min(1, this.arrived[i] + dt / FADE);
        if (this.arrived[i] < 1 && !this.turnOver(i)) this.arrived[i] = 1;
      }
      if (this.whole(i) === whole || this.slot[i] < 0) continue;
      // From here on it is drawn by the other kind of mesh.
      const { instanceMatrix } = this.write(this.slots[this.kind[i] * LEVELS.length + this.level[i]]!, this.slot[i], i, whole ? HIDDEN : 1);
      instanceMatrix.addUpdateRange(this.slot[i] * 16, 16);
      instanceMatrix.needsUpdate = true;
    }
    for (let p = 0; p < this.panes.length; p++) {
      if (this.panes[p] < 0) continue;
      const { depth, color, seen } = this.glass[this.panes[p]];
      const count = this.shown[p];
      depth.visible = color.visible = count > 0;
      depth.count = color.count = count;
      if (!count) continue;
      send(depth.instanceMatrix, count);
      send(depth.instanceColor!, count);
      send(seen, count);
    }
    for (let m = 0; m < this.faders.length; m++) {
      const fader = this.faders[m];
      if (!fader) continue;
      const { mesh, seen } = fader;
      const count = (mesh.count = this.busy[m]);
      mesh.visible = count > 0;
      if (!count) continue;
      send(mesh.instanceMatrix, count);
      send(mesh.instanceColor!, count);
      send(seen, count);
    }
  }

  /** Draws a tree with the model it leaves and the one it gets, each in the pixels that the other one leaves out. False when there is no room for it. */
  private turnOver(i: number): boolean {
    if (!this.hasRoom(i, this.level[i]) || !this.hasRoom(i, this.before[i])) return false;
    this.fade(i, this.level[i], this.arrived[i]);
    this.fade(i, this.before[i], -this.arrived[i]);
    return true;
  }
  private hasRoom(i: number, level: number): boolean {
    const m = this.kind[i] * LEVELS.length + level;
    return level >= GONE || this.busy[m] < this.faders[m]!.mesh.instanceMatrix.count;
  }
  private fade(i: number, level: number, share: number): void {
    if (level >= GONE) return;
    const m = this.kind[i] * LEVELS.length + level;
    const { mesh, seen } = this.faders[m]!;
    const at = this.busy[m]++;
    this.write(mesh, at, i, 1);
    this.paint(mesh, at, i);
    seen.array[at] = share;
  }

  private turnToGlass(i: number, now: number): void {
    const p = this.kind[i] * 2 + Math.min(1, this.level[i]);
    const at = this.shown[p];
    if (at >= PANES) return;
    this.shown[p]++;
    const { depth, seen } = this.glass[this.panes[p]];
    this.write(depth, at, i, 1);
    this.paint(depth, at, i);
    seen.array[at] = now;
  }

  get all(): THREE.InstancedMesh[] {
    return [...this.meshes, ...this.casters, ...this.faders.flatMap((f) => f?.mesh ?? []), ...this.glass.flatMap((g) => [g.depth, g.color])];
  }

  /** The models stay on the graphics chip, all trees there are take up a single megabyte. Only the places of the trees go. */
  dispose(): void {
    for (const mesh of this.all) mesh.dispose();
    for (const { depth } of this.glass) takeOff(depth.geometry);
    for (const fader of this.faders) if (fader) takeOff(fader.mesh.geometry);
  }
}
/** Size of a tree that is not drawn. */
const HIDDEN = 0.0001;
const DIRECTION = new THREE.Vector3();
const VIEW = new THREE.Matrix4();
const EDGES = new THREE.Frustum();
/** Changes whenever the lens zooms or slides. */
const lensOf = ({ projectionMatrix: { elements: e } }: THREE.Camera) => e[0] + e[5] * 1.7 + e[8] * 2.3 + e[9] * 3.1;

const kit = (): Kit => ({
  mat: treeMaterial(), unseen: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  deep: Object.assign(treeMaterial("glass"), { colorWrite: false }), clear: treeMaterial("glass"), fading: treeMaterial("fading"),
});

/** All trees of the hole. Those far away are simple, those out of the picture are not drawn, and those that block the view turn to glass. */
export function Trees({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const gl = useThree((s) => s.gl);
  const woods = useMemo(() => new Woods(world, terrain, forGood("trees", kit)), [world, terrain]);
  useEffect(() => () => woods.dispose(), [woods]);

  // After the camera has been moved, see `Director`.
  useFrame(({ camera }, dt) => woods.update(camera as THREE.PerspectiveCamera, dt, gl.shadowMap.needsUpdate, detail()));

  return (
    <group>
      {woods.all.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </group>
  );
}

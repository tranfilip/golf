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
import { LEVELS, modelOf } from "./treemodels";
import { treeMaterial } from "./wind";
import { ledger, Roll } from "./ledger";
import { drawAlways } from "./shapes";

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

/** A model that is drawn once for each number in part `k` of a list. The model itself is shared with everybody. */
function copied(model: THREE.BufferGeometry, numbers: Roll, k: number): THREE.InstancedBufferGeometry {
  const geo = borrow(new THREE.InstancedBufferGeometry(), model);
  geo.setAttribute("tree", numbers.part(k));
  geo.boundingSphere = new THREE.Sphere();
  geo.instanceCount = 1;
  // For whoever wants to draw as many as there can be, see warmup.ts.
  geo.userData.room = numbers.rooms[k];
  return geo;
}
type Copies = THREE.Mesh<THREE.InstancedBufferGeometry>;
type Kit = Record<"mat" | "unseen" | "deep" | "clear" | "fading", THREE.Material> & { /** What there is to know about each tree, see `treeMaterial`. */ book: { value: THREE.Texture | null } };

/**
 * All trees of a hole, sorted out by what the camera sees. Where they stand is on the graphics chip from the start, and so is
 * every model. All that is ever sent while somebody plays are the numbers of the trees, see ledger.ts.
 */
class Woods {
  readonly meshes: Copies[] = [];
  /** Models that only throw shadows. They are drawn in the one frame in which the shadow map is. */
  readonly casters: THREE.InstancedMesh[] = [];
  /** Trees that stand in the way are drawn by these: first only how deep they are, then their colour, so that one sees through all of a crown at once. */
  readonly glass: ({ depth: Copies; color: Copies } | undefined)[] = [];
  private readonly shown = new Int32Array(NAMES.length * 2);
  /** Trees on the way from one model to another are drawn by these, once with each of the two. */
  readonly faders: (Copies | undefined)[] = [];
  private readonly busy = new Int32Array(NAMES.length * LEVELS.length);
  private readonly n: number;
  private readonly place: Float32Array;
  private readonly size: Float32Array;
  /** Place, size, turn and tone of all trees, for the graphics chip. */
  private readonly book: THREE.DataTexture;
  /** Which trees are drawn whole, model by model and level by level. */
  private readonly whole: Roll;
  /** The same for those that go over from one level to another, and behind them for those made of glass: each with its share. */
  private readonly passing: Roll;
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
  private readonly slots: (Copies | undefined)[] = [];
  private readonly fill = new Int32Array(NAMES.length * LEVELS.length);

  constructor(world: HoleWorld, terrain: Terrain, private readonly kit: Kit) {
    const { mat, unseen, deep, clear, fading } = kit;
    const ranked = world.trees.map((tree) => ({ tree, d: world.lineDistance(tree.x, tree.y) })).sort((a, b) => a.d - b.d);
    const close = ranked.slice(0, CLOSE.most).filter((t) => t.d < CLOSE.reach).length;
    const near = ranked.slice(0, close + MAX_TREES - 620);
    const casting = near.slice(0, MAX_CASTING).filter((t) => t.d < CASTING).length;
    const trees = [...near.map((t) => t.tree), ...world.far];
    const n = (this.n = trees.length);
    this.place = new Float32Array(n * 3);
    /** Cosine and sine of the turn times the size, how light it is and how warm. */
    const looks = new Float32Array(n * 4);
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
    const throwing = new Int32Array(NAMES.length);
    trees.forEach((tree, i) => {
      const h = hash2(Math.round(tree.x * 3), Math.round(tree.y * 3));
      const light = 0.72 + hash2(Math.round(tree.x), Math.round(tree.y), 4) * 0.22;
      const warm = hash2(Math.round(tree.x), Math.round(tree.y), 7) - 0.5;
      this.place.set([tree.x, terrain.heightAt(tree.x, tree.y) - 0.05, -tree.y], i * 3);
      looks.set([Math.cos(h * 6.28) * tree.s, Math.sin(h * 6.28) * tree.s, light, warm], i * 4);
      this.size[i] = tree.s;
      this.kind[i] = NAMES.indexOf(tree.look);
      this.bush[i] = tree.kind === 3 ? 1 : 0;
      // Woods beyond the course are never in the way of anything.
      this.inPlay[i] = i < close || world.inside(tree.x, tree.y) ? 1 : 0;
      if (!this.inPlay[i]) this.from[i] = hash2(Math.round(tree.x * 2), Math.round(tree.y * 2), 9);
      count[this.kind[i]]++;
      if (i < casting) throwing[this.kind[i]]++;
    });
    kit.book.value = this.book = ledger(n, (i, into, at) => {
      into.set(this.place.subarray(i * 3, i * 3 + 3), at);
      into[at + 3] = this.size[i];
      into.set(looks.subarray(i * 4, i * 4 + 4), at + 4);
    });
    const all = NAMES.flatMap((_, kind) => LEVELS.map(() => count[kind]));
    this.whole = new Roll(all);
    this.passing = new Roll([...all.map((many) => Math.min(FADERS, many)), ...NAMES.flatMap((_, kind) => [0, 1].map(() => (count[kind] ? PANES : 0)))], 2);
    // Real trees from the start, so that every model has something to show when all of them are drawn once, see warmup.ts.
    const put = new Int32Array(NAMES.length);
    for (let i = 0; i < n; i++) {
      const kind = this.kind[i];
      const at = put[kind]++;
      for (const level of LEVELS) {
        const m = kind * LEVELS.length + level;
        this.whole.array[this.whole.from[m] + at] = i + 1;
        if (at < this.passing.rooms[m]) this.pass(m, at, i, 1);
        const p = this.slotCount + kind * 2 + level;
        if (level < 2) for (let k = at; k < PANES; k += count[kind]) this.pass(p, k, i, GLASS);
      }
    }
    const add = (shape: THREE.InstancedBufferGeometry, mat: THREE.Material): Copies => {
      const mesh = new THREE.Mesh(shape, mat);
      mesh.name = mat === fading ? "trees-fading" : mat === clear || mat === deep ? "trees-glass" : "trees";
      mesh.matrixAutoUpdate = mesh.frustumCulled = mesh.visible = false;
      return mesh;
    };
    for (let kind = 0; kind < NAMES.length; kind++) {
      for (const level of LEVELS) {
        if (!count[kind]) {
          this.slots.push(undefined);
          this.faders.push(undefined);
          continue;
        }
        const m = this.slots.length;
        const model = modelOf(NAMES[kind], level);
        const mesh = add(copied(model, this.whole, m), mat);
        // The models for those close by come first, for the same reason.
        mesh.renderOrder = 0.1 * (level + 1);
        this.slots.push(mesh);
        this.meshes.push(mesh);
        this.faders.push(add(copied(model, this.passing, m), fading));
      }
      for (const level of [0, 1] as const) {
        if (!count[kind]) {
          this.glass.push(undefined);
          continue;
        }
        const shape = copied(modelOf(NAMES[kind], level), this.passing, this.slotCount + this.glass.length);
        const [depth, color] = [add(shape, deep), add(shape, clear)];
        depth.renderOrder = 7;
        color.renderOrder = 7.5;
        this.glass.push({ depth, color });
      }
      if (!throwing[kind]) continue;
      const caster = new THREE.InstancedMesh(modelOf(NAMES[kind], 1), unseen, throwing[kind]);
      caster.name = "trees-shadow";
      caster.matrixAutoUpdate = caster.visible = false;
      drawAlways(caster);
      caster.castShadow = true;
      const thrown = new Float32Array(throwing[kind]);
      let at = 0;
      for (let i = 0; i < casting; i++) {
        if (this.kind[i] !== kind) continue;
        thrown[at] = ranked[i].d;
        const [c, s] = looks.subarray(i * 4);
        PLACE.set(c, 0, s, this.place[i * 3], 0, this.size[i], 0, this.place[i * 3 + 1], -s, 0, c, this.place[i * 3 + 2], 0, 0, 0, 1);
        caster.setMatrixAt(at++, PLACE);
      }
      this.casters.push(caster);
      this.thrown.push(thrown);
    }
  }
  private readonly slotCount = NAMES.length * LEVELS.length;

  /** Puts a tree on place `at` of part `k` of those that are not simply there, with its share. */
  private pass(k: number, at: number, i: number, share: number): void {
    const { array, from } = this.passing;
    array[(from[k] + at) * 2] = i + 1;
    array[(from[k] + at) * 2 + 1] = share;
  }

  /** Whether a tree is there with all of its one model, neither glass nor on the way to another one. */
  private isWhole(i: number): boolean {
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
      const at = (this.slot[i] = this.whole.from[m] + this.fill[m]++);
      this.whole.array[at] = this.isWhole(i) ? i + 1 : -i - 1;
      this.seen[this.seenCount++] = i;
    }
    this.whole.send();
    for (let m = 0; m < this.slots.length; m++) {
      const mesh = this.slots[m];
      if (!mesh) continue;
      mesh.geometry.instanceCount = this.fill[m];
      mesh.visible = this.fill[m] > 0;
    }
  }

  update(camera: THREE.PerspectiveCamera, dt: number, shadows: boolean, now: Detail): void {
    this.kit.book.value = this.book;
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
      const whole = this.isWhole(i);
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
      if (this.isWhole(i) === whole || this.slot[i] < 0) continue;
      // From here on it is drawn by the other kind of mesh.
      this.whole.array[this.slot[i]] = whole ? -i - 1 : i + 1;
      this.whole.send();
    }
    let any = false;
    for (let p = 0; p < this.glass.length; p++) {
      const pane = this.glass[p];
      if (!pane) continue;
      const count = (pane.depth.geometry.instanceCount = this.shown[p]);
      pane.depth.visible = pane.color.visible = count > 0;
      any ||= count > 0;
    }
    for (let m = 0; m < this.faders.length; m++) {
      const fader = this.faders[m];
      if (!fader) continue;
      const count = (fader.geometry.instanceCount = this.busy[m]);
      fader.visible = count > 0;
      any ||= count > 0;
    }
    if (any) this.passing.send();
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
    return level >= GONE || this.busy[m] < this.passing.rooms[m];
  }
  private fade(i: number, level: number, share: number): void {
    if (level >= GONE) return;
    const m = this.kind[i] * LEVELS.length + level;
    this.pass(m, this.busy[m]++, i, share);
  }

  private turnToGlass(i: number, now: number): void {
    const p = this.kind[i] * 2 + Math.min(1, this.level[i]);
    if (this.shown[p] < PANES) this.pass(this.slotCount + p, this.shown[p]++, i, now);
  }

  get all(): THREE.Mesh[] {
    return [...this.meshes, ...this.casters, ...this.faders.flatMap((f) => f ?? []), ...this.glass.flatMap((g) => (g ? [g.depth, g.color] : []))];
  }

  /** The models stay on the graphics chip, all trees there are take up a single megabyte. Only the places of the trees go. */
  dispose(): void {
    for (const mesh of this.casters) mesh.dispose();
    for (const { geometry } of [...this.meshes, ...this.faders.flatMap((f) => f ?? []), ...this.glass.flatMap((g) => g?.depth ?? [])]) takeOff(geometry);
    this.book.dispose();
  }
}
const PLACE = new THREE.Matrix4();
const DIRECTION = new THREE.Vector3();
const VIEW = new THREE.Matrix4();
const EDGES = new THREE.Frustum();
/** Changes whenever the lens zooms or slides. */
const lensOf = ({ projectionMatrix: { elements: e } }: THREE.Camera) => e[0] + e[5] * 1.7 + e[8] * 2.3 + e[9] * 3.1;

const kit = (): Kit => {
  const book: Kit["book"] = { value: null };
  return {
    book, mat: treeMaterial(book), unseen: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    deep: Object.assign(treeMaterial(book, "glass"), { colorWrite: false }), clear: treeMaterial(book, "glass"), fading: treeMaterial(book, "fading"),
  };
};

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

"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { clamp, smoothstep } from "@/game/geom";
import { nowSeconds } from "@/game/live";
import { CAPPED, type CappedClub, type Outfit } from "@/game/outfit";
import type { GolferState } from "@/game/trip";
import { sizeOf } from "./clubheads";
import { HEAD_UP, REST, SLOTS, woodModels } from "./bag";
import { coverModel, coverShade } from "./covermodels";
import { SOFT } from "./finish";
import { B } from "./golfer/figure";
import { coverAt, inHand, uncovering } from "./golfer/pose";
import { pressAt, pressedShadow } from "./shadow";
import { brightMaterial, drawAlways, drawWithin, ownCopy } from "./shapes";

/** Where the hands and the bag are. Golfer and cart write it down in every picture, the headcovers go by it. */
export type Hold = {
  golfer: { root: THREE.Object3D; bones: THREE.Bone[] } | null;
  /** What carries the bag, the place of the bag on it, and how much of all that can be seen, see `Cart`. */
  bag: { body: THREE.Object3D; on: THREE.Matrix4; seen: number } | null;
};
export const newHold = (): Hold => ({ golfer: null, bag: null });

/** Size of the covers next to the bag they belong to, which is smaller on the cart than in its own frame. */
const SIZE = 1.18;
/** Further away nobody can make them out, metres. */
const SIGHT = 150;
/** Half the height of the picture at their place, in metres, from which on the plain models will do. */
const PLAIN = 3.4;
/** A cart that moves further than this from one picture to the next has been put somewhere else. */
const JUMP = 3;
/** Metres a chosen club stands out of the bag in the wardrobe. */
const RAISED = 0.075;

const breeze = { value: 0 };
/** Whatever hangs loose lags behind: ears, tufts, the tips of the wings. Each cover has a push of its own. */
function softMaterial(change: Partial<THREE.MeshLambertMaterial> = {}): THREE.MeshLambertMaterial {
  const mat = Object.assign(brightMaterial(0.12, false, SOFT), change);
  const dress = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, gl) => {
    dress.call(mat, s, gl);
    s.uniforms.uBreeze = breeze;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float loose;\nattribute vec4 lag;\nuniform float uBreeze;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed += loose * (lag.xyz + lag.w * vec3(sin(uBreeze * 9.0 + position.y * 31.0 + position.x * 17.0), 0.0, cos(uBreeze * 7.3 + position.y * 23.0 - position.x * 13.0)));`,
      );
  };
  mat.customProgramCacheKey = () => "headcover";
  return mat;
}

/** Longest of all that is drawn here, a whole club, in metres. */
const LARGEST = 1.6;
const [BALL, SPOT] = [new THREE.Sphere(), new THREE.Vector3()];
/** Ball around the places of all copies. */
function around(mesh: THREE.InstancedMesh): THREE.Sphere {
  const place = (i: number) => SPOT.fromArray(mesh.instanceMatrix.array, i * 16 + 12);
  BALL.center.copy(place(0));
  BALL.radius = 0;
  for (let i = 1; i < mesh.count; i++) BALL.radius = Math.max(BALL.radius, BALL.center.distanceTo(place(i)));
  return BALL;
}

/** All copies of one model, drawn at once. Those on a cart that has turned to glass are drawn on their own: first only their depth, then their colour. */
class Copies {
  readonly all: THREE.InstancedMesh[];
  private readonly levels: THREE.BufferGeometry[];
  private readonly lags: THREE.InstancedBufferAttribute[];
  private readonly n = [0, 0];
  private near = false;
  /** Clubs are stiff: what tells how far something lags behind stays the same and does not go to the chip again. */
  private soft = false;

  constructor(models: THREE.BufferGeometry[], most: number, solid: THREE.Material, deep: THREE.Material, clear: THREE.Material) {
    this.lags = [0, 1].map(() => new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute);
    const own = (g: THREE.BufferGeometry, lag: number) => {
      const out = ownCopy(g);
      if (!out.hasAttribute("loose")) out.setAttribute("loose", new THREE.BufferAttribute(new Float32Array(out.getAttribute("position").count), 1));
      return out.setAttribute("lag", this.lags[lag]);
    };
    // The plain model comes last, it is all a ghost needs.
    this.levels = [...models.map((g) => own(g, 0)), own(models[models.length - 1], 1)];
    this.all = [solid, deep, clear].map((material, i) => {
      const mesh = new THREE.InstancedMesh(this.levels[i ? models.length : 0], material, most);
      mesh.name = i ? "cover-ghost" : "cover";
      drawWithin(mesh, [0, 0, 0], 0);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (i) mesh.renderOrder = 6.5 + i * 0.5;
      return mesh;
    });
    this.all[2].instanceMatrix = this.all[1].instanceMatrix;
    this.all[0].userData.models = this.levels.slice(0, models.length);
  }

  begin(): void {
    this.n[0] = this.n[1] = 0;
    this.near = false;
  }
  add(at: THREE.Matrix4, ghost: boolean, near: boolean, lag?: THREE.Vector4): void {
    const k = ghost ? 1 : 0;
    const i = this.n[k]++;
    this.all[k].setMatrixAt(i, at);
    if (lag) {
      this.lags[k].setXYZW(i, lag.x, lag.y, lag.z, lag.w);
      this.soft = true;
    }
    this.near ||= near;
  }
  end(): void {
    this.all[0].geometry = this.levels[this.near ? 0 : this.levels.length - 2];
    this.all.forEach((mesh, i) => {
      mesh.count = this.n[i ? 1 : 0];
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) return;
      const { center, radius } = around(mesh);
      mesh.boundingSphere!.center.copy(center);
      mesh.boundingSphere!.radius = radius + LARGEST;
      mesh.instanceMatrix.needsUpdate = true;
      if (this.soft) this.lags[i ? 1 : 0].needsUpdate = true;
    });
  }
  dispose(): void {
    for (const it of [...this.all, ...this.levels]) it.dispose();
  }
}

type Place = { p: THREE.Vector3; q: THREE.Quaternion; s: number };
const newPlace = (): Place => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 1 });
const setPlace = (to: Place, from: Place) => {
  to.p.copy(from.p);
  to.q.copy(from.q);
  to.s = from.s;
};
const mixPlace = (to: Place, from: Place, k: number) => {
  to.p.lerp(from.p, k);
  to.q.slerp(from.q, k);
  to.s += (from.s - to.s) * k;
};
/** One cover: on its club in the bag, with the golfer, or waiting at the edge of the bag. From one to the other it flies. */
const newCover = () => ({
  at: "" as "" | "bag" | "hand" | "rest", now: newPlace(), from: newPlace(), since: 0, long: 0, high: 0, turns: 0,
  /** Where it was in the last picture and how fast, and how far everything loose is off its place. */
  last: new THREE.Vector3(), v: new THREE.Vector3(), off: new THREE.Vector3(), push: new THREE.Vector3(), known: false, up: 0,
});

const ONE = new THREE.Vector3(1, 1, 1);
const X = new THREE.Vector3(1, 0, 0);

type Props = {
  hold: Hold;
  /** The golfer, or nobody if all clubs are in the bag. */
  state?: GolferState;
  floor(x: number, y: number): number;
  outfit: Outfit;
  time?(): number;
  /** Club that stands out of the bag a little, because the player is looking for a cover for it. */
  chosen?: CappedClub | null;
};

/**
 * The headcovers together with the four long clubs of the bag. They are at home neither on the cart nor with the golfer
 * but go from one to the other, so they have to come after both of them.
 */
export function Headcovers({ hold, state, floor, outfit, time = nowSeconds, chosen = null }: Props) {
  const { covers } = outfit;
  const designs = JSON.stringify(covers);
  // Trying on other covers must not cost another look at the shaders.
  const skin = useMemo(() => ({ solid: softMaterial(), deep: softMaterial({ transparent: true, colorWrite: false }), clear: softMaterial({ transparent: true }), shadow: pressedShadow() }), []);
  const kit = useMemo(() => {
    const { solid, deep, clear, shadow } = skin;
    const copies = (models: THREE.BufferGeometry[]) => new Copies(models, CAPPED.length, solid, deep, clear);
    const { shaft, driver, wood, hybrid } = woodModels();
    const [shafts, drivers, woods, hybrids] = [[shaft], [driver], [wood], [hybrid]].map(copies);
    const heads = { driver: drivers, wood3: woods, wood5: woods, hybrid: hybrids };
    const byDesign = new Map<string, Copies>();
    const mine = Object.fromEntries(CAPPED.map((club) => {
      const cap = covers[club];
      const model = coverModel(cap);
      const key = `${cap.id} ${cap.coat}`;
      if (model && !byDesign.has(key)) byDesign.set(key, copies([model, coverModel(cap, false)!]));
      return [club, model && byDesign.get(key)!];
    })) as Record<CappedClub, Copies | null>;
    const flat = new THREE.InstancedMesh(ownCopy(coverShade()), shadow.material, CAPPED.length);
    flat.name = "cover-shadow";
    drawAlways(flat);
    flat.renderOrder = 2;
    const sets = [shafts, drivers, woods, hybrids, ...byDesign.values()];
    const root = new THREE.Group();
    root.add(...sets.flatMap((c) => c.all), flat);
    return { shafts, heads, mine, sets, flat, root };
  }, [designs, skin]);
  // They stay where they are while the player tries on other ones.
  const run = useMemo(() => ({
    covers: Object.fromEntries(CAPPED.map((club) => [club, newCover()])) as Record<CappedClub, ReturnType<typeof newCover>>,
    bag: new THREE.Matrix4(), slot: new THREE.Matrix4(), it: new THREE.Matrix4(), home: newPlace(), rest: newPlace(), goal: newPlace(), size: new THREE.Vector3(),
    tip: new THREE.Vector3(), dir: new THREE.Vector3(), way: new THREE.Vector3(), pull: new THREE.Vector3(), turn: new THREE.Quaternion(), lag: new THREE.Vector4(), x: NaN, y: NaN,
  }), []);
  useEffect(
    () => () => {
      for (const it of [...kit.sets, kit.flat, kit.flat.geometry]) it.dispose();
    },
    [kit],
  );
  useEffect(() => () => [skin.solid, skin.deep, skin.clear, skin.shadow.material].forEach((it) => it.dispose()), [skin]);

  useFrame(({ camera }, rawDt) => {
    const { bag } = hold;
    const g = state;
    const dt = clamp(rawDt, 0.001, 0.05);
    const now = time();
    const { home, rest, goal, size, tip, dir, way, pull, turn, lag, it, slot } = run;
    if (bag) {
      bag.body.updateWorldMatrix(true, false);
      run.bag.multiplyMatrices(bag.body.matrixWorld, bag.on);
    }
    const big = size.setFromMatrixColumn(run.bag, 0).length();
    way.setFromMatrixPosition(run.bag);
    const away = way.distanceTo(camera.position);
    kit.root.visible = !!bag && big > 0.05 && away < SIGHT;
    const jumped = !(Math.hypot(way.x - run.x, way.z - run.y) < JUMP);
    run.x = way.x;
    run.y = way.z;
    if (!kit.root.visible) return;
    breeze.value = now % 1000;
    const { seen } = bag!;
    const lens = Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360);
    const near = way.distanceTo(camera.position) * lens < PLAIN;
    skin.deep.opacity = skin.clear.opacity = seen;
    for (const c of kit.sets) c.begin();
    let shades = 0;

    for (const club of CAPPED) {
      const c = run.covers[club];
      const model = kit.mine[club];
      c.up += ((chosen === club ? RAISED : 0) - c.up) * (1 - Math.exp(-9 * dt));
      slot.copy(SLOTS[club]).multiply(it.makeTranslation(0, c.up, 0));
      inBag(home, run.bag, slot, big);
      inBag(rest, run.bag, REST, big);
      const held = !!g && !!hold.golfer && g.club === club && inHand(g);

      // --- cover ---------------------------------------------------------------
      if (model) {
        const at = !held ? "bag" : g.capped ? "hand" : "rest";
        if (at === "hand") {
          const { root, bones } = hold.golfer!;
          const u = uncovering(g!);
          const end = bones[B.hosel];
          coverAt(end.position, dir.set(0, -1, 0).applyQuaternion(end.quaternion), bones[B.handL].position, u, goal.p, goal.q);
          root.updateWorldMatrix(true, false);
          goal.p.applyMatrix4(root.matrixWorld);
          goal.q.premultiply(root.getWorldQuaternion(turn));
          goal.s = home.s;
          if (u.out < 1) {
            mixPlace(home, goal, u.out);
            setPlace(goal, home);
            inBag(home, run.bag, slot, big);
          }
          mixPlace(goal, rest, u.laid);
        } else setPlace(goal, at === "bag" ? home : rest);

        if (at !== c.at) {
          const far = c.at && !jumped ? c.now.p.distanceTo(goal.p) : 0;
          c.long = 0;
          // Into the hand it comes with its club, from there and at the bag it goes on its own.
          if (at !== "hand" && far > 0.04 && far < 70) {
            setPlace(c.from, c.now);
            c.since = now;
            const tossed = far > 1.4;
            c.long = tossed ? clamp(0.5 + far * 0.03, 0.6, 1.2) : 0.38;
            c.high = tossed ? 0.45 + far * 0.1 : 0.17;
            c.turns = tossed ? 1 : 0;
          }
          c.at = at;
        }
        const k = c.long && !jumped ? (now - c.since) / c.long : 1;
        if (k >= 1 || k < 0) c.long = 0;
        else {
          const { p, q } = goal;
          p.lerp(c.from.p, 1 - (c.turns ? k : smoothstep(k)));
          p.y += 4 * c.high * k * (1 - k);
          q.slerp(c.from.q, 1 - smoothstep(k)).multiply(turn.setFromAxisAngle(X, c.turns * 2 * Math.PI * smoothstep(k)));
          goal.s += (c.from.s - goal.s) * (1 - k);
        }

        // Ears and fur hang on springs: they stay behind when it sets off, swing on when it stops and lie back in the wind.
        const moved = way.copy(goal.p).sub(c.last).divideScalar(dt);
        if (jumped || !c.at || moved.length() > 40) {
          c.known = false;
          c.off.set(0, 0, 0);
          c.push.set(0, 0, 0);
        } else {
          // How fast it was before it came into sight nobody knows, so there is no jolt in the first picture.
          if (!c.known) c.v.copy(moved);
          c.known = true;
          pull.copy(c.v);
          c.v.lerp(moved, 1 - Math.exp(-24 * dt));
          pull.sub(c.v).divideScalar(dt).clampLength(0, 40).multiplyScalar(0.0021).addScaledVector(c.v, -0.0026);
          // Every bump of the course goes through the cart into the ears.
          const bump = 0.014 * Math.min(1, c.v.length() / 7);
          pull.addScaledVector(size.setFromMatrixColumn(run.bag, 2).normalize(), bump * (Math.sin(now * 12.4 + slot.elements[12] * 30) + 0.6 * Math.sin(now * 19.7 + slot.elements[14] * 30)));
          pull.y += bump * Math.sin(now * 16.3 + slot.elements[14] * 40);
          pull.clampLength(0, 0.05);
          c.push.addScaledVector(pull.sub(c.off), 170 * dt).multiplyScalar(Math.exp(-8 * dt));
          c.off.addScaledVector(c.push, dt).clampLength(0, 0.07);
        }
        c.last.copy(goal.p);
        way.copy(c.off).applyQuaternion(turn.copy(goal.q).invert()).divideScalar(goal.s);
        lag.set(way.x, way.y, way.z, 0.0022 + 0.008 * Math.min(1, c.v.length() / 7));
        setPlace(c.now, goal);
        it.compose(goal.p, goal.q, size.setScalar(goal.s));
        const byBag = goal.p.distanceTo(rest.p) < 1;
        model.add(it, seen < 1 && byBag, goal.p.distanceTo(camera.position) * lens < PLAIN, lag);
        if (byBag) kit.flat.setMatrixAt(shades++, it);
      }

      // --- club ----------------------------------------------------------------
      if (held) continue;
      it.multiplyMatrices(run.bag, slot);
      kit.shafts.add(it, seen < 1, near);
      const bare = model ? smoothstep(c.now.p.distanceTo(home.p) / 0.2) : 1;
      if (bare < 0.01) continue;
      it.multiply(HEAD_UP).scale(tip.copy(ONE).multiplyScalar(bare * sizeOf(club)));
      kit.heads[club].add(it, seen < 1, near);
    }
    for (const c of kit.sets) c.end();
    kit.flat.count = shades;
    kit.flat.visible = shades > 0;
    kit.flat.instanceMatrix.needsUpdate = true;
    // On the same plane as the shadow of the cart, otherwise the two would come apart on a slope.
    way.setFromMatrixPosition(bag!.body.matrixWorld);
    pressAt(skin.shadow, way.x, -way.z, floor);
  });

  return <primitive object={kit.root} />;
}

const inside = new THREE.Matrix4();
const drawn = new THREE.Vector3();
/** Something in the frame of the bag as a place in the scene. */
function inBag(to: Place, bag: THREE.Matrix4, m: THREE.Matrix4, big: number): void {
  inside.multiplyMatrices(bag, m).decompose(to.p, to.q, drawn);
  to.s = big * SIZE;
}

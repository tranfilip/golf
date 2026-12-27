"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { clamp, long, smoothstep } from "@/game/geom";
import { nowSeconds } from "@/game/live";
import type { Outfit } from "@/game/outfit";
import { FLOOR, gripOf, STANCE, type CartState, type GolferState } from "@/game/trip";
import { headOf } from "../clubheads";
import { WEAR } from "../finish";
import type { Hold } from "../Headcovers";
import { brightMaterial, drawWithin, outlineOf, ownCopy } from "../shapes";
import { pressAt, pressedShadow, SUN } from "../shadow";
import { dressed } from "./body";
import { B, BONES } from "./figure";
import { A, applyPose, inHand, mix, newPose, poseOf, twirl, uncovering, type Pose } from "./pose";

/** Seconds of the passage from one act to the next. */
const PASSAGE: Partial<Record<GolferState["act"], number>> = { swing: 0.12, address: 0.32, walk: 0.24, climb: 0.2, ride: 0.2, draw: 0.24, stow: 0.24, unveil: 0.2 };
const UP = new THREE.Vector3(0, 1, 0);
/** Middle of a ball in the hand, seen from the wrist. The fingers point down the arm. */
const PALM = new THREE.Vector3(0, -0.12, 0.02);

/** The golfer never gets further away than this from the middle of his body, not even with the longest club in his hands and in the highest leap. Metres. */
const REACH = { middle: 1.1, far: 3.4 };

type Props = {
  state: GolferState; cart: CartState; floor(x: number, y: number): number; outfit: Outfit;
  /** Seconds that pass for the golfer. Usually those of the game, which stand still while it is paused. */
  time?(): number;
  /** Tells the headcovers where the hands and the club are. */
  hold?: Hold;
};

/**
 * The places of all bones go to the graphics chip as a small texture, anew for every picture. While the chip still paints
 * the picture before with it, writing to it can mean waiting for the end of that. So there are three that take turns.
 *
 * They have to be there before the picture is begun. The renderer itself would send them when the golfer's turn comes, and a
 * chip like that of an iPhone cannot take anything in while it paints: it would have to put the half finished picture away
 * with all of its samples, and fetch it again afterwards. On a large screen that takes longer than all of the painting.
 */
function takingTurns(skeleton: THREE.Skeleton, gl: THREE.WebGLRenderer): { next(): void; dispose(): void } {
  const { image } = skeleton.computeBoneTexture().boneTexture!;
  const all = [skeleton.boneTexture!, ...[1, 2].map(() => new THREE.DataTexture(skeleton.boneMatrices!, image.width, image.height, THREE.RGBAFormat, THREE.FloatType))];
  let at = -1;
  const { update } = skeleton;
  // The renderer asks for the places once for every picture, before it has begun with it.
  skeleton.update = () => {
    update.call(skeleton);
    gl.initTexture(skeleton.boneTexture!);
  };
  const next = () => {
    // All of them get their place on the chip with the first picture, not one after the other while somebody is looking already.
    if (at < 0)
      for (const map of all) {
        map.needsUpdate = true;
        gl.initTexture(map);
      }
    skeleton.boneTexture = all[++at % all.length];
  };
  return { next, dispose: () => all.forEach((map) => map.dispose()) };
}

/** The golfer. Reads his state every frame and glides from pose to pose. A new outfit makes a new model, the movement goes on. */
export function Golfer({ state, cart, floor, outfit, time = nowSeconds, hold }: Props) {
  const { body } = outfit;
  // The dressing room has a renderer of its own.
  const gl = useThree((s) => s.gl);
  const rig = useMemo(() => {
    const geometry = ownCopy(dressed(outfit));
    const material = brightMaterial(0.12, false, WEAR);
    const shadow = pressedShadow();
    const root = new THREE.Group();
    const bones = BONES.map(() => new THREE.Bone());
    const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
    const places = takingTurns(skeleton, gl);
    const outline = outlineOf(geometry);
    const meshes = [new THREE.SkinnedMesh(geometry, material), new THREE.SkinnedMesh(outline, shadow.material)].map((mesh) => {
      drawWithin(mesh, [0, REACH.middle, 0], REACH.far);
      mesh.bind(skeleton, new THREE.Matrix4());
      return mesh;
    });
    meshes[0].name = "golfer";
    meshes[1].name = "golfer-shadow";
    meshes[1].renderOrder = 2;
    root.add(...bones, ...meshes);
    const tilt = new THREE.Quaternion();
    return { geometry, outline, material, shadow, shade: meshes[1].boundingSphere!, root, bones, places, tilt, still: new THREE.Quaternion(), palm: new THREE.Vector3(), euler: new THREE.Euler(0, 0, 0, "YXZ"), act: "" as string, club: "" as string, since: 0, x: NaN, y: NaN, now: newPose(), from: newPose(), shown: newPose(), ride: { steer: 0, push: 0, aside: 0 } };
  }, [outfit, gl]);
  useEffect(
    () => () => {
      rig.geometry.dispose();
      rig.outline.dispose();
      rig.material.dispose();
      rig.shadow.material.dispose();
      rig.places.dispose();
    },
    [rig],
  );

  useFrame((_, rawDt) => {
    const g = state;
    const now = time();
    const dt = Math.min(rawDt, 0.05);
    const cos = Math.cos(g.face);
    const sin = Math.sin(g.face);
    const ground = floor(g.x, g.y);
    /** Height of the ground next to the golfer: metres to his left and in front of him. */
    const under = (left: number, front: number) => floor(g.x + cos * front - sin * left, g.y + sin * front + cos * left) - ground;

    const stroke = g.act === "address" || g.act === "swing";
    const { far, ahead } = STANCE[gripOf(g.club)];
    const tilt = cart.tilt;
    rig.ride.steer = tilt?.steer ?? cart.steer;
    rig.ride.push = tilt?.dip ?? 0;
    rig.ride.aside = Math.atan2(cos * (cart.y - g.y) - sin * (cart.x - g.x), cos * (cart.x - g.x) + sin * (cart.y - g.y));
    const goal = poseOf(g, now, rig.ride, stroke ? clamp(under(ahead, far) + (g.tee ?? 0) * 0.8, -0.3, 0.3) : 0, body);

    // Whatever he has been doing fades out while the next act already runs at its own pace.
    const act = g.act === "address" && g.back > 0 ? "strike" : g.act;
    const club = g.act === "address" ? g.club : "";
    const { now: pose, from, shown } = rig;
    const moved = !(long(g.x - rig.x, g.y - rig.y) < 2);
    if (act !== rig.act || club !== rig.club) {
      const k = moved ? 0 : 1;
      mix(from, pose, k, goal, -k);
      rig.since = now;
      rig.act = act;
      rig.club = club;
    }
    const left = 1 - smoothstep((now - rig.since) / (PASSAGE[g.act] ?? 0.3));
    const direct = g.act === "swing" || g.act === "walk" || g.act === "climb" || g.act === "draw" || g.act === "stow" || g.act === "unveil" || (g.act === "address" && g.back > 0);
    const rate = direct || moved ? 1 : 1 - Math.exp(-16 * dt);
    mix(shown, goal, 1, from, left);
    mix(pose, pose, 1 - rate, shown, rate);
    mix(shown, pose, 1, pose, 0);
    rig.x = g.x;
    rig.y = g.y;

    // Feet and club feel the ground, unless he sits in the cart or flies through the air.
    const seated = clamp((g.up ?? 0) / FLOOR, 0, 1);
    if (g.act !== "ride" && g.act !== "climb" && g.act !== "triumph") {
      const l = stand(shown.footL, under);
      const r = stand(shown.footR, under);
      const sink = Math.min(l, r) * 0.75 + Math.max(l, r) * 0.25;
      shown.hips[1] += Math.min(0, sink);
      settle(shown, under);
    }
    const wink = now % 3.7;
    const blink = wink < 0.13 ? Math.abs(wink / 0.065 - 1) : 1;
    // Under its cover the head of a club takes no room.
    const bare = g.capped ? smoothstep(uncovering(g).off / 0.2) : 1;
    rig.places.next();
    applyPose(rig.bones, shown, headOf(g.club), inHand(g), blink, body, bare);
    if (hold) hold.golfer = rig;

    // In the cart he leans with it.
    let y = ground;
    rig.tilt.identity();
    if (tilt && seated > 0) {
      const dx = g.x - cart.x;
      const dy = g.y - cart.y;
      const cc = Math.cos(cart.yaw);
      const cs = Math.sin(cart.yaw);
      const nose = tilt.nose + Math.tan(tilt.dip);
      const side = tilt.side - Math.tan(tilt.lean);
      y += (tilt.y + nose * (dx * cc + dy * cs) + side * (-dx * cs + dy * cc) - ground) * seated;
      // The same turns as the cart, seen from the golfer who may look elsewhere.
      rig.tilt.setFromEuler(rig.euler.set(Math.atan(side) * seated, cart.yaw, Math.atan(nose) * seated));
      rig.tilt.multiply(rig.still.setFromAxisAngle(UP, -cart.yaw));
    }
    rig.root.position.set(g.x, y + (g.up ?? 0), -g.y);
    rig.root.quaternion.setFromAxisAngle(UP, g.face + Math.PI / 2 + twirl(g, body)).premultiply(rig.tilt);
    pressAt(rig.shadow, g.x, g.y, floor);
    // His shadow lies on the ground on the other side of the sun, on a slope even a little further away.
    const away = (REACH.middle + REACH.far + (g.up ?? 0)) / SUN.y;
    rig.shade.center.copy(SUN).multiplyScalar(-away / 2).setY(0).applyQuaternion(rig.still.copy(rig.root.quaternion).invert());
    rig.shade.radius = away * 0.8 + REACH.far;
    if (g.hand) {
      const { position, quaternion } = rig.bones[B.handL];
      Object.assign(g.hand, rig.palm.copy(PALM).applyQuaternion(quaternion).add(position).applyQuaternion(rig.root.quaternion).add(rig.root.position));
    }
  });

  return <primitive object={rig.root} />;
}

type Under = (left: number, front: number) => number;

/** Puts a foot on the ground, as steep as it is there, and returns how much higher that is than the middle. */
function stand(f: Pose["footL"], under: Under): number {
  const h = clamp(under(f[0], f[2]), -0.25, 0.25);
  const slope = clamp((under(f[0] + Math.sin(f[3]) * 0.12, f[2] + Math.cos(f[3]) * 0.12) - h) / 0.12, -0.6, 0.6);
  f[1] += h;
  f[4] -= Math.atan(slope) * (1 - smoothstep((f[1] - h - A) / 0.08));
  return h;
}

/** The head of the club never dips into the ground, a club used as a cane stands right on it. */
function settle(p: Pose, under: Under): void {
  const len = p.len[0];
  const { dir, grip } = p;
  const size = long(long(dir[0], dir[1]), dir[2]);
  for (let i = 0; i < 2; i++) {
    const base = clamp(under(grip[0] + (dir[0] / size) * len, grip[2] + (dir[2] / size) * len), -0.4, 0.4);
    if (p.rest[0] > 0.9) {
      const h = clamp(p.grip[1] - base - 0.004, 0, len * 0.999);
      const flat = long(dir[0], dir[2]) || 1;
      const out = (Math.sqrt(len * len - h * h) / len) * size;
      dir[0] = (dir[0] / flat) * out;
      dir[1] = (-h / len) * size;
      dir[2] = (dir[2] / flat) * out;
      continue;
    }
    const deep = base + 0.012 - (grip[1] + (dir[1] / size) * len);
    if (deep <= 0) return;
    grip[1] += deep;
    p.handL[1] += deep;
    p.handR[1] += deep;
  }
}

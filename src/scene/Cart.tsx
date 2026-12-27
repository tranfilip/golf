"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { clamp, long } from "@/game/geom";
import { live } from "@/game/live";
import type { Outfit } from "@/game/outfit";
import type { CartState } from "@/game/trip";
import { STOWED } from "./bag";
import { cartModels, HELM, WHEEL, WHEELS } from "./cartmodel";
import { C } from "@/game/palette";
import { RIDE } from "./finish";
import type { Hold } from "./Headcovers";
import { brightMaterial, drawWithin } from "./shapes";
import { pressAt, pressedShadow } from "./shadow";
import { shared, sky } from "./skylight";

const GLASS = new THREE.Color(C.glass);
const PANE = 0.26;
/** A ball around all four wheels, wherever the ground under them pushes them. */
const ROLLING = [[0, WHEEL, 0], 1.7] as const;
/** What is left of a cart that stands in the way. */
const GHOST = 0.2;
const BASE = WHEELS[0][0] - WHEELS[2][0];
const TRACK = WHEELS[0][1] - WHEELS[1][1];

/**
 * Golf cart. Every wheel stands on its own piece of ground, the body rests on all four of them, leans in bends
 * and dips a little when it starts and stops.
 * @param floor   height of whatever the wheels stand on
 * @param watched what the player has to see right now. A cart parked in front of it turns to glass.
 * @param hold    tells the headcovers where the bag is
 */
export function Cart({ state, floor, watched, outfit, hold }: { state: CartState; floor(x: number, y: number): number; watched?(): { x: number; y: number } | null; outfit: Outfit; hold?: Hold }) {
  const { bag, cart: paint } = outfit;
  const kit = useMemo(() => {
    const geos = cartModels({ bag, cart: paint });
    const material = brightMaterial(0.12, false, RIDE);
    const glassMaterial = new THREE.MeshBasicMaterial({ color: C.glass, transparent: true, opacity: PANE, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
    gleaming(glassMaterial);
    const shadow = pressedShadow();
    const root = new THREE.Group();
    const body = new THREE.Group();
    const shell = new THREE.Mesh(geos.body, material);
    const helm = new THREE.Mesh(geos.helm, material);
    helm.position.set(...HELM.at);
    helm.rotation.order = "YXZ";
    // The wheel faces the driver and leans towards him.
    helm.rotation.set(-HELM.lean, -Math.PI / 2, 0);
    const glass = new THREE.Mesh(geos.glass, glassMaterial);
    glass.renderOrder = 4;
    const lightMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
    const lights = new THREE.Mesh(geos.lights, lightMaterial);
    body.add(shell, helm, glass, lights);
    shell.name = helm.name = "cart";
    glass.name = "cart-glass";
    lights.name = "cart-lights";
    // With a material of its own: one that is used for single and for repeated meshes changes its shader all the time.
    const wheelMaterial = brightMaterial(0.12, false, RIDE);
    const wheels = new THREE.InstancedMesh(geos.wheel, wheelMaterial, WHEELS.length);
    drawWithin(wheels, ...ROLLING);
    const wheel = new THREE.Object3D();
    wheel.rotation.order = "YXZ";
    // One flat shadow for all of it, the wheels are plain discs there.
    const flat = new THREE.Mesh(geos.shade, shadow.material);
    wheels.name = "cart-wheels";
    flat.name = "cart-shadow";
    flat.renderOrder = 2;
    root.add(body, wheels, flat);
    // The same once more for a cart that is in the way: first only its depth, then its colour, so that one sees through all of it at once.
    const deep = Object.assign(brightMaterial(0.12, false, RIDE), { transparent: true, colorWrite: false });
    const clear = Object.assign(brightMaterial(0.12, false, RIDE), { transparent: true });
    const [deepWheels, clearWheels] = [Object.assign(brightMaterial(0.12, false, RIDE), { transparent: true, colorWrite: false }), Object.assign(brightMaterial(0.12, false, RIDE), { transparent: true })];
    const ghosts = [shell, helm, wheels].flatMap((part) =>
      [part === wheels ? deepWheels : deep, part === wheels ? clearWheels : clear].map((mat, i) => {
        let ghost: THREE.Mesh = new THREE.Mesh(part.geometry, mat);
        if (part === wheels) {
          ghost = new THREE.InstancedMesh(part.geometry, mat, WHEELS.length);
          (ghost as THREE.InstancedMesh).instanceMatrix = wheels.instanceMatrix;
          drawWithin(ghost as THREE.InstancedMesh, ...ROLLING);
        }
        ghost.name = "cart-ghost";
        ghost.renderOrder = 7 + i * 0.5;
        ghost.visible = false;
        if (part === helm) helm.add(ghost);
        else (part === wheels ? root : body).add(ghost);
        return ghost;
      }),
    );
    return { geos, material, wheelMaterial, glassMaterial, lights, lightMaterial, shadow, root, body, helm, wheels, wheel, solid: [shell, helm, wheels], ghosts, faint: [clear, clearWheels], under: [0, 0, 0, 0], drawn: false, last: 0, seen: 1, spin: 0, roll: 0, x: NaN, y: NaN };
  }, [bag, paint]);
  useEffect(
    () => () => {
      Object.values(kit.geos).forEach((g) => g.dispose());
      kit.wheels.dispose();
      kit.material.dispose();
      kit.wheelMaterial.dispose();
      kit.glassMaterial.dispose();
      kit.lightMaterial.dispose();
      for (const g of kit.ghosts) (g.material as THREE.Material).dispose();
      kit.shadow.material.dispose();
    },
    [kit],
  );

  useFrame(({ clock }, rawDt) => {
    const dt = Math.max(0.001, Math.min(rawDt, 0.05));
    const c = state;
    const cos = Math.cos(c.yaw);
    const sin = Math.sin(c.yaw);
    const { under } = kit;
    for (let i = 0; i < WHEELS.length; i++) {
      const f = WHEELS[i][0];
      const right = WHEELS[i][1];
      under[i] = floor(c.x + cos * f + sin * right, c.y + sin * f - cos * right);
    }
    const fr = under[0];
    const fl = under[1];
    const br = under[2];
    const bl = under[3];
    const nose = (fr + fl - br - bl) / 2 / BASE;
    const side = (fl + bl - fr - br) / 2 / TRACK;
    const middle = (WHEELS[0][0] + WHEELS[2][0]) / 2;
    const level = (fr + fl + br + bl) / 4 - nose * middle;

    // Springs: kerbs and planks are felt by the wheels at once, by the body a little later.
    const jump = !c.tilt || !(long(c.x - kit.x, c.y - kit.y) < 3);
    const tilt = (c.tilt ??= { y: level, nose, side, steer: c.steer, dip: 0, lean: 0 });
    const soft = jump ? 1 : 1 - Math.exp(-16 * dt);
    tilt.y += (level - tilt.y) * soft;
    tilt.nose += (nose - tilt.nose) * soft;
    tilt.side += (side - tilt.side) * soft;
    tilt.steer += (clamp(c.steer, -0.6, 0.6) - tilt.steer) * (jump ? 1 : 1 - Math.exp(-8 * dt));
    kit.x = c.x;
    kit.y = c.y;

    const push = jump ? 0 : (c.speed - kit.last) / dt;
    kit.last = c.speed;
    tilt.dip += (clamp(push / 14, -1, 1) * 0.05 - tilt.dip) * (1 - Math.exp(-7 * dt));
    kit.root.position.set(c.x, tilt.y, -c.y);
    kit.root.rotation.set(Math.atan(tilt.side), c.yaw, Math.atan(tilt.nose), "YXZ");

    kit.seen += ((hides(c, tilt.y, watched?.()) ? GHOST : 1) - kit.seen) * (1 - Math.exp(-11 * dt));
    if (kit.seen > 0.99) kit.seen = 1;
    const ghost = kit.seen < 1;
    if (ghost !== kit.drawn) {
      kit.drawn = ghost;
      // The helm carries its own ghost, so only its material may disappear.
      for (const g of kit.ghosts) g.visible = ghost;
      for (const m of kit.solid) m.layers.set(ghost ? NOWHERE : 0);
    }
    if (ghost) for (const m of kit.faint) m.opacity = kit.seen;
    kit.glassMaterial.opacity = PANE * kit.seen;

    // Its lamps go on as soon as it gets dark, see `lamplight` in skylight.ts.
    kit.lights.visible = sky.lamps > 0.15 && !ghost;
    kit.glassMaterial.color.copy(GLASS).multiply(sky.flat);
    shared.uBeam.value.set(c.x, c.y, c.yaw, 1);

    const shake = Math.min(1, c.speed / 7);
    kit.body.position.y = Math.sin(clock.elapsedTime * 23) * 0.006 * shake;
    tilt.lean = -tilt.steer * 0.14 * shake;
    kit.body.rotation.set(tilt.lean, 0, tilt.dip);
    kit.helm.rotation.z = tilt.steer * 2.4;
    // Metres on the clock start again with every ride, the wheels must not notice.
    const way = c.roll - kit.roll;
    if (Math.abs(way) < 1.5) kit.spin = (kit.spin + way / WHEEL) % (Math.PI * 2);
    kit.roll = c.roll;
    for (let i = 0; i < WHEELS.length; i++) {
      const x = WHEELS[i][0];
      const right = WHEELS[i][1];
      kit.wheel.position.set(x, WHEEL + clamp(under[i] - tilt.y - tilt.nose * x + tilt.side * right, -0.14, 0.14), right);
      kit.wheel.rotation.set(0, i < 2 ? tilt.steer * 1.1 : 0, -kit.spin);
      kit.wheel.updateMatrix();
      kit.wheels.setMatrixAt(i, kit.wheel.matrix);
    }
    kit.wheels.instanceMatrix.needsUpdate = true;
    pressAt(kit.shadow, c.x, c.y, floor);
    if (hold) {
      const bagged = (hold.bag ??= { body: kit.body, on: STOWED, seen: 1 });
      bagged.body = kit.body;
      bagged.seen = kit.seen;
    }
  });

  return <primitive object={kit.root} />;
}

/** Two slanting gleams on the windscreen and a darker rim where it sits in its frame. */
function gleaming(mat: THREE.MeshBasicMaterial): void {
  mat.defines = { USE_UV: "" };
  mat.customProgramCacheKey = () => "windscreen";
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float t = vUv.x * 0.7 - vUv.y;
      float px = fwidth(t);
      float gleam = smoothstep(-px, px, t + 0.2) * (1.0 - smoothstep(-px, px, t + 0.02)) + 0.6 * smoothstep(-px, px, t - 0.05) * (1.0 - smoothstep(-px, px, t - 0.1));
      vec2 e = min(vUv, 1.0 - vUv);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0) * max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), gleam * 0.8);
      diffuseColor.a *= 1.0 + gleam * 0.7 + 0.8 * (1.0 - smoothstep(0.0, 0.035, min(e.x, e.y)));`,
    );
  };
}

/** A layer that no camera looks at. */
const NOWHERE = 31;

/** Whether the cart stands between the camera and the place the player has to see. */
function hides(c: CartState, ground: number, w: { x: number; y: number } | null | undefined): boolean {
  if (!w) return false;
  const eye = live.camera;
  const dx = w.x - eye.x;
  const dy = w.y - eye.y;
  const t = clamp(((c.x - eye.x) * dx + (c.y - eye.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  if (long(c.x - eye.x - dx * t, c.y - eye.y - dy * t) > 1.9) return false;
  return eye.z + (live.focus.z - eye.z) * t - ground < 2.9;
}

"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { clamp, long } from "@/game/geom";
import { live } from "@/game/live";
import type { CartState } from "@/game/trip";
import { cartBody, cartGlass, cartLights, cartWheel, HELM, steeringWheel, WHEEL, WHEELS } from "./cartmodel";
import { C } from "@/game/palette";
import { brightMaterial, outlineOf } from "./shapes";
import { pressAt, pressedShadow } from "./shadow";
import { shared, sky } from "./skylight";

const GLASS = new THREE.Color(C.glass);
const BASE = WHEELS[0][0] - WHEELS[2][0];
const TRACK = WHEELS[0][1] - WHEELS[1][1];

/**
 * Golf cart. Every wheel stands on its own piece of ground, the body rests on all four of them, leans in bends
 * and dips a little when it starts and stops.
 * @param floor   height of whatever the wheels stand on
 * @param watched what the player has to see right now. A cart parked in front of it steps aside.
 */
export function Cart({ state, floor, watched }: { state: CartState; floor(x: number, y: number): number; watched?(): { x: number; y: number } | null }) {
  const kit = useMemo(() => {
    const geos = { body: cartBody(), wheel: cartWheel(), helm: steeringWheel(), glass: cartGlass(), lights: cartLights() };
    const material = brightMaterial(0.12);
    const glassMaterial = new THREE.MeshBasicMaterial({ color: C.glass, transparent: true, opacity: 0.26, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
    const shadow = pressedShadow();
    const root = new THREE.Group();
    const body = new THREE.Mesh(geos.body, material);
    const helm = new THREE.Mesh(geos.helm, material);
    helm.position.set(...HELM.at);
    helm.rotation.order = "YXZ";
    // The wheel faces the driver and leans towards him.
    helm.rotation.set(-HELM.lean, -Math.PI / 2, 0);
    const glass = new THREE.Mesh(geos.glass, glassMaterial);
    glass.renderOrder = 4;
    const lightMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
    const lights = new THREE.Mesh(geos.lights, lightMaterial);
    body.add(helm, glass, lights);
    // With a material of its own: one that is used for single and for repeated meshes changes its shader all the time.
    const wheelMaterial = brightMaterial(0.12);
    const wheels = new THREE.InstancedMesh(geos.wheel, wheelMaterial, WHEELS.length);
    wheels.frustumCulled = false;
    const wheel = new THREE.Object3D();
    wheel.rotation.order = "YXZ";
    // One flat shadow for all of it, the wheels are plain discs there.
    const outline = shadowOutline(geos.body);
    const flat = new THREE.Mesh(outline, shadow.material);
    flat.renderOrder = 2;
    root.add(body, wheels, flat);
    return { geos, outline, material, wheelMaterial, glassMaterial, lights, lightMaterial, shadow, root, body, helm, wheels, wheel, last: 0, size: 1, spin: 0, roll: 0, x: NaN, y: NaN };
  }, []);
  useEffect(
    () => () => {
      [...Object.values(kit.geos), kit.outline].forEach((g) => g.dispose());
      kit.wheels.dispose();
      kit.material.dispose();
      kit.wheelMaterial.dispose();
      kit.glassMaterial.dispose();
      kit.lightMaterial.dispose();
      kit.shadow.material.dispose();
    },
    [kit],
  );

  useFrame(({ clock }, rawDt) => {
    const dt = Math.max(0.001, Math.min(rawDt, 0.05));
    const c = state;
    const [cos, sin] = [Math.cos(c.yaw), Math.sin(c.yaw)];
    const under = WHEELS.map(([f, right]) => floor(c.x + cos * f + sin * right, c.y + sin * f - cos * right));
    const [fr, fl, br, bl] = under;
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
    [kit.x, kit.y] = [c.x, c.y];

    const push = jump ? 0 : (c.speed - kit.last) / dt;
    kit.last = c.speed;
    tilt.dip += (clamp(push / 14, -1, 1) * 0.05 - tilt.dip) * (1 - Math.exp(-7 * dt));
    kit.root.position.set(c.x, tilt.y, -c.y);
    kit.root.rotation.set(Math.atan(tilt.side), c.yaw, Math.atan(tilt.nose), "YXZ");

    kit.size += ((hides(c, tilt.y, watched?.()) ? 0 : 1) - kit.size) * (1 - Math.exp(-13 * dt));
    kit.root.scale.setScalar(Math.max(0.001, kit.size));
    kit.root.visible = kit.size > 0.03;

    // Its lamps go on as soon as it gets dark, see `lamplight` in skylight.ts.
    kit.lights.visible = sky.lamps > 0.15;
    kit.glassMaterial.color.copy(GLASS).multiply(sky.flat);
    shared.uBeam.value.set(c.x, c.y, c.yaw, kit.size);

    const shake = Math.min(1, c.speed / 7);
    kit.body.position.y = Math.sin(clock.elapsedTime * 23) * 0.006 * shake;
    tilt.lean = -tilt.steer * 0.14 * shake;
    kit.body.rotation.set(tilt.lean, 0, tilt.dip);
    kit.helm.rotation.z = tilt.steer * 2.4;
    // Metres on the clock start again with every ride, the wheels must not notice.
    const way = c.roll - kit.roll;
    if (Math.abs(way) < 1.5) kit.spin = (kit.spin + way / WHEEL) % (Math.PI * 2);
    kit.roll = c.roll;
    WHEELS.forEach(([x, right], i) => {
      kit.wheel.position.set(x, WHEEL + clamp(under[i] - tilt.y - tilt.nose * x + tilt.side * right, -0.14, 0.14), right);
      kit.wheel.rotation.set(0, i < 2 ? tilt.steer * 1.1 : 0, -kit.spin);
      kit.wheel.updateMatrix();
      kit.wheels.setMatrixAt(i, kit.wheel.matrix);
    });
    kit.wheels.instanceMatrix.needsUpdate = true;
    pressAt(kit.shadow, c.x, c.y, floor);
  });

  return <primitive object={kit.root} />;
}

/** Places of all corners of the large parts of the body and of four discs. */
function shadowOutline(body: THREE.BufferGeometry): THREE.BufferGeometry {
  const large = outlineOf(body);
  const count = Math.min(large.drawRange.count, large.index?.count ?? large.getAttribute("position").count);
  const from = large.getAttribute("position");
  const places: number[] = [];
  for (let i = 0; i < count; i++) {
    const k = large.index ? large.index.getX(i) : i;
    places.push(from.getX(k), from.getY(k), from.getZ(k));
  }
  for (const [x, z] of WHEELS) places.push(...new THREE.CylinderGeometry(WHEEL, WHEEL, 0.18, 28).rotateX(Math.PI / 2).translate(x, WHEEL, z).toNonIndexed().getAttribute("position").array);
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(places, 3));
  return out;
}

/** Whether the cart stands between the camera and the place the player has to see. */
function hides(c: CartState, ground: number, w: { x: number; y: number } | null | undefined): boolean {
  if (!w) return false;
  const eye = live.camera;
  const [dx, dy] = [w.x - eye.x, w.y - eye.y];
  const t = clamp(((c.x - eye.x) * dx + (c.y - eye.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  if (long(c.x - eye.x - dx * t, c.y - eye.y - dy * t) > 1.9) return false;
  return eye.z + (live.focus.z - eye.z) * t - ground < 2.9;
}

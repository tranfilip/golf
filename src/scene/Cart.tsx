"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { distToSegment } from "@/game/geom";
import { live } from "@/game/live";
import type { CartState } from "@/game/trip";
import { cartBody, cartWheel, steeringWheel } from "./models";
import { brightMaterial } from "./shapes";
import { pressAt, pressedShadow } from "./shadow";

const WHEELS = [[0.78, 0.52], [0.78, -0.52], [-0.72, 0.52], [-0.72, -0.52]] as const;
const RADIUS = 0.27;

/**
 * Golf cart: leans with the ground, turns its wheels and dips a little when it starts and stops.
 * @param watched what the player has to see right now. A cart parked in front of it steps aside.
 */
export function Cart({ state, height, watched }: { state: CartState; height(x: number, y: number): number; watched?(): { x: number; y: number } | null }) {
  const kit = useMemo(() => {
    const geos = { body: cartBody(), wheel: cartWheel(), helm: steeringWheel() };
    const material = brightMaterial(0.12);
    const shadow = pressedShadow(2);
    const root = new THREE.Group();
    const body = new THREE.Mesh(geos.body, material);
    const helm = new THREE.Mesh(geos.helm, material);
    helm.position.set(0.09, 1.2, -0.27);
    helm.rotation.set(0, Math.PI / 2, 0);
    body.add(helm);
    const wheels = WHEELS.map(([x, z]) => {
      const w = new THREE.Mesh(geos.wheel, material);
      w.position.set(x, RADIUS, z);
      w.rotation.order = "YXZ";
      return w;
    });
    const flat = new THREE.Mesh(geos.body, shadow.material);
    const flatWheels = WHEELS.map(([x, z]) => {
      const w = new THREE.Mesh(geos.wheel, shadow.material);
      w.position.set(x, RADIUS, z);
      return w;
    });
    for (const m of [flat, ...flatWheels]) m.renderOrder = 2;
    root.add(body, ...wheels, flat, ...flatWheels);
    return { geos, material, shadow, root, body, helm, wheels, last: 0, dip: 0, size: 1 };
  }, []);
  useEffect(
    () => () => {
      Object.values(kit.geos).forEach((g) => g.dispose());
      kit.material.dispose();
      kit.shadow.material.dispose();
    },
    [kit],
  );

  useFrame(({ clock }, rawDt) => {
    const dt = Math.max(0.001, Math.min(rawDt, 0.05));
    const c = state;
    const [cos, sin] = [Math.cos(c.yaw), Math.sin(c.yaw)];
    const at = (f: number, s: number) => height(c.x + cos * f - sin * s, c.y + sin * f + cos * s);
    const [front, back, left, right] = [at(0.8, 0), at(-0.8, 0), at(0, 0.55), at(0, -0.55)];
    const push = (c.speed - kit.last) / dt;
    kit.last = c.speed;
    kit.dip += (Math.max(-1, Math.min(1, push / 14)) * 0.05 - kit.dip) * (1 - Math.exp(-7 * dt));
    kit.root.position.set(c.x, (front + back + left + right) / 4, -c.y);
    kit.root.rotation.set(Math.atan2(left - right, 1.1), c.yaw, Math.atan2(front - back, 1.6), "YXZ");
    const w = watched?.();
    const eye = live.camera;
    const hides = !!w && eye.z - kit.root.position.y < 4.5 && distToSegment(c.x, c.y, eye.x, eye.y, w.x, w.y) < 1.9;
    kit.size += ((hides ? 0 : 1) - kit.size) * (1 - Math.exp(-13 * dt));
    kit.root.scale.setScalar(Math.max(0.001, kit.size));
    kit.root.visible = kit.size > 0.03;
    const shake = Math.min(1, c.speed / 7);
    kit.body.position.y = Math.sin(clock.elapsedTime * 23) * 0.008 * shake;
    kit.body.rotation.set(-c.steer * 0.05 * shake, 0, kit.dip);
    kit.helm.rotation.z = c.steer * 2.4;
    kit.wheels.forEach((w, i) => {
      w.rotation.y = i < 2 ? c.steer * 0.9 : 0;
      w.rotation.z = -c.roll / RADIUS;
    });
    pressAt(kit.shadow, c.x, c.y, height);
  });

  return <primitive object={kit.root} />;
}

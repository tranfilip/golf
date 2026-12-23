"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { live } from "@/game/live";
import { C } from "@/game/palette";
import { BALL_RADIUS } from "@/game/physics";
import { useGame } from "@/game/store";
import { golfBall } from "./golfball";

const TRAIL = 46;
/** Backspin in the air, in radians a second. Slower than a real one, that would only flicker. */
const BACKSPIN = 15;

/** Ball, its shadow on the ground and the white streak behind it. */
export function Ball() {
  const ball = useRef<THREE.Mesh>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const kit = useMemo(() => {
    const trail = new THREE.BufferGeometry();
    trail.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < TRAIL - 1; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    trail.setIndex(index);
    const { geometry, material } = golfBall();
    return {
      ball: geometry,
      ballMat: material,
      disc: new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2),
      discMat: new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0.36, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }),
      trail,
      trailMat: new THREE.MeshBasicMaterial({ color: C.white, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
    };
  }, []);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);
  const trailMesh = useRef<THREE.Mesh>(null);
  const points = useRef<THREE.Vector3[]>([]);
  const last = useRef<[number, number]>([0, 0]);
  const tmp = useMemo(() => ({ dir: new THREE.Vector3(), eye: new THREE.Vector3(), side: new THREE.Vector3() }), []);

  useFrame(({ camera }, dt) => {
    const { x, y, z, ground } = live.ball;
    const { phase, outcome } = useGame.getState();
    const d = Math.hypot(live.camera.x - x, live.camera.y - y, live.camera.z - z);
    // Never smaller than a few pixels, whatever the distance.
    const r = Math.max(BALL_RADIUS, d * 0.0062);
    const wet = phase === "pause" && outcome === "water";
    const above = z - ground;
    if (ball.current) {
      ball.current.visible = !wet;
      ball.current.position.set(x, z + r, -y);
      ball.current.scale.setScalar(r);
      const [dx, dy] = [x - last.current[0], y - last.current[1]];
      const way = Math.hypot(dx, dy);
      const sim = phase === "flight" ? live.sim : null;
      if (way > 1e-4 && way < 3) {
        // Rolls the way it moves. Until it first touches the ground it spins backwards, a slice or a hook also sideways.
        const air = !!sim && !sim.rolling && !sim.landed;
        const by = air ? -BACKSPIN * Math.min(dt, 0.05) : Math.min(0.9, way / r);
        ball.current.rotateOnWorldAxis(tmp.dir.set(-dy, 0, -dx).normalize(), by);
        if (air) ball.current.rotateOnWorldAxis(tmp.dir.set(0, 1, 0), sim.curve * 160 * Math.min(dt, 0.05));
      }
      last.current = [x, y];
    }
    if (shadow.current) {
      shadow.current.visible = !wet && above > -0.004;
      shadow.current.position.set(x + above * 0.02, ground + 0.02, -y);
      shadow.current.scale.setScalar(r * (1.1 + Math.min(1.2, above * 0.03)));
    }

    // Trail: a flat ribbon that always faces the camera.
    const list = points.current;
    const flying = phase === "flight" && !!live.sim && !live.sim.rolling && !live.sim.captured;
    if (flying) list.unshift(new THREE.Vector3(x, z + r, -y));
    if (!flying || list.length > TRAIL) list.splice(Math.max(0, list.length - (flying ? list.length - TRAIL : 2)));
    const mesh = trailMesh.current;
    if (!mesh) return;
    mesh.visible = list.length > 2;
    if (!mesh.visible) return;
    const pos = kit.trail.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < TRAIL; i++) {
      const p = list[Math.min(i, list.length - 1)];
      const q = list[Math.min(i + 1, list.length - 1)];
      const o = list[Math.max(0, Math.min(i, list.length - 1) - 1)];
      tmp.dir.subVectors(o, q);
      tmp.eye.subVectors(camera.position, p);
      tmp.side.crossVectors(tmp.dir, tmp.eye).normalize().multiplyScalar(r * 0.72 * Math.max(0, 1 - i / Math.min(TRAIL, list.length)));
      pos.setXYZ(2 * i, p.x + tmp.side.x, p.y + tmp.side.y, p.z + tmp.side.z);
      pos.setXYZ(2 * i + 1, p.x - tmp.side.x, p.y - tmp.side.y, p.z - tmp.side.z);
    }
    pos.needsUpdate = true;
  });

  return (
    <group>
      <mesh ref={ball} geometry={kit.ball} material={kit.ballMat} />
      <mesh ref={shadow} geometry={kit.disc} material={kit.discMat} renderOrder={2} />
      <mesh ref={trailMesh} geometry={kit.trail} material={kit.trailMat} frustumCulled={false} renderOrder={3} />
    </group>
  );
}

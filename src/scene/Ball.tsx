"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { long, smoothstep } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { C } from "@/game/palette";
import { useGame } from "@/game/store";
import { Surf } from "@/game/surface";
import type { HoleWorld } from "@/game/world";
import { golfBall } from "./golfball";
import { ballSize, blades, bladesOf, crater, flyTee, onTee, sinkOf, teeHeight, teePeg } from "./lie";
import { brightMaterial } from "./shapes";
import { sky } from "./skylight";

const TRAIL = 46;
/** Backspin in the air, in radians a second. Slower than a real one, that would only flicker. */
const BACKSPIN = 15;

/** Ball, what it lies on or in, its shadow on the ground and the white streak behind it. */
export function Ball({ world }: { world: HoleWorld }) {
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
      peg: teePeg(), blades: blades("#7fd05a", "#4fa446"), crater: crater(),
      props: brightMaterial(0.1),
      ball: geometry,
      ballMat: material,
      disc: new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
      discMat: new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0.36, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }),
      trail,
      trailMat: new THREE.MeshBasicMaterial({ color: C.white, transparent: true, opacity: 0.8, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, fog: false }),
    };
  }, []);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);
  const trailMesh = useRef<THREE.Mesh>(null);
  const points = useRef<THREE.Vector3[]>([]);
  /** Points that are not in use, so that a shot does not have to make new ones. */
  const spare = useRef<THREE.Vector3[]>(Array.from({ length: TRAIL + 1 }, () => new THREE.Vector3()));
  const last = useRef<[number, number]>([0, 0]);
  const props = { peg: useRef<THREE.Mesh>(null), blades: useRef<THREE.Mesh>(null), crater: useRef<THREE.Mesh>(null) };
  /** How far the ball has settled: height of the tee, depth in the ground, height of the blades, size of the crater. */
  const bed = useRef({ world: null as HoleWorld | null, up: 0, sink: 0, grass: 0, sand: 0, hit: 0, peg: null as null | { x: number; y: number; ground: number; z: number; r: number; yaw: number; thrown: boolean } });
  const tmp = useMemo(() => ({ dir: new THREE.Vector3(), eye: new THREE.Vector3(), side: new THREE.Vector3() }), []);

  useFrame(({ camera }, dt) => {
    const { x, y, ground } = live.ball;
    const { phase, outcome, club } = useGame.getState();
    const r = ballSize(x, y, live.ball.z);
    const wet = phase === "pause" && outcome === "water";
    // At night the ball glows a little, nobody would find it otherwise.
    kit.ballMat.emissiveIntensity = 0.26 + 0.42 * sky.lamps;

    // Settles as it comes to rest and is out of its bed at once when it gets hit.
    const b = bed.current;
    const sim = phase === "flight" ? live.sim : null;
    const lie = world.surfaceAt(x, y);
    const teed = !sim && phase !== "pause" && onTee(world, x, y);
    const calm = sim ? (sim.rolling && !sim.captured ? 1 - smoothstep((long(sim.vx, sim.vy) - 0.15) / 0.9) : 0) : 1;
    const same = b.world === world;
    const soft = (rate: number) => (same ? 1 - Math.exp(-rate * Math.min(dt, 0.05)) : 1);
    if (!same) b.peg = null;
    const inside = long(x - world.hole.pin[0], y - world.hole.pin[1]) < 0.2;
    const goal = (v: number) => (teed || inside ? 0 : v * calm);
    b.up += ((teed ? teeHeight(club) : 0) - b.up) * soft(sim ? 5 : 12);
    b.sink += (goal(sinkOf(lie)) - b.sink) * soft(sim && !sim.rolling ? 40 : 7);
    b.grass += (goal(bladesOf(lie)) - b.grass) * soft(sim && !sim.rolling ? 30 : 7);
    b.sand += (goal(lie === Surf.Bunker ? 1 : 0) - b.sand) * soft(sim && !sim.rolling ? 30 : 9);
    b.world = world;
    // Over the hole it rests on the grass in full size, inside of it the drawn size counts.
    const z = live.ball.z + (b.up - b.sink) * r;
    const above = z - ground;

    if (teed) {
      const peg = (b.peg ??= { x, y, ground, z: 0, r, yaw: 0, thrown: false });
      peg.x = x;
      peg.y = y;
      peg.ground = ground;
      peg.z = ground + b.up * r;
      peg.r = r;
      peg.yaw = live.heading;
      peg.thrown = club === "driver";
    }
    if (sim && !b.hit) b.hit = nowSeconds();
    if (!sim && phase !== "pause") b.hit = 0;
    const peg = props.peg.current;
    if (peg) {
      peg.visible = !!b.peg && !live.still;
      if (b.peg) {
        peg.scale.setScalar(b.peg.r);
        if (teed || !b.hit) {
          if (teed) peg.position.set(x, b.peg.z, -y);
          if (teed) peg.quaternion.identity();
        } else flyTee(peg, b.peg, b.peg.yaw, b.peg.r, nowSeconds() - b.hit, b.peg.thrown);
      }
    }
    const lay = (m: THREE.Mesh | null, size: number) => {
      if (!m) return;
      m.visible = size > 0.04 && !wet;
      m.position.set(x, ground, -y);
      m.scale.set(r, r * size, r);
    };
    lay(props.blades.current, b.grass);
    lay(props.crater.current, b.sand);

    if (ball.current) {
      ball.current.visible = !wet;
      ball.current.position.set(x, z + r, -y);
      ball.current.scale.setScalar(r);
      const dx = x - last.current[0];
      const dy = y - last.current[1];
      const way = long(dx, dy);
      if (way > 1e-4 && way < 3) {
        // Rolls the way it moves. Until it first touches the ground it spins backwards, a slice or a hook also sideways.
        const air = !!sim && !sim.rolling && !sim.landed;
        const by = air ? -BACKSPIN * Math.min(dt, 0.05) : Math.min(0.9, way / r);
        ball.current.rotateOnWorldAxis(tmp.dir.set(-dy, 0, -dx).normalize(), by);
        if (air) ball.current.rotateOnWorldAxis(tmp.dir.set(0, 1, 0), sim.curve * 160 * Math.min(dt, 0.05));
      }
      last.current[0] = x;
      last.current[1] = y;
    }
    if (shadow.current) {
      shadow.current.visible = !wet && live.ball.z - ground > -0.004 && b.sand < 0.3;
      shadow.current.position.set(x + Math.max(0, above) * 0.02, ground + 0.02, -y);
      shadow.current.scale.setScalar(r * (1.1 + Math.min(1.2, above * 0.03)));
    }

    // Trail: a flat ribbon that always faces the camera.
    const list = points.current;
    const flying = phase === "flight" && !!live.sim && !live.sim.rolling && !live.sim.captured;
    // The oldest point becomes the newest one.
    if (flying) list.unshift((list.length > TRAIL ? list.pop()! : spare.current.pop() ?? new THREE.Vector3()).set(x, z + r, -y));
    else for (let i = 0; i < 2 && list.length; i++) spare.current.push(list.pop()!);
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
      <mesh ref={props.peg} geometry={kit.peg} material={kit.props} visible={false} />
      <mesh ref={props.blades} geometry={kit.blades} material={kit.props} visible={false} />
      <mesh ref={props.crater} geometry={kit.crater} material={kit.props} visible={false} />
      <mesh ref={shadow} geometry={kit.disc} material={kit.discMat} renderOrder={2} />
      <mesh ref={trailMesh} geometry={kit.trail} material={kit.trailMat} frustumCulled={false} renderOrder={3} />
    </group>
  );
}

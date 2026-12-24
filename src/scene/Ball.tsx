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
import { BALL, blades, bladesOf, crater, flyTee, onTee, sinkOf, teeHeight, teePeg } from "./lie";
import { brightMaterial } from "./shapes";
import { sky } from "./skylight";
import { perPixel } from "./trace";

/** Backspin in the air, in radians a second. Slower than a real one, that would only flicker. */
const BACKSPIN = 15;
/** Inner and outer radius of the ring around a ball that is too far away to be seen, in pixels of the page, and its dark edge. */
const RING = [5.5, 7.3] as const;
const EDGE = 0.8;
/** The ring is all there while the ball is smaller than this many pixels, and gone where it is as large as the second number. */
const SMALL = [3, 6] as const;

/** Ball in its real size, what it lies on or in and its shadow on the ground. From far away a ring shows where it is. The ribbon behind it is in Tracer.tsx. */
export function Ball({ world }: { world: HoleWorld }) {
  const ball = useRef<THREE.Mesh>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const kit = useMemo(() => {
    const { geometry, material } = golfBall();
    return {
      peg: teePeg(), blades: blades("#7fd05a", "#4fa446"), crater: crater(),
      props: brightMaterial(0.1),
      ball: geometry,
      ballMat: material,
      disc: new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
      edge: new THREE.RingGeometry(RING[0] - EDGE, RING[1] + EDGE, 40),
      edgeMat: new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, depthTest: false, depthWrite: false, fog: false }),
      ring: new THREE.RingGeometry(RING[0], RING[1], 40),
      ringMat: new THREE.MeshBasicMaterial({ color: C.white, transparent: true, depthTest: false, depthWrite: false, fog: false }),
      discMat: new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0.36, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }),
    };
  }, []);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);
  const mark = useRef<THREE.Group>(null);
  const last = useRef<[number, number]>([0, 0]);
  const props = { peg: useRef<THREE.Mesh>(null), blades: useRef<THREE.Mesh>(null), crater: useRef<THREE.Mesh>(null) };
  /** How far the ball has settled: height of the tee, depth in the ground, height of the blades, size of the crater. */
  const bed = useRef({ world: null as HoleWorld | null, up: 0, sink: 0, grass: 0, sand: 0, hit: 0, peg: null as null | { x: number; y: number; ground: number; z: number; r: number; yaw: number; thrown: boolean } });
  const axis = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, size }, dt) => {
    const { x, y, ground } = live.ball;
    const { phase, outcome, club } = useGame.getState();
    const r = BALL;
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
        ball.current.rotateOnWorldAxis(axis.set(-dy, 0, -dx).normalize(), by);
        if (air) ball.current.rotateOnWorldAxis(axis.set(0, 1, 0), sim.curve * 160 * Math.min(dt, 0.05));
      }
      last.current[0] = x;
      last.current[1] = y;
    }
    if (shadow.current) {
      shadow.current.visible = !wet && live.ball.z - ground > -0.004 && b.sand < 0.3;
      shadow.current.position.set(x + Math.max(0, above) * 0.02, ground + r * 0.4, -y);
      shadow.current.scale.setScalar(r * (1.1 + Math.min(1.2, above * 0.03)));
    }

    // The ring always has the same size on the screen and is seen through leaves and hills. It fades as the ball gets close enough.
    if (mark.current) {
      const m = mark.current;
      m.position.set(x, z + r, -y);
      const pixel = -axis.copy(m.position).applyMatrix4(camera.matrixWorldInverse).z * perPixel(camera as THREE.PerspectiveCamera, size.height);
      const seen = 1 - smoothstep(((2 * r) / pixel - SMALL[0]) / (SMALL[1] - SMALL[0]));
      const gone = wet || !!live.still || !!live.sim?.captured || phase === "intro" || phase === "holed" || phase === "leave" || phase === "done" || (phase === "pause" && outcome === "holed");
      m.visible = pixel > 0 && seen > 0.02 && !gone;
      m.scale.setScalar(pixel);
      m.quaternion.copy(camera.quaternion);
      kit.ringMat.opacity = 0.95 * seen;
      kit.edgeMat.opacity = 0.45 * seen;
    }
  });

  return (
    <group>
      <mesh ref={ball} geometry={kit.ball} material={kit.ballMat} />
      <mesh ref={props.peg} geometry={kit.peg} material={kit.props} visible={false} />
      <mesh ref={props.blades} geometry={kit.blades} material={kit.props} visible={false} />
      <mesh ref={props.crater} geometry={kit.crater} material={kit.props} visible={false} />
      <mesh ref={shadow} geometry={kit.disc} material={kit.discMat} renderOrder={2} />
      <group ref={mark} visible={false}>
        <mesh geometry={kit.edge} material={kit.edgeMat} renderOrder={6} />
        <mesh geometry={kit.ring} material={kit.ringMat} renderOrder={7} />
      </group>
    </group>
  );
}

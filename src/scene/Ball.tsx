"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { long, smoothstep } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { C } from "@/game/palette";
import { isAiming, useGame } from "@/game/store";
import { Surf } from "@/game/surface";
import type { HoleWorld } from "@/game/world";
import { useWardrobe } from "@/lib/wardrobe";
import { throwsTee } from "./divot";
import { UNTOUCHED } from "./film";
import { facing, golfBall } from "./golfball";
import { nest } from "./blades";
import { ballSize, blades, bladesOf, closesOver, crater, flyTee, isHidden, onTee, pointer, sinkOf, teeHeight, teePeg } from "./lie";
import { brightMaterial } from "./shapes";
import { sky } from "./skylight";

/** Backspin in the air, in radians a second. Slower than a real one, that would only flicker. */
const BACKSPIN = 15;
/** Radius of the ball in the hand of the golfer at the end of a round. */
const IN_HAND = 0.06;
/** Size of the arrow over a hidden ball as a share of its distance, and how far above the ball it floats, in sizes of its own. */
const ARROW = 0.0125;
const FLOATS = 0.55;

/** Ball, what it lies on or in and its shadow on the ground. The ribbon behind it is in Tracer.tsx. */
export function Ball({ world }: { world: HoleWorld }) {
  const ball = useRef<THREE.Mesh>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const arrow = useRef<THREE.Group>(null);
  const look = useWardrobe((s) => s.outfit.ball);
  const kit = useMemo(() => {
    const own = golfBall();
    const { rim, core } = pointer();
    const over = { depthTest: false, depthWrite: false, transparent: true, fog: false, ...UNTOUCHED } as const;
    return {
      own, rim, core, rimMat: new THREE.MeshBasicMaterial({ color: C.white, ...over }), coreMat: new THREE.MeshBasicMaterial({ color: C.yellow, ...over }),
      peg: teePeg(), blades: blades("#68a746", "#3f8238"), flakes: blades("#ffffff", "#cfe0ec"), crater: crater(),
      props: brightMaterial(0.1),
      disc: new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
      discMat: new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0.36, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }),
    };
  }, []);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);
  useLayoutEffect(() => kit.own.dress(look, world.frozen), [kit, look, world]);
  const last = useRef<[number, number]>([0, 0]);
  const props = { peg: useRef<THREE.Mesh>(null), blades: useRef<THREE.Mesh>(null), crater: useRef<THREE.Mesh>(null) };
  /** How far the ball has settled: height of the tee, depth in the ground, height of the blades, size of the crater. */
  const bed = useRef({ world: null as HoleWorld | null, up: 0, sink: 0, grass: 0, closed: 0, high: 0, sand: 0, arrow: 0, hit: 0, peg: null as null | { x: number; y: number; ground: number; z: number; r: number; yaw: number; thrown: boolean } });
  const axis = useMemo(() => new THREE.Vector3(), []);
  const front = useMemo(() => new THREE.Quaternion(), []);

  useFrame(({ clock, camera }, dt) => {
    const { x, y, ground } = live.ball;
    const { phase, outcome, club } = useGame.getState();
    const r = ballSize(x, y, live.ball.z);
    const wet = phase === "pause" && outcome === "water";
    // At the end of the round he has taken it out of the hole and shows it to everybody.
    const hand = phase === "done" ? live.golfer.hand : undefined;
    // At night the ball glows a little, nobody would find it otherwise.
    kit.own.material.emissiveIntensity = 0.26 + 0.42 * sky.lamps;

    // Settles as it comes to rest and is out of its bed at once when it gets hit.
    const b = bed.current;
    const sim = phase === "flight" ? live.sim : null;
    const lie = world.surfaceAt(x, y);
    const teed = !sim && phase !== "pause" && onTee(world, x, y);
    const calm = sim ? (sim.rolling && !sim.captured ? 1 - smoothstep((long(sim.vx, sim.vy) - 0.15) / 0.9) : 0) : 1;
    const same = b.world === world;
    if (!same) b.peg = null;
    const inside = long(x - world.hole.pin[0], y - world.hole.pin[1]) < 0.2;
    /** How deep it gets into its bed, and the seconds it has to do so. A new hole has no time to lose. */
    const bedded = teed || inside ? 0 : calm;
    const time = same ? Math.min(dt, 0.05) : Infinity;
    const flies = !!sim && !sim.rolling;
    b.up += ((teed ? teeHeight(club) : 0) - b.up) * soft(sim ? 5 : 12, time);
    b.sink += (sinkOf(lie) * bedded - b.sink) * soft(flies ? 40 : 7, time);
    b.grass += (bladesOf(lie, world.frozen) * bedded - b.grass) * soft(flies ? 30 : 7, time);
    const closes = world.frozen ? 0 : closesOver(lie);
    if (closes) b.high += (closes - b.high) * (b.closed < 0.05 ? 1 : soft(7, time));
    b.closed += ((closes ? bedded : 0) - b.closed) * soft(flies ? 30 : 7, time);
    b.sand += ((lie === Surf.Bunker ? bedded : 0) - b.sand) * soft(flies ? 30 : 9, time);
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
      peg.thrown = throwsTee(club, live.golfer.back);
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
    lay(props.blades.current, x, y, ground, r, wet ? 0 : b.grass);
    lay(props.crater.current, x, y, ground, r, wet ? 0 : b.sand);
    // The grass around it is part of the lawn, see blades.ts.
    nest.uNest.value.set(x, y, ground, r);
    nest.uHeld.value.set(b.high, wet || hand ? 0 : b.closed);

    // Nobody should have to look for the ball. As soon as he begins to aim, he has found it.
    const lost = phase === "aim" && live.turnedAt === null && !live.still && !teed && isHidden(lie);
    b.arrow += ((lost ? 1 : 0) - b.arrow) * (dt ? 1 - Math.exp(-9 * Math.min(dt, 0.05)) : lost ? 1 : 0);
    if (arrow.current) {
      const m = arrow.current;
      m.visible = b.arrow > 0.02;
      const size = ARROW * camera.position.distanceTo(m.position.set(x, z + r, -y)) * (0.6 + 0.4 * b.arrow);
      m.position.y = z + 2 * r + size * (FLOATS + 0.16 * Math.sin(clock.elapsedTime * 3.2));
      m.quaternion.copy(camera.quaternion);
      m.scale.setScalar(size);
      kit.rimMat.opacity = kit.coreMat.opacity = b.arrow;
    }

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
      // Teed up with its front towards the player and its line along the shot. On the green he turns it the same way before he putts.
      if (teed || (lie === Surf.Green && isAiming(phase))) ball.current.quaternion.slerp(facing(front, live.yaw), teed && !isAiming(phase) ? 1 : soft(9, time));
      if (hand) {
        ball.current.position.set(hand.x, hand.y, hand.z);
        ball.current.scale.setScalar(IN_HAND);
        facing(ball.current.quaternion, Math.atan2(-hand.z - live.camera.y, hand.x - live.camera.x), 0.1);
      }
    }
    if (shadow.current) {
      shadow.current.visible = !wet && !hand && live.ball.z - ground > -0.004 && b.sand < 0.3;
      shadow.current.position.set(x + Math.max(0, above) * 0.02, ground + 0.02, -y);
      shadow.current.scale.setScalar(r * (1.1 + Math.min(1.2, above * 0.03)));
    }
  });

  return (
    <group>
      <mesh name="ball" ref={ball} geometry={kit.own.geometry} material={kit.own.material} />
      <mesh name="peg" ref={props.peg} geometry={kit.peg} material={kit.props} visible={false} />
      <mesh name="ball-blades" ref={props.blades} geometry={world.frozen ? kit.flakes : kit.blades} material={kit.props} visible={false} />
      <mesh name="ball-crater" ref={props.crater} geometry={kit.crater} material={kit.props} visible={false} />
      <mesh name="ball-shadow" ref={shadow} geometry={kit.disc} material={kit.discMat} renderOrder={2} />
      <group ref={arrow} visible={false}>
        <mesh name="ball-arrow" geometry={kit.rim} material={kit.rimMat} renderOrder={6} />
        <mesh name="ball-arrow" geometry={kit.core} material={kit.coreMat} renderOrder={7} />
      </group>
    </group>
  );
}
/** The share of the way to its goal that something gets in so many seconds. */
const soft = (rate: number, time: number) => 1 - Math.exp(-rate * time);
/** Puts what surrounds the ball under it, `size` is how much of it there is. */
function lay(m: THREE.Mesh | null, x: number, y: number, ground: number, r: number, size: number): void {
  if (!m) return;
  m.visible = size > 0.04;
  m.position.set(x, ground, -y);
  m.scale.set(r, r * size, r);
}

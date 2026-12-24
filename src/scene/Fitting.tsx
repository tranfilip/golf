"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import * as THREE from "three";
import { clamp, smoothstep } from "@/game/geom";
import type { Outfit } from "@/game/outfit";
import { C } from "@/game/palette";
import type { CartState, GolferState } from "@/game/trip";
import { Cart } from "./Cart";
import { golferGeometry } from "./golfer/body";
import { Golfer } from "./golfer/Golfer";
import { SUN } from "./shadow";
import { brightMaterial, build, turned } from "./shapes";

export type View = "body" | "hair" | "head" | "top" | "bottom" | "shoes" | "glove" | "gear";
/** What each part of the wardrobe shows: which way the golfer is turned, the height in the middle of the picture and how much of it has to fit in. */
const LOOK: Record<View, { yaw: number; y: number; high: number; wide: number }> = {
  body: { yaw: 0.35, y: 0.73, high: 2.4, wide: 1.76 },
  hair: { yaw: 0.75, y: 1.2, high: 1.36, wide: 1.1 },
  head: { yaw: 0.45, y: 1.23, high: 1.36, wide: 1.1 },
  top: { yaw: 0.3, y: 0.98, high: 1.5, wide: 1.2 },
  bottom: { yaw: 0.35, y: 0.5, high: 1.5, wide: 1.2 },
  shoes: { yaw: 0.6, y: 0.24, high: 1.05, wide: 1 },
  glove: { yaw: -0.5, y: 0.86, high: 1.5, wide: 1.2 },
  gear: { yaw: 0.5, y: 0.98, high: 3.5, wide: 4.3 },
};
/** How steeply the camera looks down, and its angle of view in degrees. */
const PITCH = 0.13;
const FOV = 24;
/** Radius of the stage for the golfer alone and for the cart next to him. */
const SMALL = 0.8;
const LARGE = 2.02;
/** Where both of them stand on the large stage, seen from its middle: to the right and into the picture. */
const BESIDE = [1.0, -0.98];
const PARKED = [0, 0.34];

const TURN = Math.PI * 2;
const floor = () => 0;
const time = () => performance.now() / 1000;

/** Keeps the turn of the stage: `at` moves on by itself with `speed`, or towards `goal` after a change of the view. */
type Spin = { at: number; speed: number; goal: number | null; from: number | null };

/** Round piece of turf in a frame. Shadows fall on the turf only, everything around it is marked in the stencil buffer. */
function stage() {
  const frame = build([
    { geo: turned([[0, -0.2], [0.77, -0.2], [0.8, -0.175], [0.8, -0.05], [0.785, -0.02], [0.76, -0.012], [0.74, -0.02]], 64), color: C.white },
    { geo: turned([[0.79, -0.145], [0.806, -0.14], [0.806, -0.095], [0.79, -0.09]], 64), color: C.teal },
  ]);
  const turf = build([
    { geo: turned([[0.765, -0.03], [0.755, -0.006], [0.735, 0], [0.61, 0]], 64), color: C.fairway },
    { geo: turned([[0.61, 0], [0.3, 0], [0, 0]], 64), color: C.green },
  ]);
  const wood = brightMaterial(0.12);
  const grass = Object.assign(brightMaterial(0.12), { stencilWrite: true, stencilRef: 0, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
  const all = new THREE.ShaderMaterial({
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: "void main() { gl_FragColor = vec4(1.0); }",
    colorWrite: false, depthTest: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  });
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), all);
  veil.frustumCulled = false;
  veil.renderOrder = -2;
  const top = new THREE.Mesh(turf, grass);
  top.renderOrder = -1;
  const root = new THREE.Group();
  const disc = new THREE.Group();
  disc.add(new THREE.Mesh(frame, wood), top);
  root.add(veil, disc);
  return { root, disc, all: [frame, turf, wood, grass, all, veil.geometry] };
}

function Show({ outfit, view, spin }: { outfit: Outfit; view: View; spin: RefObject<Spin> }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const base = useMemo(stage, []);
  useEffect(() => () => base.all.forEach((it) => it.dispose()), [base]);
  const kit = useMemo(() => {
    const golfer: GolferState = { x: 0, y: 0, face: 0, act: "idle", t: 0, club: "driver", speed: 0, mood: 0, back: 0, armed: true };
    const cart: CartState = { x: 0, y: 0, yaw: 0, speed: 0, steer: 0, roll: 0 };
    return { golfer, cart, eye: null as { y: number; high: number; wide: number } | null, wide: 0 };
  }, []);
  const garage = useRef<THREE.Group>(null);
  useEffect(() => {
    // The parts that stay the same are kept, so with all of them at hand the first change is as quick as the next ones.
    const later = setTimeout(() => golferGeometry(outfit), 250);
    return () => clearTimeout(later);
  }, []);
  useEffect(() => {
    const s = spin.current;
    // The shorter way round.
    if (kit.eye) s.goal = s.at + Math.atan2(Math.sin(LOOK[view].yaw - s.at), Math.cos(LOOK[view].yaw - s.at));
  }, [view, spin, kit]);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const s = spin.current;
    if (s.from === null) {
      if (s.goal !== null) s.at += (s.goal - s.at) * (1 - Math.exp(-7 * dt));
      s.at += s.speed * dt;
      s.speed *= Math.exp(-3.2 * dt);
    }
    // Everything glides from one view to the next, only the first one is there at once.
    const look = LOOK[view];
    const eye = (kit.eye ??= { ...look });
    const soft = 1 - Math.exp(-7 * dt);
    for (const k of ["y", "high", "wide"] as const) eye[k] += (look[k] - eye[k]) * soft;
    kit.wide = clamp(kit.wide + (view === "gear" ? dt : -dt) / 0.45, 0, 1);
    const k = smoothstep(kit.wide);
    const [cos, sin] = [Math.cos(s.at), Math.sin(s.at)];
    const put = (it: { x: number; y: number }, [x, y]: number[], by: number) => {
      it.x = (x * cos - y * sin) * by;
      it.y = (x * sin + y * cos) * by;
    };
    put(kit.golfer, BESIDE, k);
    put(kit.cart, PARKED, 1);
    kit.golfer.face = s.at - Math.PI / 2;
    kit.cart.yaw = s.at;
    const radius = (SMALL + (LARGE - SMALL) * k) / SMALL;
    base.disc.scale.set(radius, 1, radius);
    if (garage.current) {
      garage.current.visible = k > 0.05;
      garage.current.scale.setScalar(Math.max(0.01, k));
    }

    const half = Math.tan((FOV * Math.PI) / 360);
    const far = Math.max(eye.high, (eye.wide * size.height) / size.width) / 2 / half;
    camera.position.set(0, eye.y + Math.sin(PITCH) * far, Math.cos(PITCH) * far);
    camera.lookAt(0, eye.y, 0);
  }, -1);

  return (
    <>
      <directionalLight position={SUN.clone().multiplyScalar(50)} color="#ffefca" intensity={2.45} />
      <hemisphereLight args={["#eaf8ff", "#f0e0b4", 1.58]} />
      <primitive object={base.root} />
      <Golfer state={kit.golfer} cart={kit.cart} floor={floor} outfit={outfit} time={time} />
      <group ref={garage} visible={false}>
        <Cart state={kit.cart} floor={floor} outfit={outfit} />
      </group>
    </>
  );
}

/** The golfer in the wardrobe. A finger, the mouse or the arrow keys turn the stage. */
export function Fitting({ outfit, view, label, onTurn }: { outfit: Outfit; view: View; label: string; onTurn(): void }) {
  const spin = useRef<Spin>({ at: LOOK[view].yaw, speed: 0, goal: null, from: null });
  const last = useRef({ x: 0, t: 0 });
  const box = useRef<HTMLDivElement>(null);
  const told = () => {
    const { at, goal } = spin.current;
    const degrees = Math.round(((((goal ?? at) % TURN) + TURN) % TURN) * (360 / TURN)) % 360;
    box.current?.setAttribute("aria-valuenow", String(degrees));
    onTurn();
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    last.current = { x: e.clientX, t: e.timeStamp };
    Object.assign(spin.current, { from: e.pointerId, goal: null, speed: 0 });
  };
  const move = (e: PointerEvent) => {
    const s = spin.current;
    if (s.from !== e.pointerId) return;
    const by = (e.clientX - last.current.x) * 0.011;
    const dt = Math.max(0.004, (e.timeStamp - last.current.t) / 1000);
    s.at += by;
    s.speed += (clamp(by / dt, -9, 9) - s.speed) * 0.4;
    last.current = { x: e.clientX, t: e.timeStamp };
  };
  const up = (e: PointerEvent) => {
    const s = spin.current;
    if (s.from !== e.pointerId) return;
    s.from = null;
    // A finger that has come to rest first does not push.
    if (e.timeStamp - last.current.t > 70) s.speed = 0;
    told();
  };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -0.35, ArrowRight: 0.35 }[e.key];
    if (!by) return;
    e.preventDefault();
    const s = spin.current;
    s.goal = (s.goal ?? s.at) + by;
    s.speed = 0;
    told();
  };
  return (
    <div
      ref={box} className="fitting-stage" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={359} aria-valuenow={Math.round((LOOK[view].yaw * 360) / TURN + 360) % 360}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
    >
      <Canvas
        dpr={[1, 2]} gl={{ antialias: true, alpha: true, stencil: true, powerPreference: "high-performance" }} camera={{ near: 0.3, far: 60, fov: FOV }}
        onCreated={({ gl }) => void (gl.toneMapping = THREE.NoToneMapping)}
      >
        <Show outfit={outfit} view={view} spin={spin} />
      </Canvas>
    </div>
  );
}

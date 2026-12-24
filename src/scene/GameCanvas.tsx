"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { holdClock, live } from "@/game/live";
import { C } from "@/game/palette";
import type { Place } from "@/game/prepare";
import { sound } from "@/game/sound";
import { isAiming, useGame } from "@/game/store";
import type { HoleWorld } from "@/game/world";
import { Ball } from "./Ball";
import { Cart } from "./Cart";
import { Director } from "./Director";
import { Effects } from "./Effects";
import { Flora } from "./Flora";
import { Golfer } from "./golfer/Golfer";
import { Ground } from "./Ground";
import { Guide } from "./Guide";
import { Life } from "./Life";
import { Clouds, Flag, Props } from "./Props";
import { SUN } from "./shadow";
import { Slopes } from "./Slopes";
import { Trees } from "./Trees";

/** Warm low sun. Shadows of the hole are drawn once and then reused. */
function Light({ world }: { world: HoleWorld }) {
  const gl = useThree((s) => s.gl);
  const sun = useMemo(() => {
    const [x0, y0, x1, y1] = world.box;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    // Tight frame: long holes would otherwise waste most of the shadow map.
    const light = new THREE.DirectionalLight("#ffefca", 2.45);
    light.position.set(cx + SUN.x * 500, SUN.y * 500, -cy + SUN.z * 500);
    light.target.position.set(cx, 0, -cy);
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();
    const cam = light.shadow.camera;
    const view = new THREE.Matrix4().lookAt(light.position, light.target.position, new THREE.Vector3(0, 1, 0)).setPosition(light.position).invert();
    const v = new THREE.Vector3();
    let [l, r, b, t] = [Infinity, -Infinity, Infinity, -Infinity];
    const pad = 48;
    for (const [x, y] of world.hole.line)
      for (const [dx, dy, h] of [[-pad, 0, 0], [pad, 0, 0], [0, -pad, 0], [0, pad, 0], [0, 0, 14]]) {
        v.set(x + dx, h, -(y + dy)).applyMatrix4(view);
        l = Math.min(l, v.x);
        r = Math.max(r, v.x);
        b = Math.min(b, v.y);
        t = Math.max(t, v.y);
      }
    Object.assign(cam, { left: l, right: r, bottom: b, top: t, near: 50, far: 1000 });
    cam.updateProjectionMatrix();
    const long = Math.max(r - l, t - b);
    const px = Math.min(2048, gl.capabilities.maxTextureSize);
    light.shadow.mapSize.set(Math.max(512, Math.round((px * (r - l)) / long)), Math.max(512, Math.round((px * (t - b)) / long)));
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 0.25;
    light.shadow.radius = 2.4;
    light.castShadow = true;
    return light;
  }, [world, gl]);

  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => {
      sun.shadow.map?.dispose();
      sun.dispose();
    };
  }, [gl, sun]);

  return (
    <>
      <primitive object={sun} />
      <primitive object={sun.target} />
      <hemisphereLight args={["#eaf8ff", "#f0e0b4", 1.58]} />
    </>
  );
}

/** Pixels of the picture for one pixel of the page, at most. Remembered for the whole visit: a slow phone stays slow. */
let sharpness = 2;
/** Slower than this many frames a second is too slow. */
const TOO_SLOW = 50;
const WINDOW = 45;

/**
 * Lowers the resolution when the phone cannot keep up, never raises it back mid-game. Should that not help,
 * the drawing was not what took so long (some phones simply show 30 frames to save power) and it stays sharp.
 */
function Pacer({ onChange }: { onChange(sharpness: number): void }) {
  const stats = useRef({ n: 0, skip: 40, times: new Float32Array(WINDOW), before: 0, from: 0, over: false });
  useFrame((state, dt) => {
    const s = stats.current;
    if (s.over || s.skip-- > 0 || dt > 0.4) return;
    s.times[s.n++] = dt;
    if (s.n < WINDOW) return;
    s.n = 0;
    // The middle one of all times: a single hiccup says nothing about the resolution.
    const typical = s.times.sort()[WINDOW >> 1];
    if (s.before && typical > s.before * 0.93) {
      s.over = true;
      return onChange((sharpness = s.from));
    }
    s.before = 0;
    const now = state.viewport.dpr;
    if (typical < 1 / TOO_SLOW || now <= 1) return;
    s.before = typical;
    s.from = now;
    s.skip = 12;
    // The time goes with the number of pixels, so a very slow phone gets there in one step.
    onChange((sharpness = Math.max(1, now * Math.min(0.85, Math.max(0.6, Math.sqrt(1 / 60 / typical))))));
  });
  return null;
}

/** Gets all shaders ready while the curtain is still closed, also those of things that show up later. */
function WarmUp({ world }: { world: HoleWorld }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const { gl, scene, camera } = get();
    gl.compile(scene, camera);
    // Asking for the inputs of a shader waits until it is linked. Better now than in the middle of a stroke.
    for (const program of gl.info.programs ?? []) (program as unknown as { getUniforms(): unknown }).getUniforms();
  }, [get, world]);
  return null;
}

/** Everything that belongs to one hole, shared by the game and the home page. */
export function Scenery({ world, terrain, decor, banks }: Place) {
  return (
    <>
      <Light world={world} />
      <Ground world={world} terrain={terrain} banks={banks} />
      <Trees world={world} terrain={terrain} />
      <Flora world={world} terrain={terrain} plants={decor.plants} />
      <Props world={world} terrain={terrain} decor={decor} />
      <Flag world={world} terrain={terrain} />
      <Life world={world} terrain={terrain} decor={decor} />
      <Clouds world={world} />
    </>
  );
}

/** A resting scene is drawn once more when the screen is turned, otherwise the picture would be gone. */
function Repaint({ paused }: { paused: boolean }) {
  const size = useThree((s) => s.size);
  const advance = useThree((s) => s.advance);
  const get = useThree((s) => s.get);
  useEffect(() => {
    if (paused) advance(get().clock.elapsedTime);
  }, [paused, size, advance, get]);
  return null;
}

/** Canvas with the settings all scenes share. While it is paused or in a hidden tab, the clock of the game stands still. */
export function Stage({ paused, children }: { paused: boolean; children: ReactNode }) {
  useEffect(() => {
    const hold = () => holdClock(paused || document.hidden);
    hold();
    if (paused) sound.cart(0);
    document.addEventListener("visibilitychange", hold);
    return () => {
      document.removeEventListener("visibilitychange", hold);
      holdClock(false);
    };
  }, [paused]);
  const [sharp, setSharp] = useState(sharpness);
  return (
    <Canvas
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={[1, sharp]}
      frameloop={paused ? "never" : "always"}
      gl={{ antialias: true, powerPreference: "high-performance", stencil: true }}
      camera={{ near: 0.4, far: 3200, fov: 50 }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.NoToneMapping;
        scene.background = new THREE.Color(C.sky);
      }}
    >
      {children}
      <Pacer onChange={setSharp} />
      <Repaint paused={paused} />
    </Canvas>
  );
}

/** From the moment the golfer stands over the ball until it lies still he has to be seen. */
const watched = () => {
  const { phase } = useGame.getState();
  return isAiming(phase) || phase === "tap" || phase === "swing" || phase === "flight" ? live.golfer : null;
};

export function GameCanvas({ paused }: { paused: boolean }) {
  const world = useGame((s) => s.world);
  const terrain = useGame((s) => s.terrain);
  const decor = useGame((s) => s.decor);
  const banks = useGame((s) => s.banks);
  return (
    <Stage paused={paused}>
      {world && terrain && decor && banks && (
        <>
          <Scenery world={world} terrain={terrain} decor={decor} banks={banks} />
          <Golfer state={live.golfer} cart={live.cart} floor={terrain.floorAt} />
          <Cart state={live.cart} floor={terrain.floorAt} watched={watched} />
          <Guide terrain={terrain} />
          <Slopes world={world} terrain={terrain} />
          <Ball world={world} />
          <Effects />
          <Director world={world} terrain={terrain} />
          <WarmUp world={world} />
        </>
      )}
    </Stage>
  );
}

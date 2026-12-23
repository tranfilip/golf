"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { planDecor } from "@/game/decor";
import { holdClock, live } from "@/game/live";
import { C } from "@/game/palette";
import { sound } from "@/game/sound";
import { isAiming, useGame } from "@/game/store";
import type { Terrain } from "@/game/terrain";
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

/** Lowers the resolution when the phone cannot keep up, never raises it back mid-game. */
function Pacer() {
  const setDpr = useThree((s) => s.setDpr);
  const stats = useRef({ n: 0, t: 0, skip: 40 });
  useFrame((state, dt) => {
    const s = stats.current;
    if (s.skip-- > 0 || dt > 0.25) return;
    s.n++;
    s.t += dt;
    if (s.n < 75) return;
    const avg = s.t / s.n;
    const dpr = state.viewport.dpr;
    if (avg > 1 / 42 && dpr > 1) {
      setDpr(Math.max(1, dpr * 0.8));
      s.skip = 30;
    }
    s.n = 0;
    s.t = 0;
  });
  return null;
}

/** Everything that belongs to one hole, shared by the game and the home page. */
export function Scenery({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const decor = useMemo(() => planDecor(world), [world]);
  return (
    <>
      <Light world={world} />
      <Ground world={world} terrain={terrain} decor={decor} />
      <Trees world={world} terrain={terrain} />
      <Flora world={world} terrain={terrain} plants={decor.plants} />
      <Props world={world} terrain={terrain} decor={decor} />
      <Flag world={world} terrain={terrain} />
      <Life world={world} terrain={terrain} decor={decor} />
      <Clouds world={world} />
      <Pacer />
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
  return (
    <Canvas
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={[1, 2]}
      frameloop={paused ? "never" : "always"}
      gl={{ antialias: true, powerPreference: "high-performance", stencil: true }}
      camera={{ near: 0.4, far: 3200, fov: 50 }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.NoToneMapping;
        scene.background = new THREE.Color(C.sky);
      }}
    >
      {children}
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
  return (
    <Stage paused={paused}>
      {world && terrain && (
        <>
          <Scenery world={world} terrain={terrain} />
          <Golfer state={live.golfer} cart={live.cart} floor={terrain.floorAt} />
          <Cart state={live.cart} floor={terrain.floorAt} watched={watched} />
          <Guide terrain={terrain} />
          <Slopes world={world} terrain={terrain} />
          <Ball world={world} />
          <Effects />
          <Director world={world} terrain={terrain} />
        </>
      )}
    </Stage>
  );
}

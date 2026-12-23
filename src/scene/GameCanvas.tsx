"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { C } from "@/game/palette";
import { useGame } from "@/game/store";
import type { HoleWorld } from "@/game/world";
import { Ball } from "./Ball";
import { Director } from "./Director";
import { Effects } from "./Effects";
import { Ground } from "./Ground";
import { Guide } from "./Guide";
import { Clouds, Flag, Props } from "./Props";
import { Trees } from "./Trees";

/** Warm low sun. Shadows of the hole are drawn once and then reused. */
function Light({ world }: { world: HoleWorld }) {
  const gl = useThree((s) => s.gl);
  const sun = useMemo(() => {
    const [x0, y0, x1, y1] = world.box;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    // Tight frame: long holes would otherwise waste most of the shadow map.
    const dir = new THREE.Vector3(-0.52, 0.72, 0.46).normalize();
    const light = new THREE.DirectionalLight("#fff0d2", 2.05);
    light.position.set(cx + dir.x * 500, dir.y * 500, -cy + dir.z * 500);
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
      <hemisphereLight args={["#eefaf7", "#d8dcb4", 1.66]} />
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

export function GameCanvas({ paused }: { paused: boolean }) {
  const world = useGame((s) => s.world);
  const terrain = useGame((s) => s.terrain);
  return (
    <Canvas
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={[1, 2]}
      frameloop={paused ? "never" : "always"}
      gl={{ antialias: true, powerPreference: "high-performance", stencil: false }}
      camera={{ near: 0.5, far: 3200, fov: 50 }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.NoToneMapping;
        scene.background = new THREE.Color(C.sky);
      }}
    >
      {world && terrain && (
        <>
          <Light world={world} />
          <Ground terrain={terrain} />
          <Trees world={world} terrain={terrain} />
          <Props world={world} terrain={terrain} />
          <Flag world={world} terrain={terrain} />
          <Clouds world={world} />
          <Guide terrain={terrain} />
          <Ball />
          <Effects />
          <Director world={world} terrain={terrain} />
          <Pacer />
        </>
      )}
    </Canvas>
  );
}

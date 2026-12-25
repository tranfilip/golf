"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { holdClock, live } from "@/game/live";
import { loaded } from "@/game/loading";
import type { OnStep } from "@/game/packing";
import { C } from "@/game/palette";
import type { Place } from "@/game/prepare";
import { sound } from "@/game/sound";
import { isAiming, useGame } from "@/game/store";
import type { HoleWorld } from "@/game/world";
import { useSettings } from "@/lib/settings";
import { useWardrobe } from "@/lib/wardrobe";
import { Ball } from "./Ball";
import { Duo } from "./Duo";
import { Director } from "./Director";
import { Effects } from "./Effects";
import { Flora } from "./Flora";
import { Ground } from "./Ground";
import { Guide } from "./Guide";
import { Life } from "./Life";
import { Flag, Props } from "./Props";
import { DETAIL, Judge, levelNow, sharpnessOf, useLevel, useQuality } from "./quality";
import { Sky } from "./Sky";
import { Slopes } from "./Slopes";
import { Strike } from "./Strike";
import { Tracer } from "./Tracer";
import { Trees } from "./Trees";
import "./quiet";

/**
 * Listens to how fast the pictures come. In the first seconds of the game it finds the right level of detail for this
 * device, later it only ever lowers it. On the home page nothing is tried out. See `Judge`.
 */
function Pacer({ measure }: { measure: boolean }) {
  const auto = useSettings((s) => s.quality === "auto");
  const judge = useRef<Judge | null>(null);
  useEffect(() => void (judge.current = null), [auto, measure]);
  useFrame((_, dt) => {
    if (!auto) return;
    const { measured, found } = useQuality.getState();
    const now = levelNow();
    const j = (judge.current ??= new Judge(now, measure && !measured));
    const level = j.look(dt);
    const done = measure && !measured && j.settled;
    if (level !== now || done) found(level, done);
  });
  return null;
}

const pause = () => new Promise<void>((done) => setTimeout(done));

/** Programs that stay when the materials of a hole are gone. The next hole needs the very same ones. */
const kept = new WeakSet<object>();

/** Has all shaders made and all textures sent, also those of things that show up later, a few at a time and without waiting for the graphics chip. */
async function compile({ gl, scene, camera }: { gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera }, gone: () => boolean, onStep: OnStep): Promise<void> {
  const known = new Set<string>();
  const first: THREE.Object3D[] = [];
  const textures = new Set<THREE.Texture>();
  scene.traverse((o) => {
    const { material, instanceColor } = o as THREE.InstancedMesh;
    if (!material) return;
    const kind = `${(material as THREE.Material).uuid} ${o.type} ${o instanceof THREE.InstancedMesh} ${!!instanceColor} ${o.receiveShadow}`;
    if (!known.has(kind)) first.push(o);
    for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    known.add(kind);
  });
  let since = performance.now();
  const breathe = async () => {
    if (performance.now() - since < 8) return;
    await pause();
    since = performance.now();
  };
  let sent = 0;
  /** Sending things over is one half of the work, then the graphics chip has to get ready with them. */
  const send = () => onStep((0.5 * ++sent) / (first.length + textures.size));
  for (const o of first) {
    if (gone()) return;
    gl.compile(o, camera, scene);
    send();
    await breathe();
  }
  for (const texture of textures) {
    if (gone()) return;
    gl.initTexture(texture);
    send();
    await breathe();
  }
  const programs = () => (gl.info.programs ?? []) as unknown as { isReady(): boolean; getUniforms(): unknown; usedTimes: number }[];
  while (!gone()) {
    const all = programs();
    const ready = all.filter((p) => p.isReady()).length;
    onStep(0.5 + (0.3 * ready) / Math.max(1, all.length));
    if (ready === all.length) break;
    await pause();
  }
  // Asking for the inputs of a shader waits until it is linked. Better now than in the middle of a stroke.
  const linked = programs();
  for (const [i, program] of linked.entries()) {
    if (gone()) return;
    program.getUniforms();
    onStep(0.8 + (0.2 * (i + 1)) / linked.length);
    // One more user than there is: the shaders of a hole outlive its materials, the next hole needs the very same ones.
    if (!kept.has(program)) program.usedTimes++;
    kept.add(program);
    await breathe();
  }
}

const Warm = createContext<() => void>(() => {});
/** Pictures of a hole after which it counts as drawn: the first one sends everything to the graphics chip. */
const PICTURES = 2;
const ignore = () => {};

/** Gets a hole ready to be looked at: first the shaders, then two pictures, and only then it is shown. */
export function WarmUp({ world, onShown, onStep = ignore }: { world: HoleWorld; onShown(): void; onStep?: OnStep }) {
  const get = useThree((s) => s.get);
  const warm = useContext(Warm);
  const left = useRef(Infinity);
  useEffect(() => {
    let gone = false;
    left.current = Infinity;
    void compile(get(), () => gone, onStep).finally(() => {
      if (gone) return;
      left.current = PICTURES;
      warm();
    });
    return () => void (gone = true);
  }, [get, world, warm, onStep]);
  useFrame(() => {
    if (left.current-- === 0) onShown();
  });
  return null;
}

/** Everything that belongs to one hole, shared by the game and the home page. */
export function Scenery({ world, terrain, decor, banks, models }: Place) {
  return (
    <>
      <Sky world={world} terrain={terrain} decor={decor} />
      <Ground world={world} terrain={terrain} banks={banks} coarse={models.ground} />
      <Trees world={world} terrain={terrain} />
      <Flora plants={models.plants} tufts={models.tufts} theme={world.course.theme} />
      <Props world={world} terrain={terrain} decor={decor} models={models} />
      <Flag world={world} terrain={terrain} />
      <Life world={world} terrain={terrain} decor={decor} />
    </>
  );
}

/** A resting scene is drawn once more when the screen is turned or another level of detail is picked, otherwise the picture would be gone or an old one. */
function Repaint({ paused, onArea }: { paused: boolean; onArea(area: number): void }) {
  const size = useThree((s) => s.size);
  const sharp = useThree((s) => s.viewport.dpr);
  const advance = useThree((s) => s.advance);
  const get = useThree((s) => s.get);
  const level = useLevel();
  useEffect(() => onArea(size.width * size.height), [size, onArea]);
  useEffect(() => {
    if (paused) advance(get().clock.elapsedTime);
  }, [paused, size, sharp, level, advance, get]);
  return null;
}

/**
 * Canvas with the settings all scenes share. While it is paused or in a hidden tab, the clock of the game stands still.
 * @param measure whether this is the game itself, where the right level of detail is found out
 */
export function Stage({ paused, measure = false, children }: { paused: boolean; measure?: boolean; children: ReactNode }) {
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
  const level = useLevel();
  /** Size of the picture on the page. */
  const [area, setArea] = useState(0);
  /** Nothing is drawn before all shaders are there, the first picture would have to wait for each of them. */
  const [warm, setWarm] = useState(false);
  const warmed = useCallback(() => setWarm(true), []);
  return (
    <Canvas
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={sharpnessOf(DETAIL[level], area, typeof window === "undefined" ? 1 : window.devicePixelRatio)}
      frameloop={paused || !warm ? "never" : "always"}
      gl={{ antialias: true, powerPreference: "high-performance", stencil: true }}
      camera={{ near: 0.4, far: 11000, fov: 50 }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.NoToneMapping;
        // Looking for mistakes in a shader means waiting for it.
        gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
        scene.background = new THREE.Color(C.sky);
        // There from the start, or every material would have to be compiled again when the fog comes.
        scene.fog = new THREE.Fog(C.sky, 1, 1e7);
      }}
    >
      <Warm value={warmed}>{children}</Warm>
      <Pacer measure={measure} />
      <Repaint paused={paused && warm} onArea={setArea} />
    </Canvas>
  );
}

/** From the moment the golfer stands over the ball until it lies still he has to be seen. */
const watched = () => {
  const { phase } = useGame.getState();
  return isAiming(phase) || phase === "tap" || phase === "swing" || phase === "flight" ? live.golfer : null;
};

export function GameCanvas({ paused }: { paused: boolean }) {
  const place = useGame((s) => s.place);
  return <Stage paused={paused} measure>{place && <Hole {...place} />}</Stage>;
}

const shown = () => useGame.getState().show();
const shaders = (share: number) => loaded("shaders", share);

function Hole(place: Place) {
  const { world, terrain } = place;
  const outfit = useWardrobe((s) => s.outfit);
  return (
    <>
      <Scenery {...place} />
      <Duo golfer={live.golfer} cart={live.cart} floor={terrain.floorAt} watched={watched} outfit={outfit} />
      <Guide terrain={terrain} />
      <Slopes world={world} terrain={terrain} />
      <Ball world={world} />
      <Tracer world={world} terrain={terrain} />
      <Effects />
      <Strike world={world} terrain={terrain} />
      <Director world={world} terrain={terrain} />
      <WarmUp world={world} onShown={shown} onStep={shaders} />
    </>
  );
}

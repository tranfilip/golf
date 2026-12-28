"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
// Before everything else that is made for the scene, see there.
import "./finest";
import type { CourseData } from "@/game/course/types";
import { frameTime } from "@/game/frames";
import { live } from "@/game/live";
import { BALL_RADIUS } from "@/game/physics";
import { courseUrl, prepare, stockUp, type Place } from "@/game/prepare";
import { advise } from "@/game/rules";
import { Surf } from "@/game/surface";
import { stance, type CartState, type GolferState } from "@/game/trip";
import type { HoleWorld } from "@/game/world";
import { hush } from "@/lib/hush";
import { show } from "@/lib/inside";
import { useWardrobe } from "@/lib/wardrobe";
import { isLaying } from "./baked";
import { awaitPicture, renderer } from "./chip";
import { Duo } from "./Duo";
import { distanceFor, slide } from "./frame";
import { Scenery } from "./GameCanvas";
import { facing, golfBall } from "./golfball";
import { teeHeight, teePeg } from "./lie";
import { levelNow } from "./quality";
import { brightMaterial } from "./shapes";
import { blocks, look, viewOf, type Contents, type Lens, type Stand, type View } from "./shots";
import { Stage, useCrew, WarmUp } from "./Stage";
import { texturesOf } from "./things";
import { trial } from "./trial";

/**
 * Takes the pictures of the courses for the home page. Nobody but scripts/render-previews.mjs ever gets to see it: the page itself draws
 * nothing in 3D, and a build for the players does not even have this file.
 *
 * A picture shows a course and nothing else, so there is neither a golfer nor his cart on it. It is only given away when `faultsOf` has
 * found that nothing at all is missing. The one exception is the poster of the game for previews of links, where he stands on a tee.
 */

/** The poster: where the golfer stands, and the camera around him. `yaw` starts at a view straight into his face, `tall` is his share of the height of the picture. */
const POSTER = { course: "hodkovicky", hole: 6, yaw: 0.42, pitch: 0.03, tall: 0.4, lens: { aspect: 16 / 9, fov: 42, x: 0.52, y: 0.66 } };

/** What is wanted. `size` is that of the picture on the page and `dots` the pixels for each one of it. Without a stand it is the poster. */
export type Order = { course: string; hole: number; stand: Stand | null; lens: Lens; size: [width: number, height: number]; dots: number };
/** The picture itself as a data URL, and all that is wrong with it. */
export type Taken = { picture: string; faults: string[]; contents: Contents | null };

/** Everybody on the tee of the poster. The cart waits behind the golfer. */
function crewOf(world: HoleWorld) {
  const at = world.hole.line[0];
  const { yaw, club } = advise(world, at, Surf.Tee);
  const up = teeHeight(club) * BALL_RADIUS;
  const golfer: GolferState = { ...stance(at, yaw, club), act: "address", t: 0, club, speed: 0, mood: 1, back: 0, armed: true, tee: up };
  const view = golfer.face + Math.PI + POSTER.yaw;
  // Metres into the picture, metres to the left, turn.
  const [deep, left, turn] = [4.4, 2.7, 2.3];
  const cart: CartState = {
    x: at[0] + Math.cos(view) * deep - Math.sin(view) * left, y: at[1] + Math.sin(view) * deep + Math.cos(view) * left, yaw: view + turn, speed: 0, steer: 0, roll: 0,
  };
  return { at, view, golfer, cart, up };
}
type Crew = ReturnType<typeof crewOf>;

/** The golfer over his ball, the cart, and the ball on its peg. */
function OnTee({ crew, place: { terrain, world } }: { crew: Crew; place: Place }) {
  const outfit = useWardrobe((s) => s.outfit);
  const kit = useMemo(() => ({ ball: golfBall(), peg: teePeg(), pegMat: brightMaterial(0.1) }), []);
  const ball = useRef<THREE.Mesh>(null);
  useLayoutEffect(() => {
    kit.ball.dress(outfit.ball, world.frozen);
    // Its front looks at the camera.
    facing(ball.current!.quaternion, crew.view, 0.3);
  }, [kit, outfit.ball, world, crew]);
  const [x, y] = crew.at;
  const z = terrain.heightAt(x, y) + crew.up;
  return (
    <>
      <Duo golfer={crew.golfer} cart={crew.cart} floor={terrain.floorAt} outfit={outfit} />
      <mesh name="ball" ref={ball} geometry={kit.ball.geometry} material={kit.ball.material} position={[x, z + BALL_RADIUS, -y]} scale={BALL_RADIUS} />
      <mesh name="peg" geometry={kit.peg} material={kit.pegMat} position={[x, z, -y]} scale={BALL_RADIUS} />
    </>
  );
}

/** The camera of the poster looks at the golfer. */
function posterView(world: HoleWorld, { golfer: { x, y }, view }: Crew, size: { width: number; height: number }): View {
  const { tall, pitch, lens: { fov } } = POSTER;
  const far = distanceFor({ x: 0, y: 0, tall: tall * size.height }, size, fov);
  const at = { x, y, z: world.height(x, y) + 0.8 };
  const eye = { x: x - Math.cos(view) * Math.cos(pitch) * far, y: y - Math.sin(view) * Math.cos(pitch) * far, z: at.z + Math.sin(pitch) * far };
  eye.z = Math.max(eye.z, world.height(eye.x, eye.y) + 1);
  return { eye, at };
}

/** Stands still where it is told to, with the place it looks at where the lens wants it on the picture. */
function Camera({ view: { eye, at }, lens }: { view: View; lens: Lens }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  useFrame(() => {
    camera.fov = lens.fov;
    camera.position.set(eye.x, eye.z, -eye.y);
    camera.lookAt(at.x, at.z, -at.y);
    slide(camera, size, size.width * lens.x, size.height * lens.y);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    live.camera = eye;
    // Trees between the camera and this place would turn to glass. There are none, see `sceneOf`.
    live.focus = eye;
  }, -1);
  return null;
}

type Shown = { order: Order; place: Place; view: View; crew: Crew | null; contents: Contents | null };
function Scene({ shown: { place, view, crew, order }, onReady }: { shown: Shown; onReady(): void }) {
  return (
    <>
      <Scenery {...place} />
      {crew && <OnTee crew={crew} place={place} />}
      <Camera view={view} lens={order.lens} />
      <WarmUp world={place.world} onShown={onReady} />
      <Peek />
    </>
  );
}
/** Lets `take` look at the scene. */
const inside = { scene: null as THREE.Scene | null, camera: null as THREE.Camera | null };
function Peek() {
  const { scene, camera } = useThree();
  useLayoutEffect(() => void Object.assign(inside, { scene, camera }), [scene, camera]);
  return null;
}

async function sceneOf(order: Order): Promise<Shown> {
  const res = await fetch(courseUrl(order.course));
  if (!res.ok) throw new Error(`${order.course}: ${res.status}`);
  const place = (await prepare((await res.json()) as CourseData, order.hole - 1)).build();
  const { world } = place;
  const crew = order.stand ? null : crewOf(world);
  const [width, height] = order.size;
  const view = crew ? posterView(world, crew, { width, height }) : viewOf(world, order.stand!);
  const contents = crew ? null : look(world, view, order.lens);
  // A tree right in front of the lens fills the picture, and one between it and the green would be made of glass.
  world.trees.splice(0, Infinity, ...world.trees.filter((t) => !blocks(t, view)));
  return { order, place, view, crew, contents };
}

const next = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
/** Pictures that go by after everything is there, before one of them is taken. */
const EXTRA = 12;
/** Longest wait in milliseconds for whatever is still on its way after that. */
const PATIENCE = 120_000;

/** Names of what must never be seen on the picture of a course: whoever plays there, and all that belongs to him. */
const NOBODY = /^(golfer|cart|cover|ball|peg|aim|putt|slopes|tracer|strike|burst)/;

/** Everything that is missing in the scene or does not belong there. Nothing of it is found by looking at the clock: each thing is asked whether it is there. */
function faultsOf({ crew }: Shown): string[] {
  const gl = renderer();
  const { scene } = inside;
  const faults: string[] = [];
  const c = gl.getContext() as WebGL2RenderingContext;
  if (!scene) return ["there is no scene"];
  if (c.isContextLost()) return ["the graphics chip is gone"];
  const error = c.getError();
  if (error) faults.push(`WebGL error ${error}`);
  if (levelNow() !== "high") faults.push(`only the details of level ${levelNow()}`);
  const programs = (gl.info.programs ?? []) as unknown as { isReady(): boolean; diagnostics?: { runnable: boolean } }[];
  const waiting = programs.filter((p) => !p.isReady() || p.diagnostics?.runnable === false).length;
  if (waiting || !programs.length) faults.push(`${waiting} of ${programs.length} shaders are not there`);
  if (isLaying()) faults.push("the shadows on the land are not finished");
  const textures = new Set<THREE.Texture>();
  const names = new Set<string>();
  let suns = 0;
  scene.traverseVisible((o) => {
    if (o instanceof THREE.DirectionalLight && o.castShadow) {
      suns++;
      if (!o.shadow.map?.depthTexture) faults.push("there is no shadow map");
      else if (Math.max(o.shadow.mapSize.x, o.shadow.mapSize.y) < 4096) faults.push(`the shadow map has only ${o.shadow.mapSize.toArray().join("×")} points`);
    }
    const { material, geometry } = o as THREE.Mesh;
    if (!material) return;
    for (const m of [material].flat()) {
      texturesOf(gl, m, textures);
      for (const [key, value] of Object.entries(m)) if (value instanceof THREE.Texture && !value.image) faults.push(`${o.name}: its ${key} has no picture`);
    }
    const copies = o instanceof THREE.InstancedMesh ? o.count : ((geometry as THREE.InstancedBufferGeometry).instanceCount ?? 1);
    if (copies > 0 && geometry.drawRange.count > 0) names.add(o.name);
  });
  if (suns !== 1) faults.push(`${suns} suns`);
  if (gl.shadowMap.needsUpdate) faults.push("the shadows are not drawn yet");
  for (const t of textures) {
    const image = t.image as { complete?: boolean; naturalWidth?: number } | null;
    const { __webglTexture: there, __version: version } = gl.properties.get(t) as { __webglTexture?: unknown; __version?: number };
    if (image?.complete === false || image?.naturalWidth === 0) faults.push(`the picture of texture ${t.name || t.uuid} has not come`);
    else if (!there || (t.version > 0 && version !== t.version)) faults.push(`texture ${t.name || t.uuid} is not on the chip`);
  }
  if (!textures.size) faults.push("there are no textures");
  for (const name of ["land", "sky", "flag"]) if (!names.has(name)) faults.push(`${name} is missing`);
  for (const name of names) {
    if (name === "trees-fading" || name === "trees-glass") faults.push(`${name} in the picture`);
    if (!crew && NOBODY.test(name)) faults.push(`${name} does not belong there`);
  }
  return faults;
}

/** Whether two pictures are the same. When they are not, something was still on its way. */
const sum = async (blob: Blob) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].join();
const toBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("no picture"))), "image/png"));
const toUrl = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });

async function take(shown: Shown): Promise<Taken> {
  const gl = renderer();
  const until = performance.now() + PATIENCE;
  for (let left = EXTRA; (left > 0 || faultsOf(shown).length) && performance.now() < until; left--) await next();
  // From here on the clock stands still and nobody draws but the lines below, so the grass and the birds are the same on both pictures.
  hush.on = true;
  await next();
  await next();
  trial.dots = shown.order.dots;
  try {
    const at = frameTime();
    /** The canvas forgets its picture as soon as the page has shown it, so it is read in the same breath. */
    const picture = async () => {
      trial.draw!();
      awaitPicture(gl);
      return toBlob(gl.domElement);
    };
    // The first one gets everything used to its size.
    await picture();
    const [one, two] = [await picture(), await picture()];
    const faults = faultsOf(shown);
    if (frameTime() < at) faults.push("the clock ran backwards");
    const [width, height] = shown.order.size.map((side) => Math.floor(side * shown.order.dots));
    const { width: w, height: h } = gl.domElement;
    if (w !== width || h !== height) faults.push(`${w}×${h} pixels instead of ${width}×${height}`);
    if ((await sum(one)) !== (await sum(two))) faults.push("something was still moving");
    return { picture: await toUrl(two), faults, contents: shown.contents };
  } finally {
    trial.dots = null;
    hush.on = false;
  }
}

/** The studio on the page. `window.golfingers.take(order)` gives a finished picture, one after the other. */
export function Studio() {
  const [now, setNow] = useState<Shown | null>(null);
  const crew = useCrew();
  const ready = useRef<() => void>(() => {});
  const shown = useCallback(() => ready.current(), []);
  useEffect(() => {
    const shoot = async (order: Order): Promise<Taken> => {
      await Promise.all([stockUp(), document.fonts.ready]);
      const next = await sceneOf(order);
      await new Promise<void>((done) => {
        ready.current = done;
        setNow(next);
      });
      return take(next);
    };
    show({ poster: POSTER, take: shoot });
  }, []);
  const [width, height] = now?.order.size ?? [300, 300];
  return (
    <div className="studio" style={{ position: "absolute", left: 0, top: 0, width, height }}>
      <Stage paused={false}>{now && crew && <Scene key={`${now.order.course} ${now.order.hole} ${width}`} shown={now} onReady={shown} />}</Stage>
    </div>
  );
}

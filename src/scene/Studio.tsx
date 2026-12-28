"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { CourseData } from "@/game/course/types";
import { lerp } from "@/game/geom";
import { live } from "@/game/live";
import { BALL_RADIUS } from "@/game/physics";
import { courseUrl, prepare, stockUp, type Place } from "@/game/prepare";
import { advise } from "@/game/rules";
import { Surf } from "@/game/surface";
import { stance, type CartState, type GolferState } from "@/game/trip";
import type { HoleWorld } from "@/game/world";
import { useWardrobe } from "@/lib/wardrobe";
import { Duo } from "./Duo";
import { distanceFor, slide, type Room } from "./frame";
import { Scenery } from "./GameCanvas";
import { facing, golfBall } from "./golfball";
import { teeHeight, teePeg } from "./lie";
import { blocks, face, glide, newView } from "./overflight";
import { brightMaterial } from "./shapes";
import { Stage, useCrew, WarmUp } from "./Stage";

/**
 * Takes the pictures that lie behind the home page. Nobody but scripts/render-previews.mjs ever gets to see it: the page itself draws
 * nothing in 3D, and a build for the players does not even have this file. It stands behind the real page, so every picture knows
 * where the name of the game and the cards will lie on it.
 */

/**
 * The tee that the page begins with, and from where. `yaw` starts at a view straight into the face of the golfer.
 * On a wide screen the name of the game stands beside him, so there the valley of the river opens and leaves it the sky.
 */
const HERO = { course: "hodkovicky", wide: { hole: 6, yaw: 0.42, pitch: 0.03 }, tall: { hole: 8, yaw: 0.05, pitch: 0.07 } };
/** What to ask for to get that one. Everything else is the name of a course. */
const HERO_NAME = "hero";

type Size = { width: number; height: number };
const isWide = (size: Size) => size.width > size.height * 1.1;
const windowSize = (): Size => ({ width: window.innerWidth, height: window.innerHeight });
const heroNow = () => (isWide(windowSize()) ? HERO.wide : HERO.tall);

/** Everybody on the tee. On the first picture the cart waits behind the golfer, on all others in its usual place next to the tee. */
function crewOf(world: HoleWorld, hero: boolean) {
  const at = world.hole.line[0];
  const { yaw, club } = advise(world, at, Surf.Tee);
  const golfer: GolferState = { ...stance(at, yaw, club), act: "address", t: 0, club, speed: 0, mood: 1, back: 0, armed: true, tee: teeHeight(club) * BALL_RADIUS };
  const [x, y] = world.parking.tee;
  const cart: CartState = { x, y, yaw, speed: 0, steer: 0, roll: 0 };
  const view = golfer.face + Math.PI + heroNow().yaw;
  if (hero) {
    // Metres into the picture, metres to the left, turn.
    const [deep, left, turn] = isWide(windowSize()) ? [4.4, 2.7, 2.3] : [6.4, 2.7, 2.4];
    cart.x = at[0] + Math.cos(view) * deep - Math.sin(view) * left;
    cart.y = at[1] + Math.sin(view) * deep + Math.cos(view) * left;
    cart.yaw = view + turn;
  }
  return { at, view, golfer, cart, up: teeHeight(club) * BALL_RADIUS };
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

/** Field of view in degrees: next to the golfer on a wide and on a tall screen, and over a hole, where more has to fit in above the cards. */
const LENS = { wide: 42, tall: 52, hole: 60 };

/**
 * Points of the picture where the golfer stands and where the camera looks when it is over a hole, both of them above the cards.
 * `pitch` puts the horizon a little below the name of the game, which then has only sky behind it.
 */
function findRooms(size: Size): { golfer: Room; hole: Room; pitch: number } {
  const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
  const { width: w, height: h } = size;
  const low = box(".courses")?.top ?? h * 0.6;
  const name = box(".home-name");
  const head = name?.bottom ?? 0;
  // On a wide screen the name of the game takes only a corner and the filters another. The golfer stands between them and the buttons.
  const wide = isWide(size);
  const floor = wide ? (box(".filters")?.bottom ?? low) : low;
  const high = wide ? floor : floor - head;
  const tall = Math.min(high * 0.6, w * 0.7);
  const golfer = { x: wide ? ((name?.right ?? 0) + (box(".home-tools")?.left ?? w)) / 2 : w / 2, y: floor - high * (wide ? 0.05 : 0.09) - tall / 2, tall };
  const hole = { x: w / 2, y: lerp(head, low, 0.7), tall };
  const below = (from: number, to: number) => Math.atan(((to - from) / h) * 2 * Math.tan((LENS.hole * Math.PI) / 360));
  return { golfer, hole, pitch: Math.max(0.12, below(head + h * 0.045, hole.y)) };
}

/** Stands next to the golfer for the first picture, and behind the tee and over it for all others. */
function Camera({ place: { world, terrain }, crew, hero }: { place: Place; crew: Crew; hero: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const spot = useRef({ view: newView(), focus: { x: 0, y: 0, z: 0 } });
  useFrame(() => {
    const { view, focus } = spot.current;
    const rooms = findRooms(size);
    const room = hero ? rooms.golfer : rooms.hole;
    camera.fov = !hero ? LENS.hole : isWide(size) ? LENS.wide : LENS.tall;
    if (hero) {
      const far = distanceFor(room, size, camera.fov);
      const { pitch } = heroNow();
      const { x, y } = crew.golfer;
      Object.assign(focus, { x, y, z: terrain.heightAt(x, y) + 0.8 });
      view.x = x - Math.cos(crew.view) * Math.cos(pitch) * far;
      view.y = y - Math.sin(crew.view) * Math.cos(pitch) * far;
      view.z = Math.max(focus.z + Math.sin(pitch) * far, world.height(view.x, view.y) + 1);
      face(view, focus);
    } else glide(view, focus, world, 0, rooms.pitch, size.width / size.height);
    const { x, y, z, yaw, pitch } = view;
    camera.position.set(x, z, -y);
    camera.lookAt(x + Math.cos(yaw) * Math.cos(pitch), z - Math.sin(pitch), -y - Math.sin(yaw) * Math.cos(pitch));
    slide(camera, size, room.x, room.y);
    camera.updateMatrixWorld();
    live.camera = { x, y, z };
    live.focus = focus;
  }, -1);
  return null;
}

function Scene({ place, hero, onReady }: { place: Place; hero: boolean; onReady(): void }) {
  const crew = useMemo(() => crewOf(place.world, hero), [place, hero]);
  return (
    <>
      <Scenery {...place} />
      <OnTee crew={crew} place={place} />
      <Camera place={place} crew={crew} hero={hero} />
      <WarmUp world={place.world} onShown={onReady} />
    </>
  );
}

async function holeOf(name: string): Promise<Place> {
  const hero = name === HERO_NAME;
  const res = await fetch(courseUrl(hero ? HERO.course : name));
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  const place = (await prepare((await res.json()) as CourseData, hero ? heroNow().hole - 1 : 0)).build();
  if (!hero) {
    const { world } = place;
    const size = windowSize();
    const [eye, at] = [newView(), { x: 0, y: 0, z: 0 }];
    glide(eye, at, world, 0, findRooms(size).pitch, size.width / size.height);
    world.trees.splice(0, Infinity, ...world.trees.filter((t) => !blocks(t, eye, at)));
  }
  return place;
}

/** @param name a course, or "hero" for the picture that the page begins with. It may change, everything that all of them need is made only once. */
export function Studio({ name }: { name: string }) {
  const [now, setNow] = useState<{ name: string; place: Place } | null>(null);
  const [ready, setReady] = useState<string>();
  const crew = useCrew();
  useEffect(() => {
    let gone = false;
    void stockUp();
    void holeOf(name).then((place) => !gone && setNow({ name, place }));
    return () => void (gone = true);
  }, [name]);
  const shown = useCallback(() => setReady(now?.name), [now]);
  return (
    <div className="studio" data-ready={ready} style={{ position: "absolute", inset: 0 }}>
      <Stage paused={false}>{now && crew && <Scene place={now.place} hero={now.name === HERO_NAME} onReady={shown} />}</Stage>
    </div>
  );
}

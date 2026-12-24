"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { CourseData } from "@/game/course/types";
import { clamp } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { BALL_RADIUS } from "@/game/physics";
import { advise } from "@/game/rules";
import { Surf } from "@/game/surface";
import { courseUrl, prepare, stockUp, type Place } from "@/game/prepare";
import { stance, type CartState, type GolferState } from "@/game/trip";
import { useWardrobe } from "@/lib/wardrobe";
import { Cart } from "./Cart";
import { throwsTee } from "./divot";
import { distanceFor, findRoom, slide, type Room } from "./frame";
import { Scenery, Stage, WarmUp } from "./GameCanvas";
import { golfBall } from "./golfball";
import { flyTee, teeHeight, teePeg } from "./lie";
import { brightMaterial } from "./shapes";
import { Golfer } from "./golfer/Golfer";
import { strikeDelay } from "./golfer/pose";

/** Which tee the home page shows, and from where. `yaw` starts at a view straight into the face of the golfer. */
const PLACE = { course: "hodkovicky", hole: 8, yaw: 0.05, pitch: 0.13 };

if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") Object.assign(window, { golfingers: { live } });

/** One round of practice: a waggle, a swing, a look after the ball, a little joy. */
const BEAT = { back: 3.4, top: 4.35, watch: 5.7, cheer: 8, end: 9.6 };
const POWER = 0.92;

function Scene({ onReady, ...place }: Place & { onReady(): void }) {
  const { world, terrain } = place;
  const outfit = useWardrobe((s) => s.outfit);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const room = useRef<Room | null>(null);
  useEffect(() => {
    const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
    const top = box(".home-front")?.top ?? 0;
    const head = (box(".home-head")?.bottom ?? top) - top;
    const wide = size.width > size.height * 1.1;
    const free = findRoom(".courses", size, head, wide ? 0.3 : size.height > 700 ? 0.19 : 0.13, top);
    // On a phone held upright the trees must stay below the text, so the golfer stands right above the cards.
    if (!wide) free.y += (free.y - head) * (size.height > 700 ? 0.24 : 0.22);
    room.current = free;
  }, [size]);
  const ball = useRef<THREE.Mesh>(null);
  const peg = useRef<THREE.Mesh>(null);
  const kit = useMemo(() => {
    const at = world.hole.line[0];
    const { yaw, club } = advise(world, at, Surf.Tee);
    const golfer: GolferState = { ...stance(at, yaw, club), act: "address", t: 0, club, speed: 0, mood: 1, back: 0, armed: true, tee: teeHeight(club) * BALL_RADIUS };
    const view = golfer.face + Math.PI + PLACE.yaw;
    // The cart waits behind the golfer: metres into the picture, metres to the left, turn.
    const [deep, left, turn] = window.innerWidth > window.innerHeight * 1.1 ? [4.4, 3.4, 2.3] : [6.4, 2.7, 2.4];
    const cart: CartState = {
      x: at[0] + Math.cos(view) * deep - Math.sin(view) * left, y: at[1] + Math.sin(view) * deep + Math.cos(view) * left,
      yaw: view + turn, speed: 0, steer: 0, roll: 0,
    };
    return { at, yaw, view, golfer, cart, delay: strikeDelay(club, POWER), ball: golfBall(), peg: teePeg(), pegMat: brightMaterial(0.1), club };
  }, [world]);
  useEffect(
    () => () => {
      for (const it of [kit.ball.geometry, kit.ball.material, kit.peg, kit.pegMat]) it.dispose();
    },
    [kit],
  );
  const frames = useRef(0);
  const began = useRef(0);

  useFrame(() => {
    if (!room.current) return;
    // The first frame is the picture the visitor has been looking at until now.
    if (!frames.current || live.still) began.current = nowSeconds();
    const t = nowSeconds() - began.current;
    const k = t % BEAT.end;
    const { golfer, at, yaw, delay } = kit;
    const act = k < BEAT.top ? "address" : k < BEAT.watch ? "swing" : k < BEAT.cheer ? "watch" : "cheer";
    const since = k < BEAT.top ? k : k < BEAT.watch ? k - BEAT.top : k < BEAT.cheer ? k - BEAT.watch : k - BEAT.cheer;
    Object.assign(golfer, { act, t: since, back: act === "address" ? clamp((k - BEAT.back) / (BEAT.top - BEAT.back), 0, 1) * POWER : POWER });

    // Out of sight long before it lands, so a plain parabola will do.
    const fly = k - BEAT.top - delay;
    const ground = terrain.heightAt(at[0], at[1]);
    const up = teeHeight(kit.club) * BALL_RADIUS;
    if (ball.current) {
      const s = Math.max(0, fly);
      ball.current.visible = fly < 3.2 || k > BEAT.end - 0.8;
      const gone = k > BEAT.end - 0.8 ? 0 : s;
      ball.current.position.set(
        at[0] + Math.cos(yaw) * 46 * gone,
        ground + up + BALL_RADIUS + 17 * gone - 4.9 * gone * gone,
        -(at[1] + Math.sin(yaw) * 46 * gone),
      );
      ball.current.scale.setScalar(BALL_RADIUS);
    }
    if (peg.current) {
      peg.current.scale.setScalar(BALL_RADIUS);
      const base = { x: at[0], y: at[1], z: ground + up, ground };
      const away = fly > 0 && k < BEAT.end - 0.8;
      peg.current.position.set(base.x, base.z, -base.y);
      if (away) flyTee(peg.current, base, yaw, BALL_RADIUS, fly, throwsTee(kit.club, POWER));
      else peg.current.quaternion.identity();
    }

    // A slow drift around the golfer, who stands in the part of the page without cards.
    camera.fov = size.width / size.height > 1.1 ? 42 : 52;
    const far = distanceFor(room.current, size, camera.fov);
    const turn = kit.view + Math.sin(t * 0.09) * 0.2;
    const pitch = size.width > size.height * 1.1 ? PLACE.pitch : PLACE.pitch * 0.55;
    const [x, y] = [golfer.x, golfer.y];
    const z = terrain.heightAt(x, y) + 0.8;
    const cx = x - Math.cos(turn) * Math.cos(pitch) * far;
    const cy = y - Math.sin(turn) * Math.cos(pitch) * far;
    const cz = Math.max(z + Math.sin(pitch) * far, world.height(cx, cy) + 1);
    camera.position.set(cx, cz, -cy);
    camera.lookAt(x, z, -y);
    slide(camera, size, room.current.x, room.current.y);
    live.camera = { x: cx, y: cy, z: cz };
    live.focus = { x, y, z };
    frames.current++;
  }, -1);

  return (
    <>
      <Scenery {...place} />
      <Golfer state={kit.golfer} cart={kit.cart} floor={terrain.floorAt} outfit={outfit} />
      <Cart state={kit.cart} floor={terrain.floorAt} outfit={outfit} />
      <mesh ref={ball} geometry={kit.ball.geometry} material={kit.ball.material} />
      <mesh ref={peg} geometry={kit.peg} material={kit.pegMat} />
      <WarmUp world={world} onShown={onReady} />
    </>
  );
}

/** The living picture behind the home page. Until it is ready, the page shows a still of the same place. */
export function Backdrop({ paused, onReady }: { paused: boolean; onReady(): void }) {
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    let gone = false;
    void (async () => {
      void stockUp();
      const res = await fetch(courseUrl(PLACE.course));
      if (!res.ok) return;
      const course = (await res.json()) as CourseData;
      if (gone) return;
      const made = await prepare(course, PLACE.hole - 1);
      if (!gone) setPlace(made());
    })().catch(() => {});
    return () => void (gone = true);
  }, []);
  return <Stage paused={paused}>{place && <Scene {...place} onReady={onReady} />}</Stage>;
}

"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import type { CourseData } from "@/game/course/types";
import { clamp, lerp, smoothstep } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { BALL_RADIUS } from "@/game/physics";
import { courseUrl, prepare, stockUp, type Place, type Ready } from "@/game/prepare";
import { advise } from "@/game/rules";
import { Surf } from "@/game/surface";
import { stance, type CartState, type GolferState } from "@/game/trip";
import type { HoleWorld } from "@/game/world";
import { calm } from "@/lib/motion";
import { useWardrobe } from "@/lib/wardrobe";
import { sendAhead } from "./ahead";
import { Duo } from "./Duo";
import { throwsTee } from "./divot";
import { distanceFor, slide, type Room } from "./frame";
import { Scenery } from "./GameCanvas";
import { facing, golfBall } from "./golfball";
import { strikeDelay } from "./golfer/pose";
import { flyTee, teeHeight, teePeg } from "./lie";
import { climb, copyView, dive, DOWN, face, glide, lifted, newView, skyPitch, UP } from "./overflight";
import { brightMaterial } from "./shapes";
import { Rehearsal, Stage, useCrew, WarmUp } from "./Stage";
import { standIn } from "./standin";

/**
 * Which tee the home page begins with, and from where. `yaw` starts at a view straight into the face of the golfer.
 * On a wide screen the name of the game stands beside him, so there the valley of the river opens and leaves it the sky.
 */
const PLACE = { course: "hodkovicky", wide: { hole: 6, yaw: 0.42, pitch: 0.03 }, tall: { hole: 8, yaw: 0.05, pitch: 0.07 } };

if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") Object.assign(window, { golfingers: { live } });

type Size = { width: number; height: number };
const isWide = (size: Size) => size.width > size.height * 1.1;
const windowSize = (): Size => ({ width: window.innerWidth, height: window.innerHeight });

// ---- golfer --------------------------------------------------------------------

/** One round of practice: a waggle, a swing, a look after the ball, a little joy. */
const BEAT = { back: 3.4, top: 4.35, watch: 5.7, cheer: 8, end: 9.6 };
const POWER = 0.92;
const SPIN = new THREE.Vector3();

/** Everybody on the tee. At the start the cart waits behind the golfer for the picture, later in its usual place next to the tee. */
function crewOf(world: HoleWorld, start: boolean) {
  const at = world.hole.line[0];
  const { yaw, club } = advise(world, at, Surf.Tee);
  const golfer: GolferState = { ...stance(at, yaw, club), act: "address", t: 0, club, speed: 0, mood: 1, back: 0, armed: true, tee: teeHeight(club) * BALL_RADIUS };
  const [x, y] = world.parking.tee;
  const cart: CartState = { x, y, yaw, speed: 0, steer: 0, roll: 0 };
  const view = golfer.face + Math.PI + (isWide(windowSize()) ? PLACE.wide : PLACE.tall).yaw;
  if (start) {
    // Metres into the picture, metres to the left, turn.
    const [deep, left, turn] = isWide(windowSize()) ? [4.4, 2.7, 2.3] : [6.4, 2.7, 2.4];
    cart.x = at[0] + Math.cos(view) * deep - Math.sin(view) * left;
    cart.y = at[1] + Math.sin(view) * deep + Math.cos(view) * left;
    cart.yaw = view + turn;
  }
  return { at, yaw, view, club, golfer, cart, delay: strikeDelay(club, POWER) };
}
type Crew = ReturnType<typeof crewOf>;

function Practice({ crew, terrain, winter }: { crew: Crew; terrain: Place["terrain"]; winter: boolean }) {
  const outfit = useWardrobe((s) => s.outfit);
  const all = useRef<THREE.Group>(null);
  const ball = useRef<THREE.Mesh>(null);
  const peg = useRef<THREE.Mesh>(null);
  const kit = useMemo(() => ({ ball: golfBall(), peg: teePeg(), pegMat: brightMaterial(0.1) }), []);
  useEffect(
    () => () => {
      for (const it of [kit.ball, kit.peg, kit.pegMat]) it.dispose();
    },
    [kit],
  );
  useLayoutEffect(() => kit.ball.dress(outfit.ball, winter), [kit, outfit.ball, winter]);
  const began = useRef<number | null>(null);
  useFrame(() => {
    if (all.current) all.current.visible = !live.empty;
    // It begins like the picture the visitor has been looking at until now, only that somebody is there.
    if (began.current === null || live.still) began.current = nowSeconds();
    const k = (nowSeconds() - began.current) % BEAT.end;
    const { golfer, at, yaw, delay, club } = crew;
    const act = k < BEAT.top ? "address" : k < BEAT.watch ? "swing" : k < BEAT.cheer ? "watch" : "cheer";
    const since = k < BEAT.top ? k : k < BEAT.watch ? k - BEAT.top : k < BEAT.cheer ? k - BEAT.watch : k - BEAT.cheer;
    Object.assign(golfer, { act, t: since, back: act === "address" ? clamp((k - BEAT.back) / (BEAT.top - BEAT.back), 0, 1) * POWER : POWER });

    // Out of sight long before it lands, so a plain parabola will do.
    const fly = k - BEAT.top - delay;
    const ground = terrain.heightAt(at[0], at[1]);
    const up = teeHeight(club) * BALL_RADIUS;
    const again = k > BEAT.end - 0.8;
    if (ball.current) {
      const s = again ? 0 : Math.max(0, fly);
      ball.current.visible = fly < 3.2 || again;
      ball.current.position.set(at[0] + Math.cos(yaw) * 46 * s, ground + up + BALL_RADIUS + 17 * s - 4.9 * s * s, -(at[1] + Math.sin(yaw) * 46 * s));
      ball.current.scale.setScalar(BALL_RADIUS);
      // Its front looks at the camera, in the air it spins backwards.
      facing(ball.current.quaternion, crew.view, 0.3);
      if (s) ball.current.rotateOnWorldAxis(SPIN.set(Math.sin(yaw), 0, Math.cos(yaw)), 15 * s);
    }
    if (peg.current) {
      peg.current.scale.setScalar(BALL_RADIUS);
      const base = { x: at[0], y: at[1], z: ground + up, ground };
      peg.current.position.set(base.x, base.z, -base.y);
      if (fly > 0 && !again) flyTee(peg.current, base, yaw, BALL_RADIUS, fly, throwsTee(club, POWER));
      else peg.current.quaternion.identity();
    }
  }, -1);
  return (
    <group ref={all}>
      <Duo golfer={crew.golfer} cart={crew.cart} floor={terrain.floorAt} outfit={outfit} />
      <mesh ref={ball} geometry={kit.ball.geometry} material={kit.ball.material} />
      <mesh ref={peg} geometry={kit.peg} material={kit.pegMat} />
    </group>
  );
}

// ---- camera --------------------------------------------------------------------

/** Field of view in degrees: next to the golfer on a wide and on a tall screen, and over a hole, where more has to fit in above the cards. */
const LENS = { wide: 42, tall: 52, hole: 60 };

/**
 * Points of the picture where the golfer stands and where the camera looks when it is over a hole, both of them above the cards.
 * `pitch` puts the horizon a little below the name of the game, which then has only sky behind it.
 */
function findRooms(size: Size): { golfer: Room; hole: Room; pitch: number; sky: number } {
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
  return { golfer, hole, pitch: Math.max(0.12, below(head + h * 0.045, hole.y)), sky: skyPitch(LENS.hole, 1 - Math.min(golfer.y, hole.y) / h) };
}

/** A course on the screen. `id` is null for the tee that the page begins with. */
type Shown = { id: string | null; place: Place };
/** Course that the player wants to see, null for none, and the last one that is ready to be shown. */
type Wish = { want: string | null; next: { id: string; hole: Ready } | null };

/** Looks at the golfer or glides over the hole. As soon as another course is ready it flies up into the sky and comes down over that one. */
function Flight({ id, place, crew, wish, onSwap, onReady }: Shown & { crew: Crew; wish: RefObject<Wish>; onSwap(): void; onReady(): void }) {
  const { world, terrain } = place;
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const rooms = useRef<ReturnType<typeof findRooms>>(null);
  useEffect(() => {
    rooms.current = findRooms(size);
  }, [size]);
  const way = useRef({
    leg: "rest" as "rest" | "up" | "sky" | "down",
    /** When this leg began, when the glide over the hole did, and when the page did. */
    since: 0, lap: 0, began: null as number | null, last: 0, lift: 0,
    now: newView(), rest: newView(), from: newView(), focus: { x: 0, y: 0, z: 0 },
    /** Point of the picture that belongs to the middle of the lens. */
    x: 0, y: 0, fromX: 0, fromY: 0,
    /** Course that has been asked for in the sky, and the world whose shaders and textures are all there. */
    asked: null as string | null, warm: null as HoleWorld | null,
  });
  const warm = useCallback(() => {
    way.current.warm = world;
    onReady();
  }, [world, onReady]);

  useFrame(() => {
    if (!rooms.current) return;
    const w = way.current;
    const now = nowSeconds();
    const dt = clamp(now - w.last, 0, 0.1);
    w.last = now;
    if (w.began === null || live.still) w.began = now;
    const quiet = calm();
    const start = id === null;
    const room = start ? rooms.current.golfer : rooms.current.hole;
    const { sky } = rooms.current;
    camera.fov = !start ? LENS.hole : isWide(size) ? LENS.wide : LENS.tall;

    const { want, next } = wish.current;
    const other = want !== null && want !== id;
    const there = other && next?.id === want;
    const begin = (leg: typeof w.leg) => {
      w.leg = leg;
      w.since = now;
      copyView(w.from, w.now);
      w.fromX = w.x;
      w.fromY = w.y;
    };
    if (w.leg === "sky" && w.warm === world) {
      if (there) {
        if (w.asked !== want) onSwap();
        w.asked = want;
      } else if (!other) {
        w.lap = now;
        w.lift = 0;
        w.asked = null;
        begin("down");
        // Everything is sent to the graphics chip now, while there is only sky to be seen, and not in the middle of the way down.
        rest();
        look(w.rest);
        gl.render(scene, camera);
      }
    } else if (there && w.leg !== "up" && w.leg !== "sky") begin("up");

    const gone = now - w.since;
    if (w.leg === "up") {
      const k = quiet ? 1 : Math.min(1, gone / UP);
      climb(w.now, w.from, sky, k);
      if (k === 1) w.leg = "sky";
    } else if (w.leg !== "sky") {
      rest();
      const k = w.leg === "down" && !quiet ? Math.min(1, gone / DOWN) : 1;
      if (k === 1) {
        w.leg = "rest";
        w.lift += ((other && !quiet ? 1 : 0) - w.lift) * (1 - Math.exp(-1.6 * dt));
        lifted(copyView(w.now, w.rest), w.focus, w.lift);
      } else dive(w.now, w.rest, world, sky, k);
      w.x = lerp(w.fromX, room.x, k === 1 ? 1 : smoothstep(k));
      w.y = lerp(w.fromY, room.y, k === 1 ? 1 : smoothstep(k));
    }
    look(w.now);
    live.camera = { x: w.now.x, y: w.now.y, z: w.now.z };
    live.focus = w.focus;

    /** Where the camera would be if it did not go anywhere. */
    function rest(): void {
      if (!start) return void glide(w.rest, w.focus, world, quiet ? 0 : now - w.lap, rooms.current!.pitch, size.width / size.height);
      // A slow drift around the golfer.
      const far = distanceFor(room, size, camera.fov);
      const turn = crew.view + Math.sin((now - w.began!) * 0.09) * 0.2;
      const { pitch } = isWide(size) ? PLACE.wide : PLACE.tall;
      const { x, y } = crew.golfer;
      w.focus = { x, y, z: terrain.heightAt(x, y) + 0.8 };
      w.rest.x = x - Math.cos(turn) * Math.cos(pitch) * far;
      w.rest.y = y - Math.sin(turn) * Math.cos(pitch) * far;
      w.rest.z = Math.max(w.focus.z + Math.sin(pitch) * far, world.height(w.rest.x, w.rest.y) + 1);
      face(w.rest, w.focus);
    }
    function look({ x, y, z, yaw, pitch }: typeof w.now): void {
      camera.position.set(x, z, -y);
      camera.lookAt(x + Math.cos(yaw) * Math.cos(pitch), z - Math.sin(pitch), -y - Math.sin(yaw) * Math.cos(pitch));
      slide(camera, size, w.x, w.y);
      camera.updateMatrixWorld();
    }
  }, -1);

  return <WarmUp world={world} onShown={warm} />;
}

// ---- courses -------------------------------------------------------------------

const firstHole = async (id: string, n = 0) => {
  const res = await fetch(courseUrl(id));
  if (!res.ok) throw new Error(String(res.status));
  return prepare((await res.json()) as CourseData, n);
};

/**
 * Makes the first hole of the picked course, one at a time: whoever goes through the cards quickly gets only the last one.
 * @param awake nothing is made before the page has its first picture
 */
function useWish(course: string | null, awake: boolean): RefObject<Wish> {
  const wish = useRef<Wish>({ want: null, next: null });
  const work = useRef({ busy: false });
  useEffect(() => {
    const w = wish.current;
    w.want = awake ? course : null;
    void (async () => {
      if (work.current.busy) return;
      work.current.busy = true;
      while (w.want && w.want !== w.next?.id) {
        const id: string = w.want;
        const hole = await firstHole(id).catch(() => null);
        if (w.want !== id) continue;
        // The camera takes off only when there is nothing left to be sent on its way.
        if (hole) await sendAhead(hole.parts, "hurry");
        if (w.want !== id) continue;
        if (hole) w.next = { id, hole };
        // Without a connection the camera stays where it is.
        else w.want = null;
      }
      work.current.busy = false;
    })();
    return () => void (w.want = null);
  }, [course, awake]);
  return wish;
}

function Scene({ onReady, ...shown }: Shown & { wish: RefObject<Wish>; onSwap(): void; onReady(): void }) {
  const { id, place } = shown;
  const crew = useMemo(() => crewOf(place.world, id === null), [place, id]);
  return (
    <>
      <Scenery {...place} />
      <Practice crew={crew} terrain={place.terrain} winter={place.world.frozen} />
      <Flight {...shown} crew={crew} onReady={onReady} />
    </>
  );
}

/** All that will be needed, before there is a hole to put it on. */
function Backstage() {
  const outfit = useWardrobe((s) => s.outfit);
  return (
    <>
      <Scenery {...standIn()} />
      <Duo golfer={live.golfer} cart={live.cart} floor={standIn().terrain.floorAt} outfit={outfit} />
      <Rehearsal />
    </>
  );
}

/**
 * The living picture behind the home page. Until it is ready, the page shows a still of the same place with nobody there.
 * @param course the picked course, its first hole is loaded only now. Null leaves the camera with the golfer.
 */
export function Backdrop({ course, paused, onReady }: { course: string | null; paused: boolean; onReady(): void }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [awake, setAwake] = useState(false);
  const wish = useWish(course, awake);
  useEffect(() => {
    let gone = false;
    void stockUp();
    firstHole(PLACE.course, (isWide(windowSize()) ? PLACE.wide : PLACE.tall).hole - 1).then((hole) => !gone && setShown({ id: null, place: hole.build() }), () => {});
    return () => void (gone = true);
  }, []);
  const swap = useCallback(() => {
    const { next } = wish.current;
    if (next) setShown({ id: next.id, place: next.hole.build() });
  }, [wish]);
  const ready = useCallback(() => {
    setAwake(true);
    onReady();
  }, [onReady]);
  const crew = useCrew();
  return <Stage paused={paused}>{shown ? <Scene {...shown} wish={wish} onSwap={swap} onReady={ready} /> : crew && <Backstage />}</Stage>;
}

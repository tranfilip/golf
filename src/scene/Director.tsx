"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { clubById, isPutter } from "@/game/clubs";
import { clamp, lerp, long, smoothstep, type Vec2 } from "@/game/geom";
import { live, nowSeconds, powerNow } from "@/game/live";
import { CUP_RADIUS, STEP, type BallEvent } from "@/game/physics";
import { isFeat, scoreKey } from "@/game/rules";
import { sound } from "@/game/sound";
import { INTRO_SECONDS, isAiming, TAP_SECONDS, useGame } from "@/game/store";
import { LOCK_HOLD } from "@/game/strokeconfig";
import { Surf } from "@/game/surface";
import type { Terrain } from "@/game/terrain";
import { playTrip, stance, type Shot } from "@/game/trip";
import type { HoleWorld } from "@/game/world";
import { burst } from "./Effects";
import { distanceFor, findRoom, slide, type Room } from "./frame";
import { gait, strikeDelay } from "./golfer/pose";
import { ballSize, onTee, teeHeight } from "./lie";
import { aimPose, BESIDE, between, CLIMB, cupPose, fovFor, Glide, introPose, isTall, overviewPose, RIDE, turned, turnTowards, WALK, type Pose } from "./pose";

/** Balls in games fly a little faster than real ones. */
const PACE = 1.25;
/** The cup is worth a closer look, so time slows down around it. */
const SLOW = 0.42;
/** Seconds before the ball reaches the cup when the camera starts to move in. */
const CLOSE_UP = 0.95;

/** Runs the ball, the golfer and the camera, once per frame and in that order. */
export function Director({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const glide = useRef(new Glide());
  const run = useRef({ owed: 0, seen: 0, part: -1, landed: 0, party: 0, cupYaw: 0, close: false, act: "", room: null as Room | null, looked: 0, slideX: 0, slideY: 0, swung: 0, foot: 0, time: 0, bx: 0, by: 0, bz: 0, gx: NaN, gy: NaN, vx: 0, vy: 0, stay: null as Pose | null });
  const target = useRef(new THREE.Vector3());

  useEffect(() => {
    glide.current.at = null;
  }, [world]);

  useEffect(() => {
    sound.outdoors(true);
    return () => sound.outdoors(false);
  }, []);

  useEffect(() => {
    camera.fov = fovFor(size.width / size.height);
    camera.updateProjectionMatrix();
  }, [camera, size]);

  useFrame(() => {
    const game = useGame.getState();
    const now = nowSeconds();
    const aspect = size.width / size.height;
    const r = run.current;
    const dt = clamp(now - r.time, 0, 0.1);
    r.time = now;
    const [px, py] = world.hole.pin;
    const { golfer, cart, fate } = live;

    // --- ball ---------------------------------------------------------------
    if (game.phase === "swing" && r.swung !== live.swungAt) {
      r.swung = live.swungAt;
      sound.swing(golfer.club, golfer.back, strikeDelay(golfer.club, golfer.back));
    }
    if (game.phase === "swing" && now - live.swungAt >= strikeDelay(golfer.club, golfer.back)) {
      game.impact();
      Object.assign(r, { owed: 0, seen: 0, landed: 0, close: false, bz: 0 });
      if (live.sim && !live.sim.rolling) burst(game.lie === Surf.Bunker ? "sand" : "grass", live.ball.x, live.ball.y, live.ball.z, 8);
    }
    const sim = live.sim;
    const phase = useGame.getState().phase;
    const inPhase = Math.max(0, now - live.since);
    /** Simulated seconds until the ball reaches the cup, negative once it is there. */
    const toCup = sim && fate?.cupAt != null ? fate.cupAt - sim.time : Infinity;
    // A tap-in is only a formality, no slow motion and no close-up for it.
    const atCup = !game.auto && toCup < CLOSE_UP && (sim!.captured || toCup > -0.75);
    if (sim && phase === "flight") {
      r.owed += dt * PACE * (atCup ? 1 - (1 - SLOW) * smoothstep((0.42 - toCup) / 0.3) : 1);
      while (r.owed >= STEP && !sim.done) {
        [r.bx, r.by, r.bz] = [sim.x, sim.y, sim.z];
        sim.step();
        r.owed -= STEP;
      }
      // The picture falls between two steps of the simulation.
      const k = sim.done || !r.bz ? 1 : r.owed / STEP;
      const [x, y, z] = [lerp(r.bx, sim.x, k), lerp(r.by, sim.y, k), lerp(r.bz, sim.z, k)];
      const ground = terrain.topAt(x, y);
      const above = z - world.topAt(x, y);
      const inside = long(x - px, y - py) < CUP_RADIUS + 0.02;
      live.ball = { x, y, z: ground + (inside ? above : Math.max(0, above)), ground };
      for (; r.seen < sim.events.length; r.seen++) react(sim.events[r.seen], now);
      if (sim.landed && !r.landed) r.landed = now;
      if (sim.done) game.shotEnded();
    } else if (phase === "pause" && inPhase > (game.outcome === "rest" ? 0.5 : game.outcome === "holed" ? 1.25 : 1.6)) {
      if (game.outcome === "holed") {
        const { round, course } = game;
        const n = round!.scores.length - 1;
        const [strokes, { par }] = [round!.scores[n], course!.holes[n]];
        if (isFeat(scoreKey(strokes, par))) sound.triumph();
        else sound.fanfare(strokes <= par);
      }
      game.resume();
    } else if (phase === "locked" && inPhase >= LOCK_HOLD) game.startPower();
    else if (phase === "tap" && inPhase >= TAP_SECONDS) game.tapIn();

    // --- golfer -------------------------------------------------------------
    const act = useGame.getState().phase;
    const { trip } = live;
    let shot: Shot | null = null;
    let cut = false;
    const { ball } = live;
    if (isAiming(act) || act === "tap") {
      Object.assign(golfer, stance([ball.x, ball.y], game.yaw, game.club), {
        act: "address", club: game.club, t: Math.max(0, now - live.since),
        back: act === "power" ? powerNow() : act === "tap" ? 0.12 * smoothstep((now - live.since - TAP_SECONDS + 0.3) / 0.3) : 0,
        tee: onTee(world, ball.x, ball.y) ? teeHeight(game.club) * ballSize(ball.x, ball.y, ball.z) : 0,
      });
    } else if (act === "swing" || act === "flight" || (act === "pause" && golfer.act === "swing")) {
      const t = Math.max(0, now - live.swungAt);
      const hold = strikeDelay(golfer.club, golfer.back) + (isPutter(clubById(golfer.club)) ? 0.9 : 1.25);
      if (golfer.act === "swing" && t > hold) Object.assign(golfer, { act: "watch", t: 0 });
      else golfer.t = golfer.act === "swing" ? t : golfer.t + dt;
    } else if (trip && (act === "travel" || act === "leave" || act === "intro")) {
      const t = Math.max(0, now - live.tripAt);
      const { part, index } = playTrip(trip, t, golfer, cart);
      shot = part.shot;
      cut = !!part.cut && index !== r.part && act !== "intro";
      r.part = index;
      if (t >= trip.total) game.arrive();
    } else golfer.t += dt;
    if (act !== "travel" && act !== "leave" && act !== "intro") r.part = -1;
    // One foot comes down in the middle of a stride, the other one at its end.
    const foot = golfer.act === "walk" ? Math.floor((2 * golfer.t) / gait(golfer.speed).stride) : 0;
    if (foot !== r.foot && golfer.act === "walk" && act !== "intro") sound.step(golfer.speed);
    r.foot = foot;
    sound.cart(golfer.act === "ride" && act !== "intro" ? cart.speed : 0);

    // --- camera -------------------------------------------------------------
    const putting = isPutter(clubById(game.club));
    const toPin = long(px - ball.x, py - ball.y);
    const reach = putting ? toPin : game.guide ? Math.max(game.guide.carry, Math.min(toPin, game.guide.carry * 1.15)) : game.range;
    const aim = aimPose(ball, live.heading, reach, size, live.lift, putting);
    const [gx, gy] = [golfer.x, golfer.y];
    const gz = terrain.floorAt(gx, gy) + (golfer.up ?? 0);

    const cam = glide.current;
    let want: Pose = aim;
    if (act === "tap" || act === "swing") r.stay = aim;
    let stiff = 3.4;
    let swivel: number | null = null;
    let move: Vec2 = [0, 0];
    let pivot: Vec2 | undefined;
    if (act === "intro" && !(inPhase > INTRO_SECONDS && shot)) {
      want = introPose(world, clamp(inPhase / INTRO_SECONDS, 0, 1), aspect, aim);
      // Comes down right to the cart that is just pulling in.
      if (shot) want = between(want, tripPose(shot), smoothstep((inPhase - INTRO_SECONDS + 1.3) / 1.3));
      stiff = 7;
    } else if (shot && act !== "aim") {
      want = tripPose(shot);
      // Speed of whoever is being followed. A cut in the film or a step to somebody else is no speed.
      const [fx, fy] = golfer.act === "ride" ? [cart.x, cart.y] : [gx, gy];
      if (cut || long(fx - r.gx, fy - r.gy) > 2) {
        const [way, v] = golfer.act === "ride" ? [cart.yaw, cart.speed] : [golfer.face, golfer.act === "walk" ? golfer.speed : 0];
        [r.vx, r.vy] = [Math.cos(way) * v, Math.sin(way) * v];
      } else if (dt > 0 && long(fx - r.gx, fy - r.gy) < dt * 16) [r.vx, r.vy] = [(fx - r.gx) / dt, (fy - r.gy) / dt];
      [r.gx, r.gy] = [fx, fy];
      move = [r.vx, r.vy];
      stiff = golfer.act === "ride" ? 4.6 : 3;
      swivel = golfer.act === "ride" ? 2 : 1.7;
      if (shot === "ball") pivot = [gx, gy];
    } else if (game.overview && act === "aim") {
      want = overviewPose(world, aspect);
    } else if (act === "flight" || act === "pause") {
      const s = live.sim ?? sim;
      const v = s ? long(s.vx, s.vy) : 0;
      const done = act === "pause" && game.outcome === "holed" && !game.auto;
      if (game.auto && r.stay) want = r.stay;
      else if (atCup || done) {
        // Slide in beside the line of the ball, from the side the camera is already on.
        if (!r.close) {
          const from = cam.at?.yaw ?? live.heading;
          r.cupYaw = turnTowards(from, live.heading, 0.5) + 0.5;
          r.close = true;
        }
        const down = done || sim?.captured ? 1 : 0;
        want = cupPose(world, r.cupYaw, aspect, down);
        stiff = down ? 8 : 6;
      } else if (putting && act === "pause" && game.outcome === "rest") {
        // Back to the golfer before he sets off, otherwise the camera would start right above his head.
        want = onFoot(cam.at?.yaw ?? live.heading);
      } else if (putting) {
        // Stay put and pan gently, so that the line of the putt remains readable.
        want = { ...aimPose(ball, live.heading, Math.max(2.5, toPin), size, 0, true), yaw: cam.at?.yaw ?? live.heading };
        stiff = 2;
      } else {
        const high = ball.z - ball.ground;
        want = {
          x: ball.x + Math.cos(live.heading) * v * 0.14, y: ball.y + Math.sin(live.heading) * v * 0.14, z: ball.ground + high * 0.75,
          yaw: live.heading, pitch: (aspect < 1 ? 31 : 27) * (Math.PI / 180), dist: clamp(12 + v * 0.8 + high * 0.7, 12, 70),
        };
        // First a moment with the golfer, then after the ball.
        const go = smoothstep((now - live.swungAt - 0.55) / 1.1);
        stiff = lerp(0.5, 4.6, go);
        if (s) move = [s.vx * PACE * go, s.vy * PACE * go];
      }
      if (act === "pause" && !done) stiff = putting ? 4 : 2.6;
    } else if (act === "swing") {
      stiff = 2.4;
      pivot = [ball.x, ball.y];
    } else if (act === "holed" || act === "done") {
      // Around the golfer, with his face in the picture. He stands where the panel with the result leaves room.
      const over = act === "done";
      const feat = golfer.act === "triumph";
      if (r.act !== act || now - r.looked > 0.5 || inPhase < 0.15) {
        r.looked = now;
        r.room = findRoom(over ? ".round-inner" : ".result", size, over ? 8 : feat ? 150 : 70, over ? 0.42 : 0.36);
      }
      const yaw = golfer.face + Math.PI + 0.55 + (over ? Math.sin(inPhase * 0.22) * 0.6 : Math.sin(inPhase * 0.35) * 0.25);
      // The panel needs a moment before its size is known.
      cut = !over && (r.act !== act || inPhase < 0.15);
      want = { x: gx, y: gy, z: gz + 0.85, yaw, pitch: over ? 0.26 : 0.36, dist: distanceFor(r.room!, size, camera.fov) };
      if (now - r.party > (feat ? 0.4 : over ? 0.9 : 1.5) && golfer.mood > 0 && (over || inPhase < (feat ? 9 : 5))) {
        r.party = now;
        burst("party", gx + Math.random() * 3 - 1.5, gy + Math.random() * 3 - 1.5, gz + 2.6, feat ? 16 : over ? 12 : 9);
      }
    } else if (act === "aim") {
      // Aiming must feel attached to the finger, the camera turns around the ball together with it.
      const held = smoothstep((inPhase - 0.7) / 0.8);
      stiff = lerp(3.4, 7, held);
      swivel = lerp(3.4, 24, held);
      pivot = [ball.x, ball.y];
    } else pivot = [ball.x, ball.y];
    if (pivot && cam.at) want = turned(want, pivot, cam.at.yaw);
    // Whoever skips a ride does not have to sit through the flight of the camera.
    if ((act === "aim" || act === "tap") && r.act !== act && cam.at && long(cam.at.x - want.x, cam.at.y - want.y) > 3) cut = true;
    r.act = act;

    const p = live.still ? cam.cut(live.still) : cut ? cam.cut(want, move) : cam.to(want, stiff, swivel ?? stiff, dt, move, pivot);
    const flat = Math.cos(p.pitch) * p.dist;
    const cx = p.x - Math.cos(p.yaw) * flat;
    const cy = p.y - Math.sin(p.yaw) * flat;
    const cz = Math.max(p.z + Math.sin(p.pitch) * p.dist, world.height(cx, cy) + 0.9);
    [live.camera.x, live.camera.y, live.camera.z] = [cx, cy, cz];
    const onGolfer = shot !== null || act === "holed" || act === "done" || act === "tap" || act === "swing" || isAiming(act);
    [live.focus.x, live.focus.y, live.focus.z] = onGolfer ? [gx, gy, gz + 0.9] : [ball.x, ball.y, ball.z];
    camera.position.set(cx, cz, -cy);
    camera.up.set(0, 1, 0);
    camera.lookAt(target.current.set(p.x, p.z, -p.y));
    const free = act === "holed" || act === "done" ? r.room : null;
    const g = cut ? 1 : 1 - Math.exp(-2.4 * dt);
    r.slideX += ((free ? free.x - size.width / 2 : 0) - r.slideX) * g;
    r.slideY += ((free ? free.y - size.height / 2 : 0) - r.slideY) * g;
    slide(camera, size, size.width / 2 + r.slideX, size.height / 2 + r.slideY);
    camera.updateMatrixWorld();

    // --- labels -------------------------------------------------------------
    if (live.labels.wind) live.labels.wind.style.transform = `rotate(${(p.yaw - world.wind.to).toFixed(3)}rad)`;
    const flagTop = world.height(px, py) + 2.7 * Math.min(4.5, Math.max(1, Math.hypot(cx - px, cy - py, cz) / 48));
    const showPin = isAiming(act) && toPin > 1.2;
    label(live.labels.pin, showPin, px, py, flagTop, camera, size);
    const l = live.landing;
    const showLanding = act === "aim" && !putting && !game.overview && !!l && long(l[0] - px, l[1] - py) > 12;
    if (l) label(live.labels.landing, showLanding, l[0], l[1], world.height(l[0], l[1]), camera, size);
    else label(live.labels.landing, false, 0, 0, 0, camera, size);

    /**
     * On the way to the ball the picture is the one for aiming, only around the golfer instead of the ball. So neither the
     * angle nor the distance changes until he stands there.
     */
    function onFoot(yaw: number): Pose {
      const end = trip?.end.golfer;
      const left = end ? long(end.x - gx, end.y - gy) : Infinity;
      return between(aimPose({ x: gx, y: gy, z: gz }, yaw, reach, size, 0, putting), aim, smoothstep(1 - left / (isTall(aspect) ? 3.2 : 5)));
    }

    /** Golfer and cart on their way. All of it is seen from one side, so that the picture hardly turns. */
    function tripPose(kind: Shot): Pose {
      // A narrow screen shows less to the sides, so the camera steps back a little.
      const back = isTall(aspect) ? 1.14 : 1;
      const spot = { x: gx, y: gy, z: gz + 0.8 };
      if (golfer.act === "cheer" || golfer.act === "sad" || golfer.act === "watch") {
        // His face, from the side the camera will need next.
        const front = golfer.face + Math.PI;
        const next = (trip!.cart ? cart.yaw + BESIDE : live.heading) - front;
        return { ...spot, yaw: front + (Math.sin(next) < 0 ? -0.6 : 0.6), pitch: 0.55, dist: 6.2 * back };
      }
      if (golfer.act === "ride") return { ...spot, x: cart.x, y: cart.y, z: spot.z - 0.2, yaw: cart.yaw + BESIDE, ...RIDE, dist: RIDE.dist * back };
      if (kind !== "ball") {
        const { pitch, dist } = golfer.act === "climb" ? CLIMB : WALK;
        return { ...spot, yaw: cart.yaw + BESIDE, pitch, dist: dist * back };
      }
      return onFoot(live.heading);
    }
  }, -1);

  return null;
}

const wetNow = () => useGame.getState().weather.rain > 0;

/** Sounds, chips and the shiver of the flag that belong to an event of the simulation. */
function react(e: BallEvent, now: number): void {
  const { x, y, z } = live.ball;
  const knock = (power: number) => void (live.knock = { power, at: now });
  switch (e.type) {
    case "bounce":
      if (e.speed <= 1.2) return;
      sound.land(e.surface, e.speed);
      if (wetNow() && e.surface !== Surf.Bunker) burst("splash", x, y, z, e.speed > 6 ? 10 : 6);
      if (e.surface === Surf.Bunker) burst("sand", x, y, z, 9);
      else if (e.speed > 6 && e.surface !== Surf.Path) burst("grass", x, y, z, 5);
      return;
    case "tree":
      sound.tree();
      return burst("leaf", x, y, z, 10);
    case "splash":
      sound.splash();
      return burst("water", x, y, z, 14);
    case "pole":
      sound.pole(e.speed);
      return knock(clamp(e.speed / 5, 0.25, 1));
    case "lip":
      return sound.rim(e.speed);
    case "drop":
      return knock(0.2);
    case "rattle":
      sound.rattle(e.speed);
      return knock(clamp(e.speed / 6, 0.12, 0.4));
    case "bottom":
      sound.bottom(e.speed);
      return knock(clamp(e.speed / 4, 0.2, 0.6));
    case "holed":
      return burst("party", x, y, z + 0.4, 22);
  }
}

const v = new THREE.Vector3();
function label(
  el: HTMLElement | null, show: boolean, x: number, y: number, z: number,
  camera: THREE.Camera, size: { width: number; height: number },
) {
  if (!el) return;
  v.set(x, z, -y).project(camera);
  const ok = show && v.z < 1 && Math.abs(v.x) < 1 && v.y > -1 && v.y < 2.5;
  el.style.visibility = ok ? "visible" : "hidden";
  if (!ok) return;
  const sx = clamp(((v.x + 1) / 2) * size.width, 40, size.width - 40);
  // Next to the cards at the top there is no room, below them there is. On the right wind and weather hang there too.
  // A pole taller than the picture keeps its label.
  const sy = Math.max(((1 - v.y) / 2) * size.height, sx > size.width - 200 ? 150 : sx < 230 || sx > size.width - 230 ? 112 : 44);
  el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
}

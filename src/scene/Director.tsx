"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { clubById, isPutter } from "@/game/clubs";
import { clamp, smoothstep } from "@/game/geom";
import { live, nowSeconds, powerNow } from "@/game/live";
import { CUP_RADIUS, STEP, type BallEvent } from "@/game/physics";
import { isFeat, scoreKey } from "@/game/rules";
import { sound } from "@/game/sound";
import { INTRO_SECONDS, useGame } from "@/game/store";
import { Surf } from "@/game/surface";
import type { Terrain } from "@/game/terrain";
import { playTrip, stance, type Shot } from "@/game/trip";
import type { HoleWorld } from "@/game/world";
import { burst } from "./Effects";
import { distanceFor, findRoom, slide, type Room } from "./frame";
import { strikeDelay } from "./golfer/pose";
import { aimPose, cupPose, ease, fovFor, introPose, isTall, overviewPose, turnTowards, type Pose } from "./pose";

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
  const pose = useRef<Pose | null>(null);
  const run = useRef({ owed: 0, seen: 0, part: -1, side: 1, landed: 0, party: 0, cupYaw: 0, close: false, act: "", room: null as Room | null, looked: 0, slideX: 0, slideY: 0, swung: 0, foot: 0 });
  const target = useRef(new THREE.Vector3());

  useEffect(() => {
    pose.current = null;
  }, [world]);

  useEffect(() => {
    sound.outdoors(true);
    return () => sound.outdoors(false);
  }, []);

  useEffect(() => {
    camera.fov = fovFor(size.width / size.height);
    camera.updateProjectionMatrix();
  }, [camera, size]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const game = useGame.getState();
    const now = nowSeconds();
    const aspect = size.width / size.height;
    const r = run.current;
    const [px, py] = world.hole.pin;
    const { golfer, cart, fate } = live;

    // --- ball ---------------------------------------------------------------
    if (game.phase === "swing" && r.swung !== live.swungAt) {
      r.swung = live.swungAt;
      sound.swing(golfer.club, golfer.back, strikeDelay(golfer.club, golfer.back));
    }
    if (game.phase === "swing" && now - live.swungAt >= strikeDelay(golfer.club, golfer.back)) {
      game.impact();
      Object.assign(r, { owed: 0, seen: 0, landed: 0, close: false });
      if (live.sim && !live.sim.rolling) burst(game.lie === Surf.Bunker ? "sand" : "grass", live.ball.x, live.ball.y, live.ball.z, 8);
    }
    const sim = live.sim;
    const phase = useGame.getState().phase;
    const inPhase = now - live.since;
    /** Simulated seconds until the ball reaches the cup, negative once it is there. */
    const toCup = sim && fate?.cupAt != null ? fate.cupAt - sim.time : Infinity;
    const atCup = toCup < CLOSE_UP && (sim!.captured || toCup > -0.75);
    if (sim && phase === "flight") {
      r.owed += dt * PACE * (atCup ? 1 - (1 - SLOW) * smoothstep((0.42 - toCup) / 0.3) : 1);
      while (r.owed >= STEP && !sim.done) {
        sim.step();
        r.owed -= STEP;
      }
      const ground = terrain.heightAt(sim.x, sim.y);
      const above = sim.z - world.height(sim.x, sim.y);
      const inside = Math.hypot(sim.x - px, sim.y - py) < CUP_RADIUS + 0.02;
      live.ball = { x: sim.x, y: sim.y, z: ground + (inside ? above : Math.max(0, above)), ground };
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
    }

    // --- golfer -------------------------------------------------------------
    const act = useGame.getState().phase;
    let shot: Shot | null = null;
    let cut = false;
    if (act === "aim" || act === "line" || act === "power") {
      Object.assign(golfer, stance([live.ball.x, live.ball.y], game.yaw, game.club), {
        act: "address", club: game.club, back: act === "power" ? powerNow() : 0, t: now - live.since,
      });
    } else if (act === "swing" || act === "flight" || (act === "pause" && golfer.act === "swing")) {
      const t = now - live.swungAt;
      const hold = strikeDelay(golfer.club, golfer.back) + (isPutter(clubById(golfer.club)) ? 0.9 : 1.25);
      if (golfer.act === "swing" && t > hold) Object.assign(golfer, { act: "watch", t: 0 });
      else golfer.t = golfer.act === "swing" ? t : golfer.t + dt;
    } else if (live.trip && (act === "travel" || act === "leave" || act === "intro")) {
      const t = Math.max(0, now - live.tripAt);
      const { part, index } = playTrip(live.trip, t, golfer, cart);
      shot = part.shot;
      cut = !!part.cut && index !== r.part && act !== "intro";
      if (index !== r.part) r.side = side(world, golfer, cart.yaw);
      r.part = index;
      if (t >= live.trip.total) game.arrive();
    } else golfer.t += dt;
    if (act !== "travel" && act !== "leave" && act !== "intro") r.part = -1;
    const foot = golfer.act === "walk" ? Math.floor(golfer.t * (golfer.speed > 4.5 ? 1.18 : 1.46) - 0.5) : 0;
    if (foot !== r.foot && golfer.act === "walk" && act !== "intro") sound.step(golfer.speed);
    r.foot = foot;
    sound.cart(golfer.act === "ride" && act !== "intro" ? cart.speed : 0);

    // --- camera -------------------------------------------------------------
    const { ball } = live;
    const putting = isPutter(clubById(game.club));
    const toPin = Math.hypot(px - ball.x, py - ball.y);
    const reach = putting ? toPin : game.guide ? Math.max(game.guide.carry, Math.min(toPin, game.guide.carry * 1.15)) : game.range;
    const aim = aimPose(ball, live.heading, reach, size, live.lift, putting);
    const [gx, gy] = [golfer.x, golfer.y];
    const gz = terrain.heightAt(gx, gy) + (golfer.up ?? 0);

    let want: Pose = aim;
    let speed = 3.2;
    if (act === "intro") {
      want = introPose(world, clamp(inPhase / INTRO_SECONDS, 0, 1), aspect, aim);
      speed = 6;
      if (inPhase > INTRO_SECONDS && shot) [want, speed] = tripPose(shot, aim);
    } else if (shot && act !== "aim") {
      [want, speed] = tripPose(shot, aim);
    } else if (game.overview && act === "aim") {
      want = overviewPose(world, aspect);
    } else if (act === "flight" || act === "pause") {
      const s = live.sim ?? sim;
      const v = s ? Math.hypot(s.vx, s.vy) : 0;
      const done = act === "pause" && game.outcome === "holed";
      if (atCup || done) {
        // Slide in beside the line of the ball, from the side the camera is already on.
        if (!r.close) {
          const from = pose.current?.yaw ?? live.heading;
          r.cupYaw = turnTowards(from, live.heading, 0.5) + 0.5;
          r.close = true;
        }
        const down = done || sim?.captured ? 1 : 0;
        want = cupPose(world, r.cupYaw, aspect, down);
        speed = down ? 5.5 : 4.2;
      } else if (putting) {
        // Stay put and pan gently, so that the line of the putt remains readable.
        want = { ...aimPose(ball, live.heading, Math.max(2.5, toPin), size, 0, true), yaw: pose.current?.yaw ?? live.heading };
        speed = 1.3;
      } else {
        const lead = v * 0.5;
        const high = ball.z - ball.ground;
        want = {
          x: ball.x + Math.cos(live.heading) * lead, y: ball.y + Math.sin(live.heading) * lead, z: ball.ground + high * 0.75,
          yaw: live.heading, pitch: (aspect < 1 ? 28 : 21) * (Math.PI / 180), dist: clamp(13 + v * 0.85 + high * 0.7, 13, 70),
        };
        // First a moment with the golfer, then after the ball.
        speed = 0.12 + 2.7 * smoothstep((now - live.swungAt - 0.6) / 1);
      }
      if (act === "pause" && !done) speed = 1.5;
    } else if (act === "swing") {
      speed = 1.2;
    } else if (act === "holed" || act === "done") {
      // Around the golfer, with his face in the picture. He stands where the panel with the result leaves room.
      const over = act === "done";
      const feat = golfer.act === "triumph";
      if (r.act !== act || now - r.looked > 0.5) {
        r.looked = now;
        r.room = findRoom(over ? ".round-inner" : ".result", size, over ? 8 : feat ? 150 : 70, over ? 0.42 : 0.36);
      }
      const yaw = golfer.face + Math.PI + 0.55 + (over ? Math.sin(inPhase * 0.22) * 0.6 : Math.sin(inPhase * 0.35) * 0.25);
      cut = r.act !== act && !over;
      want = { x: gx, y: gy, z: gz + 0.85, yaw, pitch: over ? 0.15 : 0.2, dist: distanceFor(r.room!, size, camera.fov) };
      speed = 1.9;
      if (now - r.party > (feat ? 0.4 : over ? 0.9 : 1.5) && golfer.mood > 0 && (over || inPhase < (feat ? 9 : 5))) {
        r.party = now;
        burst("party", gx + Math.random() * 3 - 1.5, gy + Math.random() * 3 - 1.5, gz + 2.6, feat ? 16 : over ? 12 : 9);
      }
    }

    r.act = act;
    if (live.still) pose.current = want = live.still;

    // Aiming must feel attached to the finger, everything else glides.
    const settled = act === "aim" && inPhase > 0.9 && !game.overview;
    const f = 1 - Math.exp(-speed * dt);
    const p = (pose.current = pose.current && !cut ? ease(pose.current, want, f, settled ? 1 - Math.exp(-14 * dt) : f) : want);

    const flat = Math.cos(p.pitch) * p.dist;
    const cx = p.x - Math.cos(p.yaw) * flat;
    const cy = p.y - Math.sin(p.yaw) * flat;
    const cz = Math.max(p.z + Math.sin(p.pitch) * p.dist, world.height(cx, cy) + 0.9);
    live.camera = { x: cx, y: cy, z: cz };
    const onGolfer = shot !== null || act === "holed" || act === "done" || act === "aim" || act === "line" || act === "power" || act === "swing";
    live.focus = onGolfer ? { x: gx, y: gy, z: gz + 0.9 } : { x: ball.x, y: ball.y, z: ball.z };
    camera.position.set(cx, cz, -cy);
    camera.up.set(0, 1, 0);
    camera.lookAt(target.current.set(p.x, p.z, -p.y));
    const free = act === "holed" || act === "done" ? r.room : null;
    const g = cut ? 1 : f;
    r.slideX += ((free ? free.x - size.width / 2 : 0) - r.slideX) * g;
    r.slideY += ((free ? free.y - size.height / 2 : 0) - r.slideY) * g;
    slide(camera, size, size.width / 2 + r.slideX, size.height / 2 + r.slideY);
    camera.updateMatrixWorld();

    // --- labels -------------------------------------------------------------
    if (live.labels.wind) live.labels.wind.style.transform = `rotate(${(p.yaw - world.wind.to).toFixed(3)}rad)`;
    const flagTop = world.height(px, py) + 2.7 * Math.min(4.5, Math.max(1, Math.hypot(cx - px, cy - py, cz) / 48));
    const showPin = (act === "aim" || act === "line" || act === "power") && toPin > 1.2;
    label(live.labels.pin, showPin, px, py, flagTop, camera, size);
    const l = live.landing;
    const showLanding = act === "aim" && !putting && !game.overview && !!l && Math.hypot(l[0] - px, l[1] - py) > 12;
    if (l) label(live.labels.landing, showLanding, l[0], l[1], world.height(l[0], l[1]), camera, size);
    else label(live.labels.landing, false, 0, 0, 0, camera, size);

    function tripPose(kind: Shot, end: Pose): [Pose, number] {
      // The camera trails behind anything that moves, so it looks ahead by what it would lose.
      const lead = (golfer.act === "ride" ? cart.speed : 0) / 4.5;
      const base = { x: gx + Math.cos(cart.yaw) * lead, y: gy + Math.sin(cart.yaw) * lead, z: gz + 0.8 };
      const wide = isTall(aspect) ? 1.25 : 1;
      switch (kind) {
        case "golfer":
          if (golfer.act === "cheer" || golfer.act === "sad" || golfer.act === "watch")
            return [{ ...base, z: base.z + 0.05, yaw: golfer.face + Math.PI + 0.45 * r.side, pitch: 0.16, dist: 4.4 * wide }, 5];
          return [{ ...base, yaw: Math.atan2(cart.y - gy, cart.x - gx) + 0.35 * r.side, pitch: 0.24, dist: 6.4 * wide }, 2.6];
        case "cart":
          return [{ x: cart.x + Math.cos(cart.yaw) * lead, y: cart.y + Math.sin(cart.yaw) * lead, z: terrain.heightAt(cart.x, cart.y) + 1, yaw: cart.yaw + 0.5 * r.side, pitch: 0.24, dist: 7.6 * wide }, 4];
        case "arrive": {
          // From the front left, that is where the driver gets out.
          const to = cart.yaw + (golfer.act === "ride" ? 0.55 : 0.95);
          return [{ ...base, yaw: to + Math.PI, pitch: 0.2, dist: (golfer.act === "ride" ? 8.5 : 6.2) * wide }, golfer.act === "ride" ? 4.5 : 3];
        }
        default:
          return [end, 2.4];
      }
    }
  }, -1);

  return null;
}

/** Sounds, chips and the shiver of the flag that belong to an event of the simulation. */
function react(e: BallEvent, now: number): void {
  const { x, y, z } = live.ball;
  const knock = (power: number) => void (live.knock = { power, at: now });
  switch (e.type) {
    case "bounce":
      if (e.speed <= 1.2) return;
      sound.land(e.surface, e.speed);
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

/** Side of the golfer with more room for the camera: 1 or −1. */
function side(world: HoleWorld, g: { x: number; y: number }, yaw: number): number {
  const room = (s: number) => {
    let best = 9;
    const a = yaw + Math.PI + 0.5 * s;
    for (const t of world.treesNear(g.x + Math.cos(a) * 5, g.y + Math.sin(a) * 5)) best = Math.min(best, Math.hypot(t.x - g.x - Math.cos(a) * 5, t.y - g.y - Math.sin(a) * 5));
    return best;
  };
  return room(-1) > room(1) ? -1 : 1;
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
  // Next to the cards at the top there is no room, below them there is. A pole taller than the picture keeps its label.
  const sy = Math.max(((1 - v.y) / 2) * size.height, sx < 230 || sx > size.width - 230 ? 112 : 44);
  el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
}

"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { clubById, isPutter } from "@/game/clubs";
import { clamp } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { STEP } from "@/game/physics";
import { sound } from "@/game/sound";
import { useGame } from "@/game/store";
import { Surf } from "@/game/surface";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { burst } from "./Effects";
import { aimPose, ease, fovFor, INTRO_SECONDS, introPose, overviewPose, type Pose } from "./pose";

/** Balls in games fly a little faster than real ones. */
const PACE = 1.25;

/** Runs the ball simulation and the camera, once per frame and in that order. */
export function Director({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const pose = useRef<Pose | null>(null);
  const owed = useRef(0);
  const seen = useRef(0);
  const target = useRef(new THREE.Vector3());

  useEffect(() => {
    pose.current = null;
  }, [world]);

  useEffect(() => {
    camera.fov = fovFor(size.width / size.height);
    camera.updateProjectionMatrix();
  }, [camera, size]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const game = useGame.getState();
    const { phase } = game;
    const now = nowSeconds();
    const inPhase = now - live.since;
    const aspect = size.width / size.height;

    // --- ball ---------------------------------------------------------------
    const sim = live.sim;
    if (sim && phase === "flight") {
      if (sim.time === 0) {
        owed.current = 0;
        seen.current = 0;
        if (!sim.rolling) burst(game.lie === Surf.Bunker ? "sand" : "grass", live.ball.x, live.ball.y, live.ball.z, 7);
      }
      owed.current += dt * PACE;
      while (owed.current >= STEP && !sim.done) {
        sim.step();
        owed.current -= STEP;
      }
      const ground = terrain.heightAt(sim.x, sim.y);
      const smooth = world.height(sim.x, sim.y);
      const above = Math.max(0, sim.z - smooth);
      live.ball = { x: sim.x, y: sim.y, z: ground + above, ground };
      for (; seen.current < sim.events.length; seen.current++) {
        const e = sim.events[seen.current];
        const { x, y, z } = live.ball;
        if (e.type === "bounce" && e.speed > 1.2) {
          sound.land(e.surface, e.speed);
          if (e.surface === Surf.Bunker) burst("sand", x, y, z, 9);
          else if (e.speed > 6 && e.surface !== Surf.Path) burst("grass", x, y, z, 5);
        } else if (e.type === "tree") {
          sound.tree();
          burst("leaf", x, y, z, 10);
        } else if (e.type === "pole") sound.pole();
        else if (e.type === "splash") {
          sound.splash();
          burst("water", x, y, z, 14);
        } else if (e.type === "holed") {
          sound.cup();
          burst("party", x, y, z, 26);
        }
      }
      if (sim.done) game.shotEnded();
    } else if (phase === "pause" && inPhase > (game.outcome === "rest" ? 0.55 : game.outcome === "holed" ? 1.5 : 1.7)) {
      if (game.outcome === "holed") {
        const { round, course } = game;
        const n = round!.scores.length - 1;
        sound.fanfare(round!.scores[n] <= course!.holes[n].par);
      }
      game.resume();
    } else if (phase === "intro" && inPhase > INTRO_SECONDS) game.skipIntro();

    // --- camera -------------------------------------------------------------
    const { ball } = live;
    const putting = isPutter(clubById(game.club));
    const [px, py] = world.hole.pin;
    const toPin = Math.hypot(px - ball.x, py - ball.y);
    const reach = putting ? toPin : game.guide ? Math.max(game.guide.carry, Math.min(toPin, game.guide.carry * 1.15)) : game.range;
    const aim = aimPose(ball, live.heading, reach, aspect, live.lift);

    let want: Pose = aim;
    let speed = 3.4;
    if (phase === "intro") {
      want = introPose(world, clamp(inPhase / INTRO_SECONDS, 0, 1), aspect, aim);
      speed = 6;
    } else if (game.overview && phase === "aim") {
      want = overviewPose(world, aspect);
    } else if (phase === "flight" || phase === "pause") {
      const s = live.sim ?? sim;
      const v = s ? Math.hypot(s.vx, s.vy) : 0;
      if (putting) {
        // Stay put and pan gently, so that the line of the putt remains readable.
        want = { ...aimPose(ball, live.heading, Math.max(3.5, toPin), aspect, 0), yaw: pose.current?.yaw ?? live.heading };
        speed = 1.5;
      } else {
        const lead = v * 0.55;
        want = {
          x: ball.x + Math.cos(live.heading) * lead,
          y: ball.y + Math.sin(live.heading) * lead,
          z: ball.ground + (ball.z - ball.ground) * 0.75,
          yaw: live.heading,
          pitch: (aspect < 1 ? 30 : 23) * (Math.PI / 180),
          dist: clamp(24 + v * 0.75 + (ball.z - ball.ground) * 0.7, 20, 74),
        };
        speed = 2.6;
      }
      if (phase === "pause") speed = 1.6;
    } else if (phase === "holed" || phase === "done") {
      const turn = inPhase * 0.12;
      want = { x: px, y: py, z: ball.ground, yaw: live.heading + turn, pitch: 0.5, dist: aspect < 1 ? 19 : 15 };
      speed = 1.6;
    }

    if (live.still) pose.current = want = live.still;

    // Aiming must feel attached to the finger, everything else glides.
    const settled = phase === "aim" && inPhase > 0.9 && !game.overview;
    const f = 1 - Math.exp(-speed * dt);
    const p = (pose.current = pose.current ? ease(pose.current, want, f, settled ? 1 - Math.exp(-14 * dt) : f) : want);

    const flat = Math.cos(p.pitch) * p.dist;
    const cx = p.x - Math.cos(p.yaw) * flat;
    const cy = p.y - Math.sin(p.yaw) * flat;
    const cz = Math.max(p.z + Math.sin(p.pitch) * p.dist, world.height(cx, cy) + 1.2);
    live.camera = { x: cx, y: cy, z: cz };
    camera.position.set(cx, cz, -cy);
    camera.up.set(0, 1, 0);
    camera.lookAt(target.current.set(p.x, p.z, -p.y));
    camera.updateMatrixWorld();

    // --- labels -------------------------------------------------------------
    const flagTop = world.height(px, py) + 4.4 * Math.min(3.2, Math.max(1, Math.hypot(cx - px, cy - py, cz) / 62));
    const showPin = (phase === "aim" || phase === "power") && toPin > 1.2;
    label(live.labels.pin, showPin, px, py, flagTop, camera, size);
    const l = live.landing;
    const showLanding = phase === "aim" && !putting && !game.overview && !!l && Math.hypot(l[0] - px, l[1] - py) > 12;
    if (l) label(live.labels.landing, showLanding, l[0], l[1], world.height(l[0], l[1]), camera, size);
    else label(live.labels.landing, false, 0, 0, 0, camera, size);
  }, -1);

  return null;
}

const v = new THREE.Vector3();
function label(
  el: HTMLElement | null, show: boolean, x: number, y: number, z: number,
  camera: THREE.Camera, size: { width: number; height: number },
) {
  if (!el) return;
  v.set(x, z, -y).project(camera);
  const ok = show && v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
  el.style.visibility = ok ? "visible" : "hidden";
  if (!ok) return;
  const sx = clamp(((v.x + 1) / 2) * size.width, 40, size.width - 40);
  const sy = ((1 - v.y) / 2) * size.height;
  el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
}

/** The line behind a flying ball: that it is the way the ball has really flown, how it is wiped away and how wide it is on the screen. */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ClubId } from "../src/game/clubs.ts";
import { live } from "../src/game/live.ts";
import { BallSim, preview } from "../src/game/physics.ts";
import { NO_LUCK, strike } from "../src/game/rules.ts";
import { Surf } from "../src/game/surface.ts";
import type { HoleWorld } from "../src/game/world.ts";
import { ballSize, drawnHeight, sizeFrom } from "../src/scene/lie.ts";
import { fovFor } from "../src/scene/pose.ts";
import { POINTS, ribbon, Trace, TRACE_SECONDS, WIDTH } from "../src/scene/trace.ts";
import { worldOf } from "./helpers.ts";

/** A flight of 200 m to the north that bends to the right, 25 m high. */
const spot = (t: number) => [30 * t * t, 200 * t, 100 * t * (1 - t)] as const;
function flown(): Trace {
  const trace = new Trace();
  for (let i = 0; i <= 300; i++) trace.pass(...spot(i / 300));
  return trace;
}

type Point = [number, number, number];
/** A real shot, and the line the game has drawn behind it with this many pictures a second. */
function played(world: HoleWorld, club: ClubId, fps: number, power = 1, sway = 0) {
  const [tee, pin] = [world.hole.line[0], world.hole.pin];
  const l = strike(world, tee, Surf.Tee, club, Math.atan2(pin[1] - tee[1], pin[0] - tee[0]), power, sway, NO_LUCK);
  const sim = new BallSim(world, tee, l, { trail: true });
  const trace = new Trace();
  /** Every single step of the ball in the air. */
  const way: Point[] = [[sim.x, sim.y, sim.z]];
  let [taken, owed] = [0, 0];
  while (trace.landed === null) {
    let was: Point = [sim.x, sim.y, sim.z];
    for (owed += 120 / fps; owed >= 1 && !sim.landed; owed--) {
      was = [sim.x, sim.y, sim.z];
      sim.step();
      way.push([sim.x, sim.y, sim.z]);
    }
    for (; taken < sim.trail!.length; taken += 3) trace.pass(sim.trail![taken], sim.trail![taken + 1], sim.trail![taken + 2]);
    if (sim.landed) trace.land(1);
    else trace.follow(was[0] + (sim.x - was[0]) * owed, was[1] + (sim.y - was[1]) * owed, was[2] + (sim.z - was[2]) * owed);
  }
  const line = Array.from({ length: trace.n }, (_, i) => [...trace.at.slice(3 * i, 3 * i + 3)] as Point);
  return { sim, launch: l, trace, line, way };
}
/** Metres from a point to the nearest piece of a line. */
function off([x, y, z]: Point, line: Point[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const p = [x - a[0], y - a[1], z - a[2]];
    const t = Math.min(1, Math.max(0, (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1)));
    best = Math.min(best, Math.hypot(p[0] - t * d[0], p[1] - t * d[1], p[2] - t * d[2]));
  }
  return best;
}

describe("the line of a real shot", () => {
  const world = worldOf("hodkovicky", 1);
  it.each<[ClubId, number, number]>([["driver", 60, 0], ["driver", 12, -0.6], ["iron7", 60, 0.5], ["iron7", 144, 0], ["pw", 30, 0], ["lw", 60, 0]])(
    "is the way of the ball to the centimetre: %s at %i pictures a second, stroke %f off the middle", (club, fps, sway) => {
      const { line, way, trace } = played(world, club, fps, 1, sway);
      expect(trace.n).toBeLessThan(POINTS);
      // Neither does the ball leave the line, nor the line the way of the ball.
      expect(Math.max(...way.map((p) => off(p, line)))).toBeLessThan(0.01);
      expect(Math.max(...line.map((p) => off(p, way)))).toBeLessThan(0.01);
      // Points enough for a round curve, right to the end.
      const steps = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1], p[2] - line[i][2]));
      expect(Math.max(...steps)).toBeLessThan(1.8);
      expect(Math.max(...steps.slice(-20))).toBeLessThan(1);
    });
  it("ends exactly where the ball first comes down, on the ground", () => {
    for (const club of ["driver", "iron7", "pw"] as const) {
      const { sim, line } = played(world, club, 60);
      const [x, y, z] = line.at(-1)!;
      expect(x).toBeCloseTo(sim.landed![0], 3);
      expect(y).toBeCloseTo(sim.landed![1], 3);
      expect(z).toBeCloseTo(world.topAt(...sim.landed!), 3);
      // No further than the last point in the air, and never below the ground.
      for (const [px, py, pz] of line) expect(pz).toBeGreaterThan(world.topAt(px, py) - 0.02);
    }
  });
  it("is the same however many pictures a second there are", () => {
    const [slow, fast] = [played(world, "driver", 15), played(world, "driver", 120)];
    expect(slow.line).toEqual(fast.line);
  });
  it("comes down where the guide has said in still air", () => {
    const { launch, line } = played(world, "iron7", 60);
    const plan = preview(world, world.hole.line[0], launch);
    expect(Math.hypot(line.at(-1)![0] - plan.land[0], line.at(-1)![1] - plan.land[1])).toBeLessThan(0.01);
  });
  it("is not kept for a putt", () => {
    const sim = new BallSim(world, world.hole.pin, { vx: 1, vy: 0, vz: 0, spin: 0, curve: 0, rolling: true }, { trail: true });
    expect(sim.trail).toBe(null);
  });
});

describe("the line of a flight", () => {
  it("goes from the club to the place where the ball comes down, and no further", () => {
    const trace = flown();
    trace.pass(30.1, 200.2, 0);
    trace.land(10);
    const { n } = trace;
    expect([...trace.at.slice(0, 3)]).toEqual([0, 0, 0]);
    // Whatever is said about the ball later does not move the end.
    trace.follow(50, 230, 0);
    trace.pass(50, 230, 0);
    trace.land(11);
    expect(trace.landed).toBe(10);
    expect(trace.n).toBe(n);
    expect(trace.at[3 * n - 3]).toBeCloseTo(30.1, 4);
    expect(trace.at[3 * n - 2]).toBeCloseTo(200.2, 4);
  });
  it("is there as a whole until then and is wiped evenly from the tee to the ball afterwards", () => {
    const trace = flown();
    expect(trace.start(1e6)).toBe(0);
    trace.land(10);
    const at = Array.from({ length: 61 }, (_, i) => trace.start(10 + (TRACE_SECONDS * i) / 60));
    expect(at[0]).toBe(0);
    expect(at[60]).toBeCloseTo(trace.n - 1);
    const steps = at.slice(1).map((s, i) => s - at[i]);
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(trace.n / 25);
    expect(TRACE_SECONDS).toBeGreaterThanOrEqual(1.5);
    expect(TRACE_SECONDS).toBeLessThanOrEqual(2);
  });
  it("takes the ball along between two points of its way", () => {
    const trace = new Trace();
    trace.pass(0, 0, 0);
    trace.follow(0, 0.3, 0.1);
    trace.follow(0, 0.6, 0.2);
    expect(trace.n).toBe(2);
    trace.pass(0, 0.9, 0.3);
    expect(trace.n).toBe(2);
    trace.follow(0, 1, 0.33);
    expect(trace.n).toBe(3);
  });
  it("has room for the longest shot, and does not break if there ever is a longer one", () => {
    // The hardest stroke from a cliff takes less than ten seconds.
    expect(POINTS / 40).toBeGreaterThan(12);
    const trace = new Trace();
    for (let y = 0; y < 2 * POINTS; y++) trace.pass(0, y, 0);
    trace.follow(0, 2 * POINTS, 0);
    expect(trace.n).toBe(POINTS);
    expect(trace.at[3 * POINTS - 2]).toBe(2 * POINTS);
  });
});

describe("on the screen", () => {
  it.each([[390, 844], [1440, 900]])("the line is as wide far away as it is close by, %i × %i", (w, h) => {
    const camera = new THREE.PerspectiveCamera(fovFor(w / h), w / h, 0.4, 3200);
    const trace = flown();
    const out = new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3);
    const v = new THREE.Vector3();
    const pixels = (i: number) => {
      v.fromBufferAttribute(out, i).applyMatrix4(camera.projectionMatrix);
      return [(v.x * w) / 2, (v.y * h) / 2];
    };
    for (const [x, y, z] of [[4, -12, 5], [-10, 60, 40], [40, 120, 15]]) {
      camera.position.set(x, z, -y);
      camera.lookAt(20, 5, -190);
      camera.updateMatrixWorld();
      ribbon(out, trace, 0, camera, h);
      let seen = 0;
      for (let i = 0; i < trace.n; i++) {
        if (out.getZ(2 * i) > -1) continue;
        const [a, b] = [pixels(2 * i), pixels(2 * i + 1)];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(WIDTH, 2);
        seen++;
      }
      expect(seen).toBeGreaterThan(50);
      expect([...out.array].every(Number.isFinite)).toBe(true);
    }
  });
});

describe("the ball", () => {
  it("is drawn on the ground of the picture, and on its own way high above it", () => {
    // The triangles in the picture lie 20 cm above the ground of the simulation here.
    expect(drawnHeight(10, 10, 10.2)).toBeCloseTo(10.2);
    expect(drawnHeight(30, 10, 10.2)).toBe(30);
    const way = Array.from({ length: 100 }, (_, i) => drawnHeight(10 + i / 20, 10, 10.2));
    expect(way).toEqual([...way].sort((a, b) => a - b));
    expect(sizeFrom(100)).toBeCloseTo(0.62);
  });
  it("has a radius of 5 cm close by and never gets smaller than a few pixels far away", () => {
    live.camera = { x: 0, y: 0, z: 0 };
    expect(ballSize(3, 0, 0)).toBe(0.05);
    expect(ballSize(50, 0, 0)).toBeCloseTo(0.31);
  });
});

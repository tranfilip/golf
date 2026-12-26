/** The line behind a flying ball: where it ends, how it is wiped away and how wide it is on the screen. */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { live } from "../src/game/live.ts";
import { ballSize } from "../src/scene/lie.ts";
import { fovFor } from "../src/scene/pose.ts";
import { POINTS, ribbon, Trace, TRACE_SECONDS, WIDTH } from "../src/scene/trace.ts";

/** A flight of 200 m to the north that bends to the right, 25 m high. */
const spot = (t: number) => [30 * t * t, 200 * t, 100 * t * (1 - t)] as const;
function flown(): Trace {
  const trace = new Trace();
  for (let i = 0; i <= 300; i++) trace.follow(...spot(i / 300));
  return trace;
}

describe("the line of a flight", () => {
  it("goes from the club to the place where the ball comes down, and no further", () => {
    const trace = flown();
    trace.land(30.1, 200.2, 0, 10);
    const { n } = trace;
    expect([...trace.at.slice(0, 3)]).toEqual([0, 0, 0]);
    // Whatever is said about the ball later does not move the end.
    trace.land(50, 230, 0, 11);
    expect(trace.n).toBe(n);
    expect(trace.at[3 * n - 3]).toBeCloseTo(30.1, 4);
    expect(trace.at[3 * n - 2]).toBeCloseTo(200.2, 4);
  });
  it("is there as a whole until then and is wiped evenly from the tee to the ball afterwards", () => {
    const trace = flown();
    expect(trace.start(1e6)).toBe(0);
    trace.land(...spot(1), 10);
    const at = Array.from({ length: 61 }, (_, i) => trace.start(10 + (TRACE_SECONDS * i) / 60));
    expect(at[0]).toBe(0);
    expect(at[60]).toBeCloseTo(trace.n - 1);
    const steps = at.slice(1).map((s, i) => s - at[i]);
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(trace.n / 25);
    expect(TRACE_SECONDS).toBeGreaterThanOrEqual(1.5);
    expect(TRACE_SECONDS).toBeLessThanOrEqual(2);
  });
  it("has room for the longest shot", () => {
    const trace = new Trace();
    for (let y = 0; y < 330; y += 0.27) trace.follow(0, y, 0);
    expect(trace.n).toBeLessThan(POINTS);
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
  it("has a radius of 5 cm close by and never gets smaller than a few pixels far away", () => {
    live.camera = { x: 0, y: 0, z: 0 };
    expect(ballSize(3, 0, 0)).toBe(0.05);
    expect(ballSize(50, 0, 0)).toBeCloseTo(0.31);
  });
});

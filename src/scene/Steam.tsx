"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { hash2 } from "@/game/geom";
import { nowSeconds } from "@/game/live";
import { windVector } from "@/game/weather";
import type { HoleWorld } from "@/game/world";
import { forGood } from "./chip";
import { sky } from "./skylight";
import { breeze } from "./wind";

/** Clouds over each vent, over the crater, and where a ball has gone into the lava. */
const EACH = 11;
const PLUME = 16;
const PUFF = 14;
/** Most vents on one hole. There is always room for all of them, so every hole has lists of the same size. */
const VENTS = 4;
const ROOM = VENTS * EACH + PLUME + PUFF;
/** Seconds after which the smoke of a ball is gone. */
const GONE = 2.2;

const puff = { x: 0, y: 0, z: 0, at: -Infinity };
/** A ball has burnt in the lava: a handful of smoke rises from there, in this very picture. */
export const smokeAt = (x: number, y: number, z: number): void => void Object.assign(puff, { x, y, z, at: nowSeconds() });

/**
 * The chip moves the clouds by itself: where each of them begins and what it is like stays the same for the whole hole, only
 * the clock, the wind and the place of the last ball are sent as single numbers. So nothing is sent in the middle of a shot.
 */
const steamMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: { uTime: breeze, uTint: { value: new THREE.Color() }, uWind: { value: new THREE.Vector2() }, uPuff: { value: new THREE.Vector4(0, 0, 0, 9) } },
    // `spot` is where a cloud begins and its number, `kind` how high it rises, how wide it gets, the seconds it takes and what it is: steam 0, smoke of the mountain 1, smoke of a ball 2.
    vertexShader: `attribute vec4 spot;
    attribute vec4 kind;
    uniform float uTime;
    uniform vec2 uWind;
    uniform vec4 uPuff;
    varying vec2 vAt;
    varying vec4 vLook;
    void main() {
      vAt = position.xy;
      bool ball = kind.w > 1.5;
      float own = spot.w;
      float way = own * 40.0;
      float age = ball ? uPuff.w / (kind.z * (0.6 + 0.4 * own)) : fract(uTime / kind.z + own);
      vec3 from = ball ? uPuff.xyz : spot.xyz;
      // Quick at first, then it hangs in the air and the wind takes it along.
      float up = ball ? 1.0 - (1.0 - age) * (1.0 - age) : age;
      float size = kind.y * (0.22 + 0.78 * sqrt(clamp(age, 0.0, 1.0)));
      vec3 at = from;
      at.y += size * 0.3 + kind.x * up;
      float turn = sin(way + age * 3.0) * size * 0.35;
      at.x += uWind.x * age * kind.z * 0.32 + cos(way) * turn + (ball ? spot.x * (0.3 + up) : 0.0);
      at.z -= uWind.y * age * kind.z * 0.32 - sin(way) * turn - (ball ? spot.z * (0.3 + up) : 0.0);
      vec4 eye = viewMatrix * vec4(at, 1.0);
      float far = -eye.z;
      float there = age < 1.0 ? smoothstep(0.0, 0.1, age) * (1.0 - smoothstep(0.25, 1.0, age)) : 0.0;
      // Nobody stands in the smoke of the mountain, and a cloud right in front of the camera would fill the picture.
      there *= kind.w > 0.5 && !ball ? smoothstep(90.0, 190.0, far) * 0.6 : smoothstep(1.5, 7.0, far) * (ball ? 0.8 : 0.42);
      // What cannot be seen is not painted at all.
      if (there < 0.004) size = 0.0;
      vLook = vec4(there, position.x * viewMatrix[1][0] * size + position.y * viewMatrix[1][1] * size + at.y - from.y, own * 20.0, kind.w);
      eye.xy += position.xy * size;
      gl_Position = projectionMatrix * eye;
    }`,
    fragmentShader: `uniform vec3 uTint;
    varying vec2 vAt;
    varying vec4 vLook;
    void main() {
      float way = atan(vAt.y, vAt.x);
      float r = length(vAt) * (1.0 + 0.11 * sin(way * 3.0 + vLook.z) + 0.08 * sin(way * 5.0 - vLook.z * 2.0));
      vec3 tone = vLook.w < 0.5 ? vec3(0.97, 0.96, 0.94) : vLook.w < 1.5 ? vec3(0.62, 0.58, 0.58) : vec3(0.3, 0.28, 0.29);
      gl_FragColor = vec4(uTint * tone * mix(0.82, 1.0, smoothstep(-0.7, 0.5, vAt.y)), (1.0 - smoothstep(0.1, 0.95, r)) * vLook.x * smoothstep(-0.1, 0.5, vLook.y));
      #include <colorspace_fragment>
    }`,
    transparent: true, depthWrite: false,
  });

/** Everything that rises on a volcano: steam over the vents that lift a ball, smoke over the crater, and the cloud in which a ball burns. One thing to draw for all of it. */
export function Steam({ world }: { world: HoleWorld }) {
  return world.molten ? <Clouds world={world} /> : null;
}

function Clouds({ world }: { world: HoleWorld }) {
  const mesh = useMemo(() => {
    const spot = new Float32Array(ROOM * 4);
    const kind = new Float32Array(ROOM * 4);
    let n = 0;
    const add = (x: number, y: number, z: number, i: number, many: number, high: number, wide: number, time: number, what: number) => {
      // One after the other, but not quite as regular as a clock.
      const own = (i + 0.6 * hash2(i, what, 3)) / many;
      spot.set([x, z, -y, own], n * 4);
      kind.set([high, wide, time, what], n++ * 4);
    };
    for (const v of world.vents.slice(0, VENTS)) for (let i = 0; i < EACH; i++) add(v.x, v.y, v.z + 1, i, EACH, 24, 5.2, 7, 0);
    const peak = world.course.hills?.peak;
    if (peak) for (let i = 0; i < PLUME; i++) add(peak.x, peak.y, peak.z - 6, i, PLUME, 105, 34, 46, 1);
    for (let i = 0; i < PUFF; i++) {
      const a = (i / PUFF) * 15;
      add(Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0, i, PUFF, 2.4 + 2 * hash2(i, 1, 9), 1.5, GONE, 2);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute("spot", new THREE.InstancedBufferAttribute(spot, 4));
    g.setAttribute("kind", new THREE.InstancedBufferAttribute(kind, 4));
    g.instanceCount = n;
    const mesh = new THREE.Mesh(g, forGood("steam", steamMaterial));
    mesh.name = "steam";
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    return mesh;
  }, [world]);
  useEffect(() => () => mesh.geometry.dispose(), [mesh]);
  const { uniforms } = mesh.material;
  useLayoutEffect(() => {
    // Nothing burns any more when the next hole begins.
    puff.at = -Infinity;
  }, [world]);
  useFrame(() => {
    const [x, y] = windVector(world.wind, blow);
    uniforms.uWind.value.set(x, y);
    uniforms.uTint.value.copy(sky.flat);
    uniforms.uPuff.value.set(puff.x, puff.z, -puff.y, Math.min(9, nowSeconds() - puff.at));
  });
  return <primitive object={mesh} />;
}
const blow: [number, number] = [0, 0];

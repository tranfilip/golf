"use client";

import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { hash2, noise2, smoothstep } from "@/game/geom";
import { nowSeconds } from "@/game/live";
import type { HoleWorld } from "@/game/world";
import { forGood } from "./chip";
import { SUN } from "./shadow";
import { sightOf, sky } from "./skylight";
import { breeze } from "./wind";

/** Most clouds that throw a ball up and most waterfalls on one hole. There is always room for all of them, so nothing has to be made for a hole. */
const PUFFS = 4;
const FALLS = 2;
/** Seconds after which the clouds have closed over a ball, and that a cloud trembles after a ball has come down on it. */
const GONE = 1.7;
const CALM = 9;

const gone = { x: 0, y: 0, z: 0, at: -Infinity };
/** A ball has fallen into the clouds: they puff up around it, in this very picture. */
export const closeOver = (x: number, y: number, z: number): void => void Object.assign(gone, { x, y, z, at: nowSeconds() });
const hit = Array.from({ length: PUFFS }, () => -Infinity);
/** A ball has come down on a firm cloud: it gives way and swings back. */
export function pushDown(cloud: number): void {
  hit[cloud] = nowSeconds();
}

/** What a corner belongs to. */
const KIND = { sea: 0, isle: 1, puff: 2, fall: 3, gone: 4, spray: 5 } as const;
/** Middle of the course, and how far from there the clouds and the islands on the horizon reach. */
const MIDDLE = [-10, -30] as const;
const REACH = { sea: 5200, from: 860, to: 2500 } as const;
const ISLES = 46;

type Put = (at: readonly [number, number, number], normal: readonly [number, number, number], tone: readonly [number, number, number], kind: number, slot: number) => number;

/** Heaps of clouds: round heads close to each other, smaller ones on top of them. */
function heap(x: number, y: number): number {
  let high = 0;
  for (const [size, tall, salt] of [[104, 25, 3], [43, 10, 4]] as const) {
    const [i0, j0] = [Math.floor(x / size), Math.floor(y / size)];
    let d = 9;
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) d = Math.min(d, Math.hypot(x / size - i - 0.15 - 0.7 * hash2(i, j, salt), y / size - j - 0.15 - 0.7 * hash2(i, j, salt + 7)) / (0.72 + 0.4 * hash2(i, j, salt + 14)));
    high += tall * Math.sqrt(Math.max(0, 1 - d * d));
  }
  return high - 27 + 5 * noise2(x / 260, y / 260, 5);
}

/** The sea in rings that get wider towards the horizon. Close to the islands its corners stand some fifteen metres apart. */
function layClouds(put: Put, faces: number[]): void {
  const rings: number[] = [0];
  for (let r = 16; r < REACH.sea; r += r < 640 ? 17 : 17 * (r / 640) ** 1.9) rings.push(r);
  rings.push(REACH.sea);
  const at = rings.map((r, k) => {
    const many = k ? Math.min(168, Math.max(8, Math.round((r * 6.283) / 19))) : 1;
    return Array.from({ length: many }, (_, i) => {
      const a = ((i + (k % 2) / 2) / many) * Math.PI * 2;
      const [x, y] = [Math.cos(a) * r, Math.sin(a) * r];
      const flat = 1 - 0.75 * smoothstep((r - 900) / 2400);
      const e = 5;
      const n = new THREE.Vector3(-(heap(x + e, y) - heap(x - e, y)) * flat, 2 * e, (heap(x, y + e) - heap(x, y - e)) * flat).normalize();
      return { a, v: put([x + MIDDLE[0], heap(x, y) * flat, -(y + MIDDLE[1])], [n.x, n.y, n.z], [1, 1, 1], KIND.sea, 0) };
    });
  });
  for (let k = 1; k < at.length; k++) {
    const [inner, outer] = [at[k - 1], at[k]];
    if (inner.length === 1) {
      outer.forEach((o, i) => faces.push(inner[0].v, o.v, outer[(i + 1) % outer.length].v));
      continue;
    }
    // Both rings are gone through side by side, whoever is behind takes the next step.
    for (let i = 0, j = 0; i < inner.length || j < outer.length; ) {
      const [a, b] = [inner[i % inner.length].v, outer[j % outer.length].v];
      const stepOut = i >= inner.length || (j < outer.length && (j + 1) / outer.length <= (i + 1) / inner.length);
      if (stepOut) faces.push(a, b, outer[++j % outer.length].v);
      else faces.push(a, b, inner[++i % inner.length].v);
    }
  }
}

const GREEN = [[0.2, 0.42, 0.13], [0.27, 0.5, 0.16], [0.14, 0.33, 0.12]] as const;
const ROCK = [[0.42, 0.32, 0.24], [0.33, 0.25, 0.19], [0.5, 0.4, 0.31]] as const;

/** Small islands far away, each of them a green cap on a tip of rock. Nobody ever gets there. */
function layIsles(put: Put, faces: number[]): void {
  for (let i = 0; i < ISLES; i++) {
    const a = (i / ISLES) * Math.PI * 2 + hash2(i, 1, 21) * 0.5;
    const far = REACH.from + (REACH.to - REACH.from) * hash2(i, 2, 21) ** 1.3;
    const r = 16 + 46 * hash2(i, 3, 21) ** 1.6 + far * 0.012;
    const [x, z, up] = [MIDDLE[0] + Math.cos(a) * far, -(MIDDLE[1] + Math.sin(a) * far), 34 + 90 * hash2(i, 4, 21)];
    const deep = r * (1 + 0.7 * hash2(i, 5, 21));
    const sides = 11;
    const edge = Array.from({ length: sides }, (_, k) => 0.72 + 0.45 * hash2(i, k, 22));
    const long = 0.75 + 0.5 * hash2(i, 6, 21);
    // From the top down: radius, height, and whether it is still green.
    const rings = [[0, 0.16, 1], [0.55, 0.12, 1], [1, 0, 1], [0.97, -0.07, 0], [0.62, -0.5, 0], [0.24, -0.86, 0], [0, -1, 0]] as const;
    const spot = ([w, h]: readonly [number, number, number], k: number): [number, number, number] => {
      const b = (k / sides) * Math.PI * 2;
      const own = edge[k % sides] * (h < -0.3 ? 0.8 + 0.4 * hash2(i, k, Math.round(h * 50)) : 1);
      return [x + Math.cos(b) * r * w * own * long, up + h * deep, z + Math.sin(b) * r * w * own];
    };
    for (let q = 1; q < rings.length; q++)
      for (let k = 0; k < sides; k++) {
        const green = rings[q][2] === 1;
        const tones = green ? GREEN : ROCK;
        const face = (p: [number, number, number][]) => {
          const [u, v, w] = p.map((c) => new THREE.Vector3(...c));
          const n = v.clone().sub(u).cross(w.clone().sub(u)).normalize();
          if (!n.lengthSq()) return;
          const tone = tones[Math.floor(hash2(i * 31 + q, k, p.length + Math.round(p[0][0])) * 3)];
          faces.push(...p.map((c) => put(c, [n.x, n.y, n.z], tone, KIND.isle, 0)));
        };
        const [t0, t1, b0, b1] = [spot(rings[q - 1], k), spot(rings[q - 1], k + 1), spot(rings[q], k), spot(rings[q], k + 1)];
        if (q > 1) face([t0, t1, b1]);
        if (q < rings.length - 1) face([t0, b1, b0]);
        else if (q === 1) face([t0, b1, b0]);
      }
    // A few trees as round heads.
    for (let t = 0; t < 3 + r / 14; t++) {
      const [b, w] = [hash2(i, t, 23) * 6.28, 0.62 * Math.sqrt(hash2(i, t, 24))];
      ball(put, faces, 0, [x + Math.cos(b) * r * w * long, up + 0.13 * deep + 2, z + Math.sin(b) * r * w], 3.4 + 3 * hash2(i, t, 25), GREEN[t % 3], KIND.isle, 0);
    }
  }
}

const spheres = [0, 1, 2, 3].map((detail) => () => forGood(`round ${detail}`, () => new THREE.IcosahedronGeometry(1, detail)).getAttribute("position").array);
function ball(put: Put, faces: number[], detail: number, [x, y, z]: readonly [number, number, number], r: number, tone: readonly [number, number, number], kind: number, slot: number): void {
  const p = spheres[detail]();
  for (let i = 0; i < p.length; i += 3) faces.push(put([x + p[i] * r, y + p[i + 1] * r, z + p[i + 2] * r], [p[i], p[i + 1], p[i + 2]], tone, kind, slot));
}

/** A firm cloud of size one: a flat ball whose upper side is made of round heads. All of it stays inside of what throws the ball. */
function layPuff(put: Put, faces: number[], slot: number): void {
  const heads = [[0, 0.1, 0, 0.66], [0.52, 0.02, 0.1, 0.44], [-0.5, 0.04, -0.14, 0.46], [0.2, 0.06, -0.48, 0.42], [-0.16, 0.04, 0.5, 0.42], [0.42, 0, -0.42, 0.34], [-0.46, 0, 0.4, 0.34], [0.7, -0.08, -0.14, 0.27], [-0.72, -0.08, 0.1, 0.25]].map(([x, y, z, r]) => ({ at: new THREE.Vector3(x, y, z), r }));
  const shape = (n: THREE.Vector3): THREE.Vector3 => {
    let far = 0.5;
    for (const { at, r } of heads) {
      const b = n.dot(at);
      const c = b * b - at.lengthSq() + r * r;
      if (c > 0) far = Math.max(far, b + Math.sqrt(c));
    }
    const p = n.clone().multiplyScalar(far);
    // Flat below, like the clouds of a fine day.
    if (p.y < 0) p.y *= 0.55;
    return p;
  };
  const g = new THREE.IcosahedronGeometry(1, 11);
  const p = g.getAttribute("position").array;
  const [n, u, v] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < p.length; i += 3) {
    n.set(p[i], p[i + 1], p[i + 2]);
    const at = shape(n);
    // How the surface lies follows from two places next to it.
    u.set(n.z, 0, -n.x);
    if (u.lengthSq() < 1e-4) u.set(1, 0, 0);
    u.normalize();
    v.crossVectors(n, u);
    const [a, b] = [u, v].map((w) => shape(n.clone().addScaledVector(w, 0.03).normalize()).sub(shape(n.clone().addScaledVector(w, -0.03).normalize())));
    const way = a.cross(b).normalize();
    if (way.dot(n) < 0) way.negate();
    faces.push(put([at.x, at.y, at.z], [way.x, way.y, way.z], [1, 1, 1], KIND.puff, slot));
  }
}

/** Everything in a single list of corners that is the same on every hole. */
function shapes(): THREE.BufferGeometry {
  const [position, normal, tone, kind, faces]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []];
  const put: Put = (at, n, c, what, slot) => {
    position.push(...at);
    normal.push(...n);
    tone.push(...c);
    kind.push(what, slot);
    return kind.length / 2 - 1;
  };
  layClouds(put, faces);
  layIsles(put, faces);
  for (let i = 0; i < PUFFS; i++) layPuff(put, faces, i);
  // Water that falls: `x` goes across from -1 to 1, `y` down from 0 to 1.
  const [across, down] = [6, 22];
  for (let i = 0; i < FALLS; i++) {
    const v = Array.from({ length: down + 1 }, (_, k) => Array.from({ length: across + 1 }, (_, j) => put([(j / across) * 2 - 1, (k / down) ** 1.25, 0], [0, 0, 1], [1, 1, 1], KIND.fall, i)));
    for (let k = 0; k < down; k++) for (let j = 0; j < across; j++) faces.push(v[k][j], v[k + 1][j], v[k + 1][j + 1], v[k][j], v[k + 1][j + 1], v[k][j + 1]);
    // Spray where it comes down. The tone says where each of these drops hangs.
    for (let k = 0; k < 9; k++) ball(put, faces, 1, [0, 0, 0], 1, [(k / 8) * 2 - 1, hash2(k, i, 31), hash2(k, i, 32)], KIND.spray, i);
  }
  for (let k = 0; k < 11; k++) ball(put, faces, 2, [0, 0, 0], 1, [k ? Math.cos(k * 0.628) : 0, k / 11, k ? Math.sin(k * 0.628) : 0], KIND.gone, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("tone", new THREE.Float32BufferAttribute(tone, 3));
  g.setAttribute("kind", new THREE.Float32BufferAttribute(kind, 2));
  g.setIndex(faces);
  return g;
}

const four = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
/**
 * One program for all of it, and nothing can be seen through: a phone paints every place of the picture once. The chip moves
 * everything by itself from a few numbers.
 */
const cloudMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: {
      uTime: breeze, uLevel: { value: 0 }, uSun: { value: SUN },
      uCloud: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uFlat: { value: new THREE.Color() }, uSight: { value: 1e7 },
      /** Place of a cloud and its turn, its size and the seconds since it was hit. */
      uPuffAt: { value: four(PUFFS) }, uPuffSize: { value: four(PUFFS) },
      /** Where water begins to fall and its turn, then half its width, how far it runs on before it falls, and how deep it does. */
      uFallAt: { value: four(FALLS) }, uFallSize: { value: four(FALLS) },
      uGone: { value: new THREE.Vector4(0, 0, 0, CALM) },
    },
    vertexShader: `attribute vec3 tone;
    attribute vec2 kind;
    uniform float uTime, uLevel;
    uniform vec4 uPuffAt[${PUFFS}], uPuffSize[${PUFFS}], uFallAt[${FALLS}], uFallSize[${FALLS}], uGone;
    varying vec3 vTone, vNormal, vAt;
    varying vec3 vKind;
    vec3 turned(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }
    void main() {
      vec3 at = position;
      vec3 n = normal;
      int slot = int(kind.y + 0.5);
      vTone = tone;
      vKind = vec3(kind.x, position.xy);
      if (kind.x < 0.5) {
        // The heads rise and sink slowly, each in its own time.
        at.y += uLevel + 1.3 * sin(uTime * 0.16 + position.x * 0.021) + 1.1 * sin(uTime * 0.13 + position.z * 0.027);
      } else if (kind.x < 1.5) {
      } else if (kind.x < 2.5) {
        vec4 spot = uPuffAt[slot], size = uPuffSize[slot];
        float swing = exp(-3.2 * size.w) * cos(size.w * 13.0) * 0.42;
        vec3 grown = size.xyz * vec3(1.0 + swing * 0.3, 1.0 - swing, 1.0 + swing * 0.3);
        at = spot.xyz + turned(position * grown, spot.w) + vec3(0.0, sin(uTime * 0.7 + float(slot) * 2.0) * 0.25 - swing * size.y * 0.5, 0.0);
        n = normalize(turned(normal / max(grown, vec3(0.01)), spot.w));
        vKind.y = position.y;
      } else if (kind.x < 3.5) {
        vec4 spot = uFallAt[slot], size = uFallSize[slot];
        // Level at first, then the bow of everything that falls.
        float bow = min(1.0, position.y * 4.0);
        float fell = max(0.0, position.y - 0.08) / 0.92;
        float wide = size.x * (1.0 + 0.22 * fell) * (0.94 + 0.06 * sin(position.y * 31.0 + uTime * 2.0));
        at = spot.xyz + turned(vec3(size.y * (bow + 0.5 * sqrt(fell)), -size.z * fell, position.x * wide), spot.w);
        n = turned(normalize(vec3(0.9, 0.35, position.x * 0.5)), spot.w);
        vKind.z = position.y * (size.z + size.y);
        vKind.y = position.x * size.x;
      } else {
        bool drop = kind.x < 4.5;
        vec4 spot = uFallAt[slot], size = uFallSize[slot];
        float age = drop ? uGone.w / ${GONE.toFixed(2)} : fract(uTime * (0.45 + 0.3 * tone.y) + tone.z);
        float r = drop ? (1.3 + 1.7 * tone.y) * sin(3.1416 * clamp(age * (1.25 - 0.25 * tone.y), 0.0, 1.0)) : size.x > 0.0 && size.w > 0.5 ? 0.5 * sin(3.1416 * age) : 0.0;
        vec3 mid = drop
          ? uGone.xyz + vec3(tone.x, 0.0, tone.z) * (1.0 + 3.4 * sqrt(min(age, 1.0))) + vec3(0.0, 0.8 + 2.6 * (1.0 - tone.y) * min(age, 1.0), 0.0)
          : spot.xyz + turned(vec3(size.y * 1.5 + 0.5 * tone.y, 0.1 - size.z + age * 0.7, tone.x * size.x * 1.15), spot.w);
        at = mid + position * r;
      }
      vNormal = n;
      vAt = at;
      gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
    }`,
    // Water is as thin as a sheet, it is seen from both sides.
    side: THREE.DoubleSide,
    fragmentShader: `uniform vec3 uSun, uCloud, uShade, uHorizon, uFlat;
    uniform float uTime, uSight, uLevel;
    varying vec3 vTone, vNormal, vAt;
    varying vec3 vKind;
    void main() {
      vec3 n = normalize(vNormal);
      vec3 way = vAt - cameraPosition;
      float far = length(way);
      float sun = dot(n, uSun);
      float lit = smoothstep(-0.5, 0.95, sun);
      vec3 c;
      if (vKind.x < 0.5) {
        // Deep down between the heads only the light of the sky is left. Their tops stay a little blue: white is what the firm clouds are.
        // Small heads on the large ones, out of a few waves that bend each other. Far away they would only flicker.
        vec2 p = vAt.xz;
        float curl = sin(p.x * 0.11 + 2.2 * sin(p.y * 0.053)) * sin(p.y * 0.13 + 2.0 * sin(p.x * 0.061 + 1.0))
          + 0.6 * sin(p.x * 0.27 - p.y * 0.09 + 2.4 * sin(p.y * 0.14)) * sin(p.y * 0.31 + p.x * 0.07 + 2.0 * sin(p.x * 0.17));
        c = mix(uShade, min(uCloud, vec3(1.0)) * vec3(0.84, 0.9, 0.97), smoothstep(0.1, 0.96, sun) * 0.55 + 0.45 * smoothstep(-24.0, 4.0, vAt.y - uLevel) + curl * 0.085 * (1.0 - smoothstep(180.0, 700.0, far)));
      } else if (vKind.x < 1.5) {
        c = vTone * uFlat * (0.45 + 0.75 * lit);
      } else if (vKind.x < 2.5) {
        // Whiter than all others, with a bright rim that is closed all around.
        float rim = max(1.0 - abs(dot(n, way / far)), 0.95 - 3.6 * abs(vKind.y + 0.05));
        // It has to be seen at night as well, so it shines by itself.
        vec3 white = max(uCloud * 1.02, vec3(0.52, 0.6, 0.78));
        vec3 gold = max(uFlat, vec3(0.95));
        c = mix(max(uShade * 0.96, vec3(0.3, 0.37, 0.56)), white, 0.35 + 0.65 * smoothstep(-0.45, 0.6, sun + vKind.y * 0.5));
        c = mix(c, gold * vec3(1.0, 0.8, 0.34), smoothstep(0.6, 0.72, rim) * 0.9);
        c = mix(c, gold * vec3(1.0, 0.97, 0.86), smoothstep(0.8, 0.9, rim));
      } else if (vKind.x < 3.5) {
        float lane = vKind.y * 2.3;
        float own = fract(sin(floor(lane) * 41.3) * 917.7);
        float run = sin(vKind.z * 0.75 - uTime * (7.5 + 3.0 * own) + own * 30.0) * 0.5 + 0.5;
        float edge = abs(fract(lane) - 0.5) * 2.0;
        c = uFlat * mix(vec3(0.36, 0.7, 0.84), vec3(0.95, 0.99, 1.0), clamp(0.3 + 0.55 * run * (1.0 - edge * 0.6) + 0.25 * own, 0.0, 1.0));
      } else {
        c = mix(uShade, uCloud, 0.45 + 0.55 * lit);
      }
      // The end of the clouds has the colour of the sky behind it, in every weather.
      float haze = max(smoothstep(420.0, 3300.0, far) * (vKind.x > 0.5 && vKind.x < 1.5 ? 0.8 : 1.0), clamp(far / uSight, 0.0, 1.0));
      gl_FragColor = vec4(mix(c, uHorizon, haze), 1.0);
      #include <colorspace_fragment>
    }`,
  });

/** What lies below and around islands in the air: the sea of clouds up to the horizon, islands far away, the firm clouds and the waterfalls. */
export function CloudSea({ world }: { world: HoleWorld }) {
  return world.airy ? <Sea world={world} /> : null;
}

function Sea({ world }: { world: HoleWorld }) {
  const mesh = useMemo(() => {
    const mesh = new THREE.Mesh(forGood("cloudsea", shapes), forGood("cloudsea look", cloudMaterial));
    mesh.name = "cloudsea";
    mesh.frustumCulled = false;
    // Behind the land and before the sky, so that hardly any place is painted twice.
    mesh.renderOrder = 8;
    return mesh;
  }, []);
  const { uniforms: u } = mesh.material;
  useLayoutEffect(() => {
    u.uLevel.value = world.clouds;
    gone.at = -Infinity;
    hit.fill(-Infinity);
    for (let i = 0; i < PUFFS; i++) {
      const c = world.cushions[i];
      u.uPuffAt.value[i].set(c?.x ?? 0, c?.z ?? 0, c ? -c.y : 0, c ? Math.atan2(c.s, c.c) : 0);
      u.uPuffSize.value[i].set(c?.l ?? 0, c?.h ?? 0, c?.w ?? 0, CALM);
    }
    for (let i = 0; i < FALLS; i++) {
      const f = world.falls[i];
      u.uFallAt.value[i].set(f?.x ?? 0, f?.z ?? 0, f ? -f.y : 0, f?.turn ?? 0);
      u.uFallSize.value[i].set(f ? f.w / 2 : 0, f?.lead ?? 0, f?.drop ?? 0, f?.pool ? 1 : 0);
    }
  }, [world, u]);
  useFrame(() => {
    const now = nowSeconds();
    for (let i = 0; i < PUFFS; i++) u.uPuffSize.value[i].w = Math.min(CALM, now - hit[i]);
    u.uGone.value.set(gone.x, gone.z, -gone.y, Math.min(CALM, now - gone.at));
    u.uCloud.value.copy(sky.cloud);
    u.uShade.value.copy(sky.cloud).lerp(sky.middle, 0.7).multiplyScalar(0.82);
    u.uHorizon.value.copy(sky.horizon);
    u.uFlat.value.copy(sky.flat);
    u.uSight.value = sightOf();
  });
  return <primitive object={mesh} />;
}

/**
 * Noise for everything that grows or lies on the ground, worked out once when the game starts. It is a small map of
 * numbers that repeats without a seam, not a picture. The shaders read it at several sizes on top of each other, which
 * costs far less than working out the noise for every pixel, and from far away it fades to an even tone all by itself.
 *
 *   red    soft clouds
 *   green  clumps, each with a tone of its own
 *   blue   fine grain
 *   alpha  short strokes like blades of grass, most of them along the second axis
 */
import * as THREE from "three";
import { clamp, hash2, smoothstep } from "@/game/geom";
import { mapFromShelf } from "./packed";

const N = 256;

/** Hills and hollows between the points of a grid with `cells` of them on each side, the edges fit together. */
function clouds(out: Float32Array, cells: number, strength: number, seed: number): void {
  const way = Float32Array.from({ length: cells * cells }, (_, i) => hash2(i, 1, seed) * Math.PI * 2);
  const [c, s] = [way.map(Math.cos), way.map(Math.sin)];
  const step = cells / N;
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const [x, y] = [i * step, j * step];
      const [u, v] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [x - u, y - v];
      const corner = (a: number, b: number) => {
        const k = ((v + b) % cells) * cells + ((u + a) % cells);
        return c[k] * (fx - a) + s[k] * (fy - b);
      };
      const [kx, ky] = [smoothstep(fx), smoothstep(fy)];
      const [low, high] = [corner(0, 0) + (corner(1, 0) - corner(0, 0)) * kx, corner(0, 1) + (corner(1, 1) - corner(0, 1)) * kx];
      out[j * N + i] += (low + (high - low) * ky) * strength;
    }
}

/** Round clumps that push each other aside, brighter in the middle. */
function clumps(out: Float32Array, cells: number, seed: number): void {
  const px = Float32Array.from({ length: cells * cells }, (_, i) => hash2(i, 2, seed));
  const py = px.map((_, i) => hash2(i, 3, seed));
  const tone = px.map((_, i) => hash2(i, 4, seed));
  const step = cells / N;
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const [x, y] = [i * step, j * step];
      const [u, v] = [Math.floor(x), Math.floor(y)];
      let [near, own] = [9, 0];
      for (let b = v - 1; b <= v + 1; b++)
        for (let a = u - 1; a <= u + 1; a++) {
          const k = ((b + cells) % cells) * cells + ((a + cells) % cells);
          const d = (a + px[k] - x) ** 2 + (b + py[k] - y) ** 2;
          if (d < near) [near, own] = [d, tone[k]];
        }
      out[j * N + i] = own + 0.9 * (1 - Math.min(1, near));
    }
}

/** Strokes laid over each other until nothing of the ground is left. */
function strokes(out: Float32Array, count: number, seed: number): void {
  for (let n = 0; n < count; n++) {
    const [x, y] = [hash2(n, 1, seed) * N, hash2(n, 2, seed) * N];
    const lean = (hash2(n, 3, seed) - 0.5) * 1.1;
    const long = 9 + hash2(n, 4, seed) * 13;
    const wide = 1 + hash2(n, 5, seed) * 0.9;
    const tone = hash2(n, 6, seed);
    const [dx, dy] = [Math.sin(lean), Math.cos(lean)];
    for (let t = 0; t < long; t += 0.7) {
      // Wide at the foot, thin at the tip, and lighter towards it.
      const half = wide * (1 - (t / long) ** 2);
      for (let a = -Math.ceil(half); a <= half; a++) {
        if (Math.abs(a) > half) continue;
        const [i, j] = [Math.round(x + dx * t + dy * a) & (N - 1), Math.round(y + dy * t - dx * a) & (N - 1)];
        out[j * N + i] = tone + 0.5 * (t / long);
      }
    }
  }
}

/** Bytes around 128 with the same spread for every kind of noise, so that the shaders can count with it. */
function level(from: Float32Array, to: Uint8Array, slot: number): void {
  let [sum, square] = [0, 0];
  for (const v of from) sum += v;
  const mean = sum / from.length;
  for (const v of from) square += (v - mean) ** 2;
  const spread = Math.sqrt(square / from.length) || 1;
  for (let i = 0; i < from.length; i++) to[i * 4 + slot] = Math.round(255 * clamp(0.5 + ((from[i] - mean) / spread) * 0.2, 0, 1));
}

/** Works out the four kinds of noise, which takes a tenth of a second. */
export function noises(): Uint8Array<ArrayBuffer> {
  const [soft, clump, fine, blade] = [0, 1, 2, 3].map(() => new Float32Array(N * N));
  for (const [cells, strength] of [[4, 1], [8, 0.55], [16, 0.32], [32, 0.18]]) clouds(soft, cells, strength, 200 + cells);
  clumps(clump, 26, 211);
  for (let i = 0; i < fine.length; i++) fine[i] = hash2(i % N, Math.floor(i / N), 212);
  strokes(blade, 5200, 213);
  const data = new Uint8Array(N * N * 4);
  [soft, clump, fine, blade].forEach((from, slot) => level(from, data, slot));
  return data;
}

let made: THREE.DataTexture | null = null;
/** The one map that all materials share. It is never thrown away, the next hole needs it again. */
export function grain(): THREE.DataTexture {
  if (made) return made;
  made = new THREE.DataTexture(mapFromShelf("noises", noises), N, N, THREE.RGBAFormat);
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.magFilter = THREE.LinearFilter;
  // From one level to the next it has to fade: far grass would get thicker at once, in a line that moves along with the camera.
  made.minFilter = THREE.LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.needsUpdate = true;
  return made;
}

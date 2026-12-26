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
import { hash2 } from "@/game/geom";
import { level, NOISE as N, softClouds, takeClouds } from "@/game/puddles";
import { mapFromShelf } from "./packed";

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

/** Works out the four kinds of noise, which takes a tenth of a second. */
export function noises(): Uint8Array<ArrayBuffer> {
  const [clump, fine, blade] = [1, 2, 3].map(() => new Float32Array(N * N));
  clumps(clump, 26, 211);
  for (let i = 0; i < fine.length; i++) fine[i] = hash2(i % N, Math.floor(i / N), 212);
  strokes(blade, 5200, 213);
  const data = new Uint8Array(N * N * 4);
  [softClouds(), clump, fine, blade].forEach((from, slot) => level(from, data, slot, 4));
  takeClouds(data);
  return data;
}

let made: THREE.DataTexture | null = null;
/** The one map that all materials share. It is never thrown away, the next hole needs it again. */
export function grain(): THREE.DataTexture {
  if (made) return made;
  const map = mapFromShelf("noises", noises);
  takeClouds(map);
  made = new THREE.DataTexture(map, N, N, THREE.RGBAFormat);
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.magFilter = THREE.LinearFilter;
  // From one level to the next it has to fade: far grass would get thicker at once, in a line that moves along with the camera.
  made.minFilter = THREE.LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.needsUpdate = true;
  return made;
}

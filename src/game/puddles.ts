/**
 * Where the puddles are. The ground is painted by a shader (`soaked` in skylight.ts), which finds them in the soft clouds
 * of a noise. The same bytes are worked out here, so a ball meets the water exactly where the player sees it.
 */
import { clamp, hash2, smoothstep } from "./geom.ts";

/** Points of the noise along each side. */
export const NOISE = 256;

/** Hills and hollows between the points of a grid with `cells` of them on each side, the edges fit together. */
function clouds(out: Float32Array, cells: number, strength: number, seed: number): void {
  const way = Float32Array.from({ length: cells * cells }, (_, i) => hash2(i, 1, seed) * Math.PI * 2);
  const [c, s] = [way.map(Math.cos), way.map(Math.sin)];
  const step = cells / NOISE;
  for (let j = 0; j < NOISE; j++)
    for (let i = 0; i < NOISE; i++) {
      const [x, y] = [i * step, j * step];
      const [u, v] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [x - u, y - v];
      const corner = (a: number, b: number) => {
        const k = ((v + b) % cells) * cells + ((u + a) % cells);
        return c[k] * (fx - a) + s[k] * (fy - b);
      };
      const [kx, ky] = [smoothstep(fx), smoothstep(fy)];
      const [low, high] = [corner(0, 0) + (corner(1, 0) - corner(0, 0)) * kx, corner(0, 1) + (corner(1, 1) - corner(0, 1)) * kx];
      out[j * NOISE + i] += (low + (high - low) * ky) * strength;
    }
}

/** Bytes around 128 with the same spread for every kind of noise, so that the shaders can count with it. */
export function level(from: Float32Array, to: Uint8Array, slot = 0, slots = 1): void {
  let [sum, square] = [0, 0];
  for (const v of from) sum += v;
  const mean = sum / from.length;
  for (const v of from) square += (v - mean) ** 2;
  const spread = Math.sqrt(square / from.length) || 1;
  for (let i = 0; i < from.length; i++) to[i * slots + slot] = Math.round(255 * clamp(0.5 + ((from[i] - mean) / spread) * 0.2, 0, 1));
}

/** Soft clouds in several sizes on top of each other, the red channel of grain.ts. */
export function softClouds(): Float32Array {
  const out = new Float32Array(NOISE * NOISE);
  for (const [cells, strength] of [[4, 1], [8, 0.55], [16, 0.32], [32, 0.18]]) clouds(out, cells, strength, 200 + cells);
  return out;
}

/** The clouds as the graphics chip reads them close by, and once more at half the size, from which it reads the puddles. */
let maps: { fine: Uint8Array; half: Uint8Array } | null = null;
function read(): { fine: Uint8Array; half: Uint8Array } {
  if (maps) return maps;
  const fine = new Uint8Array(NOISE * NOISE);
  level(softClouds(), fine);
  return keep(fine);
}
/** Takes over the red channel of a map that grain.ts has at hand, so that it is not worked out twice. */
export function takeClouds(rgba: Uint8Array): void {
  if (!maps) keep(Uint8Array.from({ length: NOISE * NOISE }, (_, i) => rgba[i * 4]));
}
function keep(fine: Uint8Array): { fine: Uint8Array; half: Uint8Array } {
  const n = NOISE / 2;
  const half = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const at = 2 * (j * NOISE + i);
      half[j * n + i] = Math.round((fine[at] + fine[at + 1] + fine[at + NOISE] + fine[at + NOISE + 1]) / 4);
    }
  return (maps = { fine, half });
}

/** One look into such a map: between four of its points, around 0. The map covers `size` metres and repeats. */
function look(map: Uint8Array, x: number, y: number, size: number): number {
  const n = Math.sqrt(map.length);
  const [u, v] = [(x / size) * n - 0.5, (y / size) * n - 0.5];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [fx, fy] = [u - i, v - j];
  const at = (a: number, b: number) => map[((j + b) & (n - 1)) * n + ((i + a) & (n - 1))];
  const [low, high] = [at(0, 0) + (at(1, 0) - at(0, 0)) * fx, at(0, 1) + (at(1, 1) - at(0, 1)) * fx];
  return (low + (high - low) * fy) / 255 - 0.5;
}

/** How far the grass has crept over the edge of a path (below zero) or the gravel into the grass, in the clouds from which the shader takes it. */
export const creepAt = (x: number, y: number): number => look(read().fine, x, y, 6.1);

/** Clouds this thick are a puddle, and as much softer or thicker its edge is, see `soaked`. */
const BRIM = 0.765;
const EDGE = 0.007;

/** Whether water could stand at a place at all. Most places are ruled out by this, before anybody asks what the ground is like. */
export const mayHold = (x: number, y: number): boolean => 0.5 + look(read().half, x + 15, y + 15, 48) + 0.035 > BRIM - EDGE;

/**
 * Share of a puddle at a place, from 0 to 1.
 * @param pools  how much of the water the ground lets stand there, from 0 to 1
 * @param onPath whether it is a path, whose finer pattern is another one
 */
export function puddleOn(x: number, y: number, pools: number, onPath: boolean): number {
  const { fine, half } = read();
  const uneven = onPath ? look(fine, x, y, 6.1) : look(fine, x * 0.8 - y * 0.6, x * 0.6 + y * 0.8, 9.3);
  const n = 0.5 + look(half, x + 15, y + 15, 48) + uneven * 0.07 - (1 - pools) * 0.3;
  return smoothstep((n - BRIM + EDGE) / (2 * EDGE));
}

/** How much the bank of a pond keeps the water off, given the distance to it. The strip there is wider here and narrower there. */
export const bankPools = (x: number, y: number, bank: number): number =>
  bank >= 2.4 ? 1 : smoothstep((bank + look(read().fine, x, y, 73) * 0.45 + look(read().fine, x * 0.8 - y * 0.6, x * 0.6 + y * 0.8, 9.3) * 0.5 - 0.3) / 1.1);

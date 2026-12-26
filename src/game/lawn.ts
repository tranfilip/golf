/**
 * What the picture has to know about the grass of a hole, metre by metre: how high the ground is for blades to stand on,
 * where the grass is tall, how much room there is before a path or a wood begins, and which squares have any blades at all.
 */
import { SHORE_SCALE, TURF_SCALE, type ShoreMap } from "./edges.ts";
import { APRON } from "./surface.ts";
import type { TerrainData } from "./terrain.ts";
import type { HoleWorld } from "./world.ts";

/** Bytes hold metres into the tall grass, 128 is its edge, and metres to the next path, wood or field plus two. */
export const TALL_SCALE = 16;
export const ROOM_SCALE = 32;
/** Side of a square of blades in metres. Tall grass comes in squares twice as wide. */
export const PLOT = 6;
/** What grows in a square. */
export const MOWN = 1;
export const TALL = 2;

export type Lawn = {
  /** Height of the drawn ground for every metre of the shore map, two bytes each: `low` plus so many times `unit`. */
  heights: Uint8Array; low: number; unit: number;
  /** Which grass grows in every square, row by row from the south west corner of that map, `across` of them in a row. */
  plots: Uint8Array; across: number;
};

/** Two bytes for each metre of the shore map: how far into the tall grass it is, and how much room there is for any grass. */
export function grassMap(world: HoleWorld, { w, h, x, y }: ShoreMap): Uint8Array {
  const out = new Uint8Array(w * h * 2);
  const CELL = 8;
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const full = 255 / ROOM_SCALE - 2;
  for (let j = 0; j < h; j += CELL)
    for (let i = 0; i < w; i += CELL) {
      // Whole blocks far from everything need a single look only.
      const lies = world.grassRoom(x + i + CELL / 2, y + j + CELL / 2, full + CELL);
      const flat = lies > full + CELL * 0.71 ? 255 : lies < -2 - CELL * 0.71 ? 0 : -1;
      for (let v = j; v < Math.min(h, j + CELL); v++)
        for (let u = i; u < Math.min(w, i + CELL); u++) {
          const at = (v * w + u) * 2;
          out[at] = byte(128 + world.tallness(x + u, y + v) * TALL_SCALE);
          out[at + 1] = flat >= 0 ? flat : byte((world.grassRoom(x + u, y + v, full) + 2) * ROOM_SCALE);
        }
    }
  return out;
}

/** Goes over the faces of the ground once and notes the height under every metre. */
function heightsOf({ facets: { xy, tri, z }, shore: { w, h, x, y } }: TerrainData): Pick<Lawn, "heights" | "low" | "unit"> {
  const up = new Float32Array(w * h).fill(NaN);
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]];
    const [ax, ay, bx, by, cx, cy] = [xy[2 * a] - x, xy[2 * a + 1] - y, xy[2 * b] - x, xy[2 * b + 1] - y, xy[2 * c] - x, xy[2 * c + 1] - y];
    const [i0, i1] = [Math.max(0, Math.ceil(Math.min(ax, bx, cx))), Math.min(w - 1, Math.floor(Math.max(ax, bx, cx)))];
    const [j0, j1] = [Math.max(0, Math.ceil(Math.min(ay, by, cy))), Math.min(h - 1, Math.floor(Math.max(ay, by, cy)))];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (i0 > i1 || j0 > j1 || !d) continue;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const u = ((by - cy) * (i - cx) + (cx - bx) * (j - cy)) / d;
        const v = ((cy - ay) * (i - cx) + (ax - cx) * (j - cy)) / d;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) up[j * w + i] = u * z[a] + v * z[b] + (1 - u - v) * z[c];
      }
  }
  let [low, high] = [Infinity, -Infinity];
  for (const v of up) if (v === v) [low, high] = [Math.min(low, v), Math.max(high, v)];
  if (low > high) low = high = 0;
  const unit = Math.max(high - low, 1) / 65535;
  const heights = new Uint8Array(w * h * 2);
  for (let i = 0; i < up.length; i++) {
    const v = up[i] === up[i] ? Math.round((up[i] - low) / unit) : 0;
    heights[2 * i] = v >> 8;
    heights[2 * i + 1] = v & 255;
  }
  return { heights, low, unit };
}

/** @param grass comes from `grassMap` */
export function lawnOf(terrain: TerrainData, grass: Uint8Array): Lawn {
  const { shore: { w, h, data }, turf } = terrain;
  const across = Math.ceil(w / PLOT);
  const plots = new Uint8Array(across * Math.ceil(h / PLOT));
  const metres = (byte: number) => (byte - 128) / TURF_SCALE;
  for (let j = 0, i = 0; j < h; j++)
    for (let k = 0; k < w; k++, i++) {
      // Neither under water nor on a path.
      if (grass[2 * i + 1] < 2 * ROOM_SCALE || data[i] > 2 * SHORE_SCALE) continue;
      const lawn = Math.min(metres(turf[4 * i]), metres(turf[4 * i + 1]) - APRON, metres(turf[4 * i + 2]), metres(turf[4 * i + 3]));
      if (lawn < 0) continue;
      const kind = grass[2 * i] > 128 ? TALL | MOWN : MOWN;
      // Between two points of the map it may belong to either square.
      for (const v of [Math.floor((j - 1) / PLOT), Math.floor(j / PLOT)]) for (const u of [Math.floor((k - 1) / PLOT), Math.floor(k / PLOT)]) if (u >= 0 && v >= 0) plots[v * across + u] |= kind;
    }
  return { ...heightsOf(terrain), plots, across };
}

/** Simpler models of the ground for devices that have to save their strength. The farther away from the hole, the simpler. */
import { smoothstep } from "./geom.ts";
import type { TerrainData } from "./terrain.ts";
import type { HoleWorld } from "./world.ts";

/**
 * How far the ground may move up or down in each of the two simpler models, in metres: next to the line of the hole,
 * where balls and shoes would sink in, behind the trees, and in the hills on the horizon. `tone` is the largest change
 * of a colour.
 */
const LOOSE = [
  { line: 0.008, trees: 0.12, hills: 2.5, tone: 0.07 },
  { line: 0.016, trees: 0.25, hills: 6, tone: 0.14 },
] as const;
/** Metres from the line at which the trees and the hills begin. In between one runs into the other. */
const TREES = { from: 45, to: 100 };
const HILLS = { from: 170, to: 900 };
/** Side of the squares in which paths are looked for. The ground below them stays as it is, they lie right on top of it. */
const SQUARE = 4;
/** Thinner triangles than this would show as streaks: twice the area by the square of the longest side. */
const THIN = 0.06;
/** Times that all of it is gone through. */
const ROUNDS = 6;

/** Corners of the ground that have to stay: those of the green, those below a path and those next to a bank. */
function fixed(world: HoleWorld, { land, ribbons }: Pick<TerrainData, "land" | "ribbons">, off: Float32Array): Uint8Array {
  const { position: p, index } = land;
  const stay = Uint8Array.from(off, (d, v) => (d < 60 && world.distanceTo("green", p[v * 3], -p[v * 3 + 2]) < 2 ? 1 : 0));
  const key = (i: number, j: number) => (i + 32768) * 65536 + j + 32768;
  const paved = new Set<number>();
  for (let v = 0; v < ribbons.position.length; v += 3) paved.add(key(Math.floor(ribbons.position[v] / SQUARE), Math.floor(ribbons.position[v + 2] / SQUARE)));
  const sides = new Map<number, number>();
  const n = p.length / 3;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const side = Math.min(u, v) * n + Math.max(u, v);
      sides.set(side, (sides.get(side) ?? 0) + 1);
    }
    if (off[a] > HILLS.from + 60 || (stay[a] && stay[b] && stay[c])) continue;
    const [i0, i1] = [Math.min(p[a * 3], p[b * 3], p[c * 3]), Math.max(p[a * 3], p[b * 3], p[c * 3])].map((x) => Math.floor(x / SQUARE));
    const [j0, j1] = [Math.min(p[a * 3 + 2], p[b * 3 + 2], p[c * 3 + 2]), Math.max(p[a * 3 + 2], p[b * 3 + 2], p[c * 3 + 2])].map((z) => Math.floor(z / SQUARE));
    let below = false;
    for (let i = i0; i <= i1 && !below; i++) for (let j = j0; j <= j1 && !below; j++) below = paved.has(key(i, j));
    if (below) stay[a] = stay[b] = stay[c] = 1;
  }
  // A side with one face only is a bank or the end of the world.
  const edge = new Uint8Array(n);
  for (const [side, faces] of sides) if (faces === 1) edge[Math.floor(side / n)] = edge[side % n] = 1;
  // The water lies on all faces that touch a bank, they must not move below it.
  for (let t = 0; t < index.length; t += 3) if (edge[index[t]] || edge[index[t + 1]] || edge[index[t + 2]]) stay[index[t]] = stay[index[t + 1]] = stay[index[t + 2]] = 1;
  return stay;
}

/**
 * Takes out corner after corner where the ground hardly changes without them: every face around such a corner is pulled
 * over to one of its neighbours. What comes back are the faces that are left, on the same corners as before.
 */
function thinned({ position: p, color }: TerrainData["land"], index: Uint32Array, stay: Uint8Array, slack: Float32Array, tone: number): Uint32Array {
  const n = p.length / 3;
  const tri = Uint32Array.from(index);
  const around: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < tri.length; i++) around[tri[i]].push(Math.floor(i / 3) * 3);
  const dead = new Uint8Array(tri.length);
  /** By how much the ground has moved already where corners have been taken out. */
  const moved = new Float32Array(n);
  const neighbours = (v: number): number[] => {
    const all: number[] = [];
    for (const t of around[v]) for (let k = t; k < t + 3; k++) if (tri[k] !== v && !all.includes(tri[k])) all.push(tri[k]);
    return all;
  };
  /** How far the ground moves when `v` goes over to `u`, Infinity where that cannot be done or would be more than `most`. */
  const change = (v: number, u: number, most: number): number => {
    const x = p[v * 3];
    const z = p[v * 3 + 2];
    let off = Infinity;
    for (const t of around[v]) {
      let [a, b, d] = [tri[t], tri[t + 1], tri[t + 2]];
      if (a === u || b === u || d === u) continue;
      if (a === v) a = u;
      else if (b === v) b = u;
      else d = u;
      const ax = p[a * 3];
      const az = p[a * 3 + 2];
      const bx = p[b * 3] - ax;
      const bz = p[b * 3 + 2] - az;
      const dx = p[d * 3] - ax;
      const dz = p[d * 3 + 2] - az;
      // Seen from above all faces turn the same way.
      const area = bz * dx - bx * dz;
      if (area < THIN * Math.max(bx * bx + bz * bz, dx * dx + dz * dz, (dx - bx) ** 2 + (dz - bz) ** 2)) return Infinity;
      const f = (dx * (z - az) - dz * (x - ax)) / area;
      const g = (bz * (x - ax) - bx * (z - az)) / area;
      if (f < -1e-6 || g < -1e-6 || f + g > 1 + 1e-6) continue;
      const e = 1 - f - g;
      off = Math.min(off, Math.abs(p[a * 3 + 1] * e + p[b * 3 + 1] * f + p[d * 3 + 1] * g - p[v * 3 + 1]));
      if (off >= most) return Infinity;
      for (let k = 0; k < 3; k++) if (Math.abs(color[a * 3 + k] * e + color[b * 3 + k] * f + color[d * 3 + k] * g - color[v * 3 + k]) > tone) return Infinity;
    }
    return off;
  };
  /** Corners worth a look: all of them at first, later those around which something has changed. */
  let look = Array.from({ length: n }, (_, v) => v).filter((v) => !stay[v] && around[v].length);
  for (let round = 0; round < ROUNDS && look.length; round++) {
    const next = new Set<number>();
    for (const v of look) {
      if (!around[v].length) continue;
      const near = neighbours(v);
      let best = slack[v] - moved[v];
      let to = -1;
      for (const u of near) {
        const off = change(v, u, best);
        if (off >= best) continue;
        // Both must have two neighbours in common, or the ground would be folded.
        let shared = 0;
        for (const w of neighbours(u)) if (near.includes(w)) shared++;
        if (shared === 2) [best, to] = [off, u];
      }
      if (to < 0) continue;
      for (const w of near) {
        moved[w] = Math.max(moved[w], moved[v] + best);
        if (!stay[w]) next.add(w);
      }
      for (const t of around[v]) {
        const all = [tri[t], tri[t + 1], tri[t + 2]];
        if (all.includes(to)) {
          dead[t] = 1;
          for (const w of all) if (w !== v) around[w] = around[w].filter((s) => s !== t);
        } else {
          tri[t + all.indexOf(v)] = to;
          around[to].push(t);
        }
      }
      around[v] = [];
    }
    look = [...next];
  }
  return tri.filter((_, i) => !dead[i - (i % 3)]);
}

/** Faces of the ground for the lower levels of detail, on the corners it has anyway. */
export function coarser(world: HoleWorld, terrain: Pick<TerrainData, "land" | "ribbons">): Uint32Array[] {
  const { position: p } = terrain.land;
  const off = Float32Array.from({ length: p.length / 3 }, (_, v) => world.lineDistance(p[v * 3], -p[v * 3 + 2]));
  const stay = fixed(world, terrain, off);
  let faces = terrain.land.index;
  // The simplest one is made from the one before it.
  return LOOSE.map(({ line, trees, hills, tone }) => {
    const slack = off.map((d) => line + (trees - line) * smoothstep((d - TREES.from) / (TREES.to - TREES.from)) + (hills - trees) * smoothstep((d - HILLS.from) / (HILLS.to - HILLS.from)));
    return (faces = thinned(terrain.land, faces, stay, slack, tone));
  });
}

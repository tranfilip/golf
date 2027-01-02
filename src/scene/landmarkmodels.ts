/**
 * Models of the large things on the courses that the game has made up: rocks, castles, vineyards, mines. They are made
 * the same way as everything in models.ts. Each fills the room that game/landmarks.ts gives it, looks along +x and
 * reaches a little into the ground, because the ground is hardly ever level.
 */
import * as THREE from "three";
import type { Landmark } from "@/game/course/types";
import { clamp, lerp, smoothstep } from "@/game/geom";
import { CLEFT, GATE } from "@/game/landmarks";
import { C, mix, rgb, shade, type RGB } from "@/game/palette";
import type { Finish } from "./finish";
import { blob, build, chunk, dice, lumpy, moulded, outline, pillow, pipe, plate, soften, spun, tube, turned, type Part, type XYZ } from "./shapes";

const HALF = Math.PI / 2;
const both = (f: (s: number) => Part[]): Part[] => [1, -1].flatMap(f);
/** So deep all of them reach into the ground. */
const ROOT = 1.6;
/** How much of a model is worth building: 2 next to the hole, 1 further away, 0 on the horizon. */
export type Detail = 0 | 1 | 2;

// ---- towers of sandstone -------------------------------------------------------

const SAND = ["#e9cd9c", "#dcb67f", "#cf9f66", "#e2c08a", "#c58d58"].map(rgb);
const MOSS = rgb("#87ab52");
const GREY = rgb("#a79f8c");

/** Tower of rock from layers of different hardness: the soft ones have been worn away, the hard ones stick out. */
function crag(l: number, w: number, h: number, seed: number, detail: Detail): THREE.BufferGeometry {
  const sides = [7, 10, 15][detail];
  const layers = Math.max(2, Math.round(h / 5.2 + dice(seed) * 1.4) - (detail ? 0 : 1));
  const rings: XYZ[][] = [];
  const cracks = [0, 1, 2].map((i) => Math.floor(dice(seed + i * 3.1) * sides));
  const wall = Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    const r = ((Math.abs(Math.cos(a)) / (l / 2)) ** 2.6 + (Math.abs(Math.sin(a)) / (w / 2)) ** 2.6) ** (-1 / 2.6);
    return r * (cracks.includes(i) ? 0.84 : 0.92 + 0.07 * dice(seed * 3 + i));
  });
  const ring = (y: number, wide: number, dx: number, dz: number, tilt = 0) =>
    rings.push(wall.map((r, i) => {
      const a = (i / sides) * Math.PI * 2;
      const q = r * wide * (0.97 + 0.03 * dice(seed + i * 1.7 + y));
      return [Math.cos(a) * q + dx, y + tilt * Math.cos(a - seed) * h * 0.03, Math.sin(a) * q + dz];
    }));
  ring(-ROOT, 1.02, 0, 0);
  for (let k = 0; k < layers; k++) {
    const [low, high] = [k / layers, (k + 1) / layers];
    const thin = 1 - 0.24 * low * low - 0.05 * dice(seed + k * 5.7) * Math.min(1, k);
    const [dx, dz] = k ? [(dice(seed + k) - 0.5) * l * 0.05, (dice(seed + k + 9) - 0.5) * w * 0.05] : [0, 0];
    if (k) ring(h * (low + 0.012), thin * 0.85, dx, dz);
    if (k || detail) ring(h * lerp(low, high, 0.28), thin * 0.99, dx, dz);
    if (detail === 2) ring(h * lerp(low, high, 0.66), thin, dx, dz);
    ring(h * lerp(low, high, 0.93), thin * 0.93, dx, dz, k === layers - 1 ? 1 : 0);
  }
  const top = rings.at(-1)!;
  const middle = top.reduce((s, p): XYZ => [s[0] + p[0] / sides, 0, s[2] + p[2] / sides], [0, 0, 0]);
  rings.push(top.map(([x, , z]): XYZ => [lerp(middle[0], x, 0.62), h * 0.99, lerp(middle[2], z, 0.62)]));
  const pos: number[] = [];
  for (let k = 0; k < rings.length - 1; k++)
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      pos.push(...rings[k][i], ...rings[k + 1][i], ...rings[k + 1][j], ...rings[k][i], ...rings[k + 1][j], ...rings[k][j]);
    }
  const lid = rings.at(-1)!;
  for (let i = 0; i < sides; i++) pos.push(middle[0], h, middle[2], ...lid[(i + 1) % sides], ...lid[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  soften(g, 0.95);
  g.userData.ready = true;
  return g;
}

function rock({ l, w, h, seed }: Landmark, detail: Detail): Part[] {
  const wild = dice(seed + 0.5);
  const tone = ([x, y, z]: XYZ, [, up]: XYZ): RGB => {
    // Layers run level through the whole rock, each with a tone of its own.
    const at = (y / 1.9 + 0.35 * Math.sin(x * 0.5 + z * 0.3 + seed) + wild * 5) % 5;
    const i = Math.floor((at + 5) % 5);
    let c = mix(SAND[i], SAND[(i + 1) % 5], smoothstep(((at + 5) % 1) * 1.6 - 0.3));
    c = mix(c, GREY, 0.42 * smoothstep(y / h - 0.45) + 0.12 * wild);
    // Damp and green at the foot, moss and heather on the top.
    c = mix(c, MOSS, clamp(0.34 * (1 - smoothstep(y / 2.6)) + 0.8 * smoothstep((up - 0.5) / 0.4), 0, 0.85));
    return shade(c, 0.93 + 0.12 * dice(i + seed));
  };
  const parts: Part[] = [{ geo: crag(l, w, h, seed, detail), color: C.stone[1], finish: "stone", shade: tone }];
  // Small trees hold on to some of them.
  if (detail && wild > 0.45)
    for (let i = 0; i < (wild > 0.8 ? 2 : 1); i++) {
      const at: XYZ = [(dice(seed + i * 2) - 0.5) * l * 0.36, h * 0.97, (dice(seed + i * 2 + 1) - 0.5) * w * 0.36];
      const s = 1.6 + dice(seed + i + 4) * 1.5;
      parts.push(
        { geo: spun([[0.08 * s, 0], [0.05 * s, 0.6 * s]], 5), color: C.bark, finish: "plain", at },
        ...[[0.42, 0.62, 0.9], [0.95, 0.44, 0.8]].map(([y, r, tall], k): Part =>
          ({ geo: spun([[0, -0.08], [r, 0], [r * 0.62, tall * 0.4], [0, tall]], 7), color: [C.pine[0], C.pine[1], C.pine[2]], finish: "leaf", at: [at[0], at[1] + y * s, at[2]], turn: [0, k, 0.05], scale: s })),
      );
    }
  return parts;
}

// ---- the ruin of a castle -------------------------------------------------------

const WALL = ["#cbbd9f", "#b8a98b", "#dccfb3", "#a99b80", "#c4b494"] as const;
const wallAt = (n: number) => WALL[Math.floor(dice(n * 1.3 + 2) * WALL.length)];
/** Stones in the shade near the ground and pale where the sun has bleached them, green where nobody sweeps. */
const weathered = (h: number, seed: number) => ([x, y, z]: XYZ, [, up]: XYZ): RGB => {
  const row = Math.floor(y / 0.62);
  const own = dice(row * 7.3 + Math.floor((x + z + (row % 2) * 0.6) / 1.3) * 3.1 + seed);
  let c = mix(rgb(WALL[1]), rgb(WALL[2]), 0.25 + 0.5 * own);
  c = mix(c, rgb(WALL[3]), 0.35 * (1 - smoothstep(y / 2.2)));
  return mix(c, MOSS, clamp(0.5 * smoothstep((up - 0.6) / 0.3) * dice(seed + 1.9) + 0.22 * (1 - smoothstep(y / 1.1)) + (y > h ? 0 : 0), 0, 0.6));
};
/** Stones that stick out of a wall between two corners, on the side that looks along `turn`. */
function studs(count: number, wide: number, from: number, to: number, deep: number, turn: number, seed: number): Part[] {
  return Array.from({ length: count }, (_, i): Part => {
    const s = (dice(seed + i * 2.3) - 0.5) * wide;
    const y = lerp(from, to, dice(seed + i * 3.7 + 1));
    return { geo: chunk(0.55 + 0.6 * dice(seed + i), 0.34 + 0.16 * dice(seed + i + 3), 0.2, 0.07), color: wallAt(seed + i), finish: "stone", at: [Math.cos(turn) * s + Math.sin(turn) * deep, y, -Math.sin(turn) * s + Math.cos(turn) * deep], turn: [0, turn, 0] };
  });
}

function wall({ l, w, h, seed }: Landmark, detail: Detail): Part[] {
  const broken = dice(seed + 0.3) > 0.55;
  const parts: Part[] = [];
  // Courses of a ruin end at different heights.
  const steps = detail ? 4 : 2;
  const body = h - 0.95;
  for (let i = 0; i < steps; i++) {
    const wide = l / steps;
    const low = broken ? dice(seed + i * 3) * 1.5 : 0;
    const tall = body - low + ROOT;
    parts.push({ geo: chunk(wide + 0.12, tall, w * 0.9, 0.08), color: WALL[0], finish: "stone", shade: weathered(h, seed), at: [(i + 0.5) * wide - l / 2, tall / 2 - ROOT, 0] });
    // Merlons, where they still stand.
    if (low < 0.5 && dice(seed + i * 7) > 0.22) parts.push({ geo: chunk(wide * 0.56, 1.05, w * 0.86, 0.1), color: wallAt(seed + i), finish: "stone", at: [(i + 0.5) * wide - l / 2, body - low + 0.42, 0] });
  }
  if (!detail) return parts;
  // A plinth, a walk behind the merlons and a slit for the archers.
  parts.push({ geo: chunk(l, 0.9 + ROOT, w, 0.12), color: WALL[3], finish: "stone", at: [0, 0.45 - ROOT / 2, 0] });
  if (detail === 2) parts.push(...both((s) => studs(7, l * 0.86, 1.2, body - 1.6, w * 0.45, s > 0 ? 0 : Math.PI, seed + s * 11)));
  parts.push(...both((s) => [{ geo: chunk(0.2, 1.15, 0.12, 0.05), color: C.ink, finish: "plain", at: [(dice(seed) - 0.5) * l * 0.4, body * 0.55, s * w * 0.435] }]));
  return parts;
}

function tower({ l, w, h, seed }: Landmark, detail: Detail): Part[] {
  const r = Math.min(l, w) / 2;
  const sides = detail ? 20 : 11;
  const roofed = h > 12 && h < 16;
  const slim = r * 0.88;
  const body = roofed ? h * 0.62 : h - 1.3;
  const tall: [number, number][] = [[r, -ROOT], [r * 0.99, 0.6], [slim, 1.8], [slim * 0.98, body - 1.5], [r * 0.99, body - 0.7], [r * 0.99, body], [r * 0.78, body], [r * 0.76, body - 0.7], [0, body - 0.7]];
  const parts: Part[] = [{ geo: detail ? turned(tall, sides) : spun(tall, sides), color: WALL[0], finish: "stone", shade: weathered(h, seed) }];
  if (roofed)
    // The only roof that is left.
    parts.push(
      { geo: turned([[r * 1.0, body - 0.05], [r * 0.99, body + 0.12], [r * 0.52, lerp(body, h, 0.52)], [0, h]], sides), color: ["#a8452f", "#c95c43", "#e27a55"], finish: "plaster" },
      { geo: blob(1), color: C.yellow, finish: "metal", at: [0, h - 0.12, 0], scale: 0.2 },
    );
  else {
    const count = Math.max(6, Math.round(r * 2.1));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + seed;
      // One side of an old tower has come down.
      if (dice(seed + i * 5.1) < 0.24) continue;
      parts.push({ geo: chunk(0.52, 1.35, Math.min(1.5, r * 0.62), 0.09), color: wallAt(seed + i), finish: "stone", at: [Math.cos(a) * r * 0.86, body + 0.5, Math.sin(a) * r * 0.86], turn: [0, -a, 0] });
    }
  }
  if (!detail) return parts;
  for (let i = 0; i < Math.round(h / 3.4); i++) {
    const a = seed + i * 2.4;
    parts.push({ geo: chunk(0.18, 1.2, 0.3, 0.05), color: C.ink, finish: "plain", at: [Math.cos(a) * slim * 0.965, 2.6 + i * 2.7, Math.sin(a) * slim * 0.965], turn: [0, -a, 0] });
  }
  if (detail === 2)
    for (let i = 0; i < 16; i++) {
      const [a, y] = [dice(seed + i) * 6.28, lerp(2.2, body - 2, dice(seed + i * 1.9 + 3))];
      parts.push({ geo: chunk(0.2, 0.36, 0.7 + dice(i) * 0.4, 0.07), color: wallAt(seed + i * 2), finish: "stone", at: [Math.cos(a) * slim * 0.95, y, Math.sin(a) * slim * 0.95], turn: [0, -a, 0] });
    }
  return parts;
}

/** Ring of stones around an opening with a round or a pointed top. */
function archway(half: number, spring: number, top: number, count: number): XYZ[] {
  return Array.from({ length: count + 1 }, (_, i): XYZ => {
    const a = Math.PI * (i / count);
    return [-Math.cos(a) * half, spring + Math.sin(a) * (top - spring), 0];
  });
}

function gate({ l, w, h, seed }: Landmark, detail: Detail): Part[] {
  const half = GATE.wide / 2 - 0.12;
  const top = h - 1.1;
  const shape = new THREE.Shape();
  shape.moveTo(-l / 2, -ROOT);
  shape.lineTo(-l / 2, top);
  shape.lineTo(l / 2, top);
  shape.lineTo(l / 2, -ROOT);
  shape.lineTo(half, -ROOT);
  const bow = archway(half, 2.5, GATE.high + 0.75, detail ? 12 : 6).reverse();
  for (const [x, y] of bow) shape.lineTo(x, y);
  shape.lineTo(-half, -ROOT);
  shape.closePath();
  const parts: Part[] = [{ geo: plate(shape, w * 0.94, 0.08, 4, 1), color: WALL[0], finish: "stone", shade: weathered(h, seed) }];
  const count = 7;
  for (let i = 0; i < count; i++)
    for (const s of [1, -1]) parts.push({ geo: chunk((l / count) * 0.56, 1.1, 0.5, 0.08), color: wallAt(seed + i), finish: "stone", at: [(i - (count - 1) / 2) * (l / count), top + 0.48, s * (w / 2 - 0.3)] });
  if (!detail) return parts;
  for (const s of [1, -1]) {
    const face = (w / 2) * 0.94;
    // Dressed stones around the arch and the arms of a family that nobody remembers.
    for (const [i, [x, y]] of archway(half + 0.24, 2.5, GATE.high + 1, 11).entries())
      parts.push({ geo: chunk(0.62, 0.66, 0.2, 0.06), color: WALL[i % 2 ? 2 : 0], finish: "stone", at: [x, y, s * face], turn: [0, 0, Math.atan2(y - 2.5, x)] });
    for (const [i, x] of [-1, 1].entries()) for (let k = 0; k < 4; k++) parts.push({ geo: chunk(0.6, 0.56, 0.2, 0.06), color: wallAt(seed + i * 4 + k), finish: "stone", at: [x * (half + 0.3), 0.3 + k * 0.62, s * face] });
    parts.push(
      { geo: plate(outline([[-0.62, 0.75], [0.62, 0.75], [0.6, -0.1], [0, -0.85], [-0.6, -0.1]], 0.2), 0.14, 0.03, 4, 1), color: C.red, finish: "painted", at: [0, top - 1.05, s * (face + 0.05)] },
      { geo: chunk(1.05, 0.24, 0.2, 0.03), color: C.yellow, finish: "painted", at: [0, top - 1.0, s * (face + 0.08)] },
    );
  }
  return parts;
}

/** Walls of a palace without its roof, tall windows and a gable at one end. */
function palace({ l, w, h, seed }: Landmark, detail: Detail): Part[] {
  const thick = 1.1;
  const parts: Part[] = [];
  const windowed = (long: number, tops: [number, number][], windows: number, y0: number, y1: number, half: number) => {
    const s = new THREE.Shape();
    s.moveTo(-long / 2, -ROOT);
    for (const [x, y] of tops) s.lineTo(x * long, y);
    s.lineTo(long / 2, -ROOT);
    s.closePath();
    for (let i = 0; i < windows; i++) {
      const x = ((i + 0.5) / windows - 0.5) * long * 0.9;
      const hole = new THREE.Path();
      hole.moveTo(x - half, y0);
      hole.lineTo(x - half, y1 - half * 1.5);
      hole.quadraticCurveTo(x - half, y1 - half * 0.4, x, y1);
      hole.quadraticCurveTo(x + half, y1 - half * 0.4, x + half, y1 - half * 1.5);
      hole.lineTo(x + half, y0);
      hole.closePath();
      s.holes.push(hole);
    }
    return plate(s, thick, 0.07, detail ? 5 : 2, 1);
  };
  const eaves = h * 0.68;
  const ragged = (n: number, deep: number): [number, number][] => Array.from({ length: n }, (_, i) => [-0.5 + i / (n - 1), eaves - deep * dice(seed + i * 2.7)]);
  const tone = { color: WALL[0], finish: "stone" as Finish, shade: weathered(h, seed) };
  parts.push(
    { geo: windowed(l, ragged(9, 1.2), 5, 2.2, 5.6, 0.75), ...tone, at: [0, 0, w / 2 - thick / 2] },
    { geo: windowed(l, ragged(8, 3.4), 5, 2.2, 5.2, 0.75), ...tone, at: [0, 0, -w / 2 + thick / 2] },
    { geo: windowed(w - thick, [[-0.5, eaves - 0.4], [0, h], [0.5, eaves - 0.4]], 2, 2.2, 5.4, 0.7), ...tone, at: [l / 2 - thick / 2, 0, 0], turn: [0, HALF, 0] },
    { geo: windowed(w - thick, [[-0.5, eaves - 1], [-0.16, eaves + 1.5], [0.1, eaves + 0.3], [0.5, eaves - 1.8]], 1, 0, 3.4, 1.1), ...tone, at: [-l / 2 + thick / 2, 0, 0], turn: [0, HALF, 0] },
  );
  if (detail)
    // Rubble and bushes where the hall used to be.
    for (let i = 0; i < 7; i++) {
      const at: XYZ = [(dice(seed + i) - 0.5) * (l - 5), 0.2, (dice(seed + i * 3) - 0.5) * (w - 4)];
      parts.push(i % 3 ? { geo: chunk(1.1, 0.7, 0.9, 0.12), color: wallAt(seed + i), finish: "stone", at, turn: [0.2, i, 0.1] } : { geo: lumpy(blob(2), 0.08, i), color: C.bush, finish: "leaf", at: [at[0], 0.6, at[2]], scale: 1.1 });
    }
  return parts;
}

// ---- vineyards ---------------------------------------------------------------------

const VINE = [["#5c8f2f", "#83b13c", "#b3cc4f"], ["#6f9630", "#a2b43a", "#d6c84e"], ["#8a8f2c", "#c7a637", "#ecc552"], ["#96702a", "#cf8a36", "#eeb14d"]] as const;
/** Piece of a row: posts, wires, stems and a wall of leaves with grapes in it. */
function vine({ l, w, h, seed }: Landmark, detail: Detail): Part[] {
  // Most of them are still green, a few have turned yellow already.
  const color = VINE[Math.min(3, Math.floor(dice(seed * 0.37) ** 1.7 * 4))];
  if (!detail) return [{ geo: pillow(l * 1.04, h * 0.84, w * 0.84, 0.35, 0.5, 8, 4), color, finish: "leaf", at: [0, h * 0.56, 0] }];
  const parts: Part[] = [{ geo: chunk(0.09, h + 0.5, 0.09, 0.02), color: C.woodDark, at: [-l / 2 + 0.1, h / 2 - 0.25, 0] }];
  const bushes = detail === 2 ? 5 : 3;
  for (let i = 0; i < bushes; i++) {
    const step = l / bushes;
    const x = (i + 0.5) * step - l / 2;
    const own = dice(seed + i * 1.9);
    parts.push({
      geo: lumpy(blob(detail === 2 ? 2 : 1), 0.1, seed + i), color, finish: "leaf",
      at: [x + (own - 0.5) * 0.2, h * 0.6 + (own - 0.5) * 0.1, 0], scale: [step * 0.6, h * 0.36 * (0.92 + 0.12 * own), w * 0.41],
    });
    parts.push({ geo: spun([[0.05, -0.3], [0.035, 0.75]], 5), color: C.barkDark, finish: "plain", at: [x, 0, 0], turn: [0.06, 0, (own - 0.5) * 0.3] });
  }
  if (detail === 2) {
    parts.push(...[0.62, 1.42].map((y): Part => ({ geo: chunk(l, 0.018, 0.018, 0.004), color: C.metalDark, finish: "plain", at: [0, y, 0] })));
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? 1 : -1;
      const x = (dice(seed + i * 4.1) - 0.5) * (l - 0.6);
      parts.push({ geo: pillow(0.15, 0.27, 0.13, 0.9, 0.7, 7, 5), color: seed % 3 ? "#5b3a78" : "#c9cf63", finish: "plain", at: [x, h * 0.44, side * w * 0.38] });
    }
  }
  return parts;
}

/** Wine cellar: a painted front with a round gable, the cellar itself lies under a mound of grass. */
function cellar({ l, w, h, seed }: Landmark, detail: Detail): Part[] {
  const blue = ["#3e6fc4", "#c2553a", "#3f8f7a"][seed % 3];
  const front = l / 2 - 0.42;
  const across = w - 0.5;
  const curve = Array.from({ length: 9 }, (_, i): [number, number] => {
    const a = Math.PI * (i / 8);
    return [-Math.cos(a) * across * 0.5, h * 0.52 + Math.sin(a) * h * 0.42];
  });
  const face = (shape: THREE.Shape, thick: number, round: number) => plate(shape, thick, round, 4, 2).rotateY(HALF);
  const door = Array.from({ length: 9 }, (_, i): [number, number] => {
    const a = Math.PI * (i / 8);
    return [-Math.cos(a) * 0.82, 1.25 + Math.sin(a) * 0.72];
  });
  const parts: Part[] = [
    { geo: face(outline([[-across / 2, -ROOT], ...curve, [across / 2, -ROOT]], 0.12), 0.5, 0.08), color: "#fffaf0", finish: "plaster", at: [front, 0, 0] },
    { geo: chunk(0.56, 0.7 + ROOT, across + 0.06, 0.07), color: blue, finish: "plaster", at: [front, 0.35 - ROOT / 2, 0] },
    { geo: moulded(pillow(l * 1.02, h * 1.62, w * 0.94, 0.75, 0.8, 16, 8), (x, y, z) => [Math.min(x, l / 2 - 0.5), y, z]), color: ["#5b9c43", "#76b94e", "#93cc5c"], finish: "leaf", at: [-0.05, 0.05, 0] },
    { geo: face(outline([[-1.02, -0.2], ...door.map(([x, y]): [number, number] => [x * 1.24, y * 1.08]), [1.02, -0.2]], 0.05), 0.12, 0.03), color: blue, finish: "plaster", at: [front + 0.27, 0, 0] },
    { geo: face(outline([[-0.82, -0.2], ...door, [0.82, -0.2]], 0.04), 0.12, 0.02), color: C.woodMid, finish: "painted", at: [front + 0.32, 0, 0] },
  ];
  if (!detail) return parts;
  parts.push(
    { geo: chunk(0.05, 1.86, 0.05, 0.01), color: C.woodDark, at: [front + 0.4, 0.95, 0] },
    { geo: blob(1), color: C.metalDark, at: [front + 0.42, 0.95, 0.16], scale: 0.05 },
    { geo: chunk(0.44, 1.0, 0.44, 0.06), color: "#fffaf0", finish: "plaster", at: [-l * 0.18, h * 0.9, 0.5] },
    ...both((s) => [
      { geo: tube(0.24, 0.24, 0.14, 14), color: C.ink, finish: "plain", at: [front + 0.22, 1.62, s * 1.62], turn: [0, 0, HALF] },
      { geo: tube(0.32, 0.32, 0.1, 14), color: blue, finish: "plaster", at: [front + 0.215, 1.62, s * 1.62], turn: [0, 0, HALF] },
      // A garland is painted above the door.
      ...[0.3, 0.75, 1.2].map((z, i): Part => ({ geo: blob(1), color: i % 2 ? C.petals[1] : C.petals[4], finish: "plaster", at: [front + 0.24, 2.6 + 0.14 * Math.cos(z * 2.4), s * z], scale: [0.05, 0.12, 0.12] })),
    ]),
    { geo: turned([[0, 0], [0.33, 0], [0.4, 0.28], [0.4, 0.62], [0.33, 0.9], [0, 0.9]], 12), color: C.woodLight, at: [front + 0.32, 0, -across / 2 + 0.55], scale: [0.42, 1, 1] },
  );
  return parts;
}

// ---- the rest ------------------------------------------------------------------------

/** Somebody who waits for a carp. The rod reaches out over the water along +x. */
function angler({ seed }: Landmark): Part[] {
  const coat = ["#4f7a4a", "#a5533c", "#3f6d93", "#8a6d3a"][seed % 4];
  const hat = ["#c9a45c", "#5b6f4a", "#ead9a8"][seed % 3];
  return [
    { geo: chunk(0.42, 0.06, 0.4, 0.02), color: C.teal, finish: "canvas", at: [-0.12, 0.42, 0] },
    ...both((s) => [
      { geo: chunk(0.04, 0.62, 0.04, 0.01), color: C.metal, at: [-0.12, 0.2, s * 0.17], turn: [0, 0, s * 0.42] },
      { geo: pillow(0.5, 0.18, 0.18, 0.8, 0.8, 10, 6), color: "#4a5a6a", finish: "canvas", at: [0.08, 0.53, s * 0.12] },
      { geo: pillow(0.17, 0.52, 0.17, 0.8, 0.8, 10, 6), color: "#4a5a6a", finish: "canvas", at: [0.3, 0.3, s * 0.13] },
      { geo: pillow(0.32, 0.15, 0.16, 0.7, 0.7, 10, 6), color: "#3f7a45", finish: "plastic", at: [0.36, 0.06, s * 0.13] },
      { geo: pillow(0.42, 0.13, 0.13, 0.8, 0.8, 10, 6), color: coat, finish: "canvas", at: [0.1, 0.84, s * 0.2], turn: [0, s * 0.5, -0.32] },
      { geo: blob(1), color: C.skin, finish: "plain", at: [0.31, 0.78, s * 0.07], scale: 0.062 },
    ]),
    { geo: pillow(0.36, 0.62, 0.46, 0.75, 0.75, 14, 8), color: coat, finish: "canvas", at: [-0.12, 0.82, 0], turn: [0, 0, -0.12] },
    { geo: blob(2), color: C.skin, finish: "plain", at: [-0.02, 1.24, 0], scale: [0.15, 0.16, 0.14] },
    { geo: turned([[0.29, 0.0], [0.29, 0.02], [0.16, 0.04], [0.14, 0.15], [0, 0.18]], 14), color: hat, finish: "canvas", at: [-0.03, 1.31, 0], turn: [0, 0, -0.06] },
    { geo: pipe([[0.22, 0.72, -0.05], [1.4, 1.35, -0.16], [2.5, 1.86, -0.24], [3.25, 2.05, -0.3]], 0.014, 10, 5), color: C.woodDark, finish: "plain" },
    { geo: spun([[0.004, -2.6], [0.004, 0]], 4), color: C.white, finish: "plain", at: [3.25, 2.05, -0.3] },
    { geo: blob(1), color: C.red, finish: "plastic", at: [3.25, -0.02, -0.3], scale: [0.05, 0.08, 0.05] },
    { geo: turned([[0, 0], [0.15, 0], [0.18, 0.3], [0.16, 0.3], [0.14, 0.05]], 12), color: C.yellow, at: [-0.28, 0, 0.42] },
  ];
}

/** Winding tower of a mine: a slim lattice with two large wheels on top and two legs that hold it against the pull of the ropes. */
function headframe({ l, w, h }: Landmark, detail: Detail): Part[] {
  const iron = "#9c4a35";
  const pale = "#b9604a";
  const parts: Part[] = [];
  const beam = (a: XYZ, b: XYZ, thick: number, color = iron) => {
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize()), new THREE.Vector3(1, 1, 1));
    parts.push({ geo: chunk(thick, Math.hypot(dx, dy, dz), thick, 0.06), color, finish: "metal", matrix: m });
  };
  const deck = h * 0.8;
  const at = l / 2 - 5;
  const [a, b] = [2.6, 2.4];
  for (const x of [-a, a]) for (const z of [-b, b]) beam([at + x, -ROOT, z], [at + x, deck, z], 0.62);
  const floors = detail === 2 ? 7 : 5;
  for (let i = 0; i < floors; i++) {
    const [y0, y1] = [(i / floors) * deck, ((i + 1) / floors) * deck];
    for (const z of [-b, b]) {
      beam([at - a, y1, z], [at + a, y1, z], 0.34, pale);
      beam([at - a, i % 2 ? y0 : y1, z], [at + a, i % 2 ? y1 : y0, z], 0.24, pale);
    }
    for (const x of [-a, a]) {
      beam([at + x, y1, -b], [at + x, y1, b], 0.34, pale);
      beam([at + x, i % 2 ? y0 : y1, -b], [at + x, i % 2 ? y1 : y0, b], 0.24, pale);
    }
  }
  // Legs towards the engine house.
  for (const s of [1, -1]) {
    const foot: XYZ = [-l / 2 + 1, -ROOT, s * (w / 2 - 1)];
    const top: XYZ = [at - a, deck, s * b];
    beam(foot, top, 0.86);
    for (const k of [0.3, 0.55, 0.78]) beam([lerp(foot[0], top[0], k), lerp(foot[1], top[1], k), lerp(foot[2], top[2], k)], [at - a, deck * k, s * b], 0.26, pale);
  }
  for (const k of [0.34, 0.62, 0.84]) beam([lerp(-l / 2 + 1, at - a, k), deck * k, lerp(w / 2 - 1, b, k)], [lerp(-l / 2 + 1, at - a, k), deck * k, -lerp(w / 2 - 1, b, k)], 0.36, pale);
  // Platform, wheels and a small roof above them.
  parts.push({ geo: chunk(8.2, 0.4, 7, 0.1), color: C.metalDark, at: [at - 0.4, deck + 0.1, 0] });
  const r = h * 0.085;
  for (const s of [1, -1]) {
    const hub: XYZ = [at - 0.4, deck + r + 0.9, s * 1.5];
    parts.push({ geo: new THREE.TorusGeometry(r, 0.24, 6, detail ? 26 : 14), color: C.metalDark, finish: "metal", at: hub }, { geo: tube(0.4, 0.4, 0.7, 10), color: iron, finish: "metal", at: hub, turn: [HALF, 0, 0] });
    for (let i = 0; i < 4; i++) parts.push({ geo: chunk(0.14, r * 2, 0.14, 0.03), color: C.metalDark, at: hub, turn: [0, 0, (i / 4) * Math.PI] });
    for (const x of [-r - 0.5, r + 0.5]) beam([hub[0] + x, deck, s * 2.8], [hub[0] + x * 0.5, h - 0.5, s * 2.8], 0.3, pale);
  }
  parts.push({ geo: chunk(6.6, 0.36, 6.6, 0.12), color: iron, finish: "metal", at: [at - 0.4, h - 0.3, 0] });
  // House over the shaft, in brick.
  parts.push(
    { geo: chunk(9.4, 6.4 + ROOT, 9.4, 0.14), color: "#b35c43", finish: "plaster", at: [at, 3.2 - ROOT / 2, 0] },
    { geo: chunk(9.9, 0.5, 9.9, 0.12), color: C.metalDark, finish: "plaster", at: [at, 6.6, 0] },
    ...both((s) => [-2.8, 0, 2.8].map((x): Part => ({ geo: chunk(1.5, 2.9, 0.12, 0.04), color: C.glass, finish: "plain", at: [at + x, 3.5, s * 4.72] }))),
  );
  return parts;
}

/** Mountain hut from logs under a steep roof full of snow, the gable looks along +x. */
function hut({ l, w, h, seed }: Landmark, detail: Detail): Part[] {
  const wood = ["#7a4a2e", "#8a5636", "#6a4430"][seed % 3];
  const trim = ["#f4f0e6", "#c8402f", "#2f7a5a"][(seed >> 2) % 3];
  const [long, wide, tall] = [l - 1.7, w - 2.2, h * 0.42];
  const peak = h - 0.5;
  const snowy: [string, string, string] = ["#cfe0ec", "#e9f2f9", "#ffffff"];
  const gable = (len: number, half: number, low: number, high: number, thick: number) =>
    plate(outline([[-half, low], [0, high], [half, low], [half, low - thick], [0, high - thick * 1.25], [-half, low - thick]], 0.14), len, 0.08, 3, 2).rotateY(HALF);
  const parts: Part[] = [
    { geo: chunk(long + 0.3, 0.9 + ROOT, wide + 0.3, 0.1), color: C.stone[1], at: [0, 0.45 - ROOT / 2, 0] },
    { geo: plate(outline([[-wide / 2, 0.5], [wide / 2, 0.5], [wide / 2, tall], [0, peak - 0.6], [-wide / 2, tall]], 0.05), long, 0.05, 3, 1).rotateY(HALF), color: wood, finish: "wood" },
    { geo: gable(l - 0.1, w / 2 - 0.15, tall - 0.75, peak, 0.3), color: "#5b3a2a", finish: "painted" },
    { geo: gable(l - 0.3, w / 2 - 0.3, tall - 0.5, h, 0.5), color: snowy, finish: "plain" },
    { geo: chunk(0.9, 1.9, 0.9, 0.08), color: C.stone[0], at: [-long * 0.2, h - 1.15, wide * 0.2] },
    { geo: chunk(1.05, 0.26, 1.05, 0.1), color: snowy, finish: "plain", at: [-long * 0.2, h - 0.12, wide * 0.2] },
  ];
  const front = long / 2;
  const pane = (x: number, y: number, z: number, wide_: number, high: number, side = 0) => {
    const face: XYZ = [0, side || HALF, 0];
    const out = (d: number): XYZ => (side ? [x, y, z + (side === Math.PI ? -d : d)] : [x + d, y, z]);
    parts.push(
      { geo: chunk(wide_ + 0.28, high + 0.28, 0.1, 0.03), color: trim, finish: "painted", at: out(0.02), turn: side ? [0, 0, 0] : face },
      { geo: chunk(wide_, high, 0.1, 0.02), color: "#ffd98a", finish: "plain", at: out(0.06), turn: side ? [0, 0, 0] : face },
      { geo: chunk(0.07, high, 0.1, 0.01), color: trim, finish: "painted", at: out(0.09), turn: side ? [0, 0, 0] : face },
    );
  };
  for (const z of [-2.7, 2.7]) pane(front, 2.1, z, 1.1, 1.15);
  pane(front, tall + 1.35, 0, 1.2, 1.2);
  if (detail) {
    for (const x of [-1.7, 1.7]) for (const s of [1, -1]) pane(x, 2.1, (s * wide) / 2, 1.1, 1.05, s > 0 ? Math.PI * 2 : Math.PI);
    parts.push(
      { geo: chunk(0.14, 2.1, 1.15, 0.03), color: trim, finish: "painted", at: [front + 0.04, 1.55, 0] },
      { geo: chunk(0.7, 0.4 + ROOT, 2, 0.08), color: C.stone[2], at: [front + 0.3, 0.2 - ROOT / 2, 0] },
      // Balcony under the gable.
      { geo: chunk(0.75, 0.14, wide * 0.62, 0.03), color: C.woodMid, at: [front + 0.36, tall + 0.36, 0] },
      { geo: chunk(0.1, 0.12, wide * 0.62, 0.03), color: C.woodLight, at: [front + 0.68, tall + 1.2, 0] },
      ...Array.from({ length: 11 }, (_, i): Part => ({ geo: chunk(0.05, 0.8, 0.12, 0.01), color: C.woodLight, at: [front + 0.68, tall + 0.8, (i / 10 - 0.5) * wide * 0.6] })),
      // Logs for the winter.
      ...Array.from({ length: 12 }, (_, i): Part => ({ geo: tube(0.13, 0.13, 0.7, 7), color: [C.woodLight, C.wood, C.woodMid][i % 3], at: [front + 0.32, 0.5 + Math.floor(i / 4) * 0.25, -wide * 0.36 + (i % 4) * 0.27 + (Math.floor(i / 4) % 2) * 0.13], turn: [0, 0, HALF] })),
    );
  }
  return parts;
}

// ---- what a volcano leaves behind -------------------------------------------------

const BASALT = ["#3f3c40", "#4a464a", "#353338", "#534e50", "#454044"] as const;
/** Lighter where it broke off, a little lichen on some of the heads. */
const HEADS = ["#6b6562", "#77706a", "#5f5a59", "#6f7059"] as const;

/** Columns of cooled lava side by side, each with six sides and a height of its own. */
function basalt({ l, w, h, seed }: Landmark, detail: Detail): Part[] {
  const r = [1.75, 1.12, 0.82][detail];
  const across = Math.max(1, Math.round((l - 2 * r) / (r * 1.5)));
  const deep = Math.max(1, Math.round((w - r * 1.74) / (r * 1.74)));
  const [dx, dz] = [(l - 2 * r) / across, (w - r * 1.74) / (deep + 0.5)];
  const parts: Part[] = [];
  for (let i = 0; i <= across; i++)
    for (let k = 0; k <= deep; k++) {
      const z = -w / 2 + r * 0.87 + (k + (i % 2) / 2) * dz;
      if (z > w / 2 - r * 0.86) continue;
      const x = -l / 2 + r + i * dx;
      // The corners of the block have crumbled away.
      const edge = Math.hypot(Math.max(0, Math.abs(x) - l / 2 + r + 0.9) / 0.9, Math.max(0, Math.abs(z) - w / 2 + r + 0.9) / 0.9);
      if (edge > 1.25) continue;
      const own = dice(seed + i * 3.7 + k * 11.3);
      // Highest in the middle, in steps towards the sides. One of them is as high as the room it has.
      const out = Math.max(Math.abs(x) / (l / 2), Math.abs(z) / (w / 2));
      const first = i === Math.round(across / 2) && k === Math.floor(deep / 2);
      const tall = first ? h : h * clamp(1 - 0.3 * own - 0.24 * out * out, 0.4, 0.98);
      const body = new THREE.CylinderGeometry(r * 1.02, r * 1.02, tall + ROOT, 6, 1).rotateY(HALF);
      const [low, side, head] = [rgb("#2a282c"), rgb(BASALT[Math.floor(own * 97) % BASALT.length]), rgb(HEADS[Math.floor(own * 53) % HEADS.length])];
      parts.push({
        geo: body, color: BASALT[0], finish: "stone", at: [x, (tall - ROOT) / 2, z],
        shade: ([, y], [, up]) => (up > 0.6 ? head : mix(low, side, smoothstep(y / Math.min(4, tall)))),
      });
    }
  return parts;
}

/** Mouth of a vent: a low ring of cinder that glows inside. */
function vent({ w, h, seed }: Landmark, detail: Detail): Part[] {
  const r = w / 2;
  const sides = [7, 11, 16][detail];
  const ring = moulded(spun([[r, -ROOT], [r * 0.99, 0], [r * 0.76, h * 0.62], [r * 0.58, h], [r * 0.44, h * 0.96], [r * 0.34, h * 0.5]], sides), (x, y, z) => {
    const f = y > 0 ? 1 - 0.09 * (1 + Math.sin(Math.atan2(z, x) * 3 + seed)) * clamp(y, 0, 1) : 1;
    return [x * f, y, z * f];
  });
  const [foot, rim, hot] = ["#3a3538", "#7c5a48", "#ff8a2a"].map(rgb);
  return [
    {
      geo: ring, color: C.stone[1], finish: "stone",
      shade: ([x, y, z]) => mix(mix(foot, rim, smoothstep((y / h - 0.45) / 0.5)), hot, smoothstep((r * 0.5 - Math.hypot(x, z)) / (r * 0.16))),
    },
    { geo: spun([[r * 0.42, 0], [0, 0.12]], sides), color: "#ff9a2e", finish: "plain", at: [0, h * 0.5, 0] },
  ];
}

// ---- what stands on islands in the air ----------------------------------------------

const PEAK = ["#a89684", "#8d7b69", "#bda995", "#9a8774", "#7f6e5f"].map(rgb);

/** Two rocks with a cleft between them that water falls out of. It comes down along the front of a lower one, see `falls` in world.ts. */
function spring({ l, w, h, seed }: Landmark, detail: Detail): Part[] {
  const tone = (low: number, wet: boolean) => ([x, y, z]: XYZ, [, up]: XYZ): RGB => {
    const at = (((y / 2.3 + 0.3 * Math.sin(x * 0.4 + z * 0.6 + low)) % 5) + 5) % 5;
    const i = Math.floor(at);
    const c = mix(PEAK[i], PEAK[(i + 1) % 5], smoothstep((at % 1) * 1.7 - 0.35));
    return shade(mix(c, MOSS, clamp(0.9 * smoothstep((up - 0.5) / 0.35) + 0.4 * (1 - smoothstep(y / 3)), 0, 0.9)), wet ? 0.72 : 1);
  };
  const rock = (x: number, z: number, wide: number, deep: number, tall: number, own: number, wet = false): Part =>
    ({ geo: crag(wide, deep, tall, seed + own, detail), color: C.stone[1], finish: "stone", at: [x, 0, z], shade: tone(own, wet) });
  return [
    rock(-l * 0.27, -w * 0.02, l * 0.46, w * 0.96, h, 1), rock(l * 0.29, -w * 0.04, l * 0.42, w * 0.9, h * 0.88, 5),
    rock(-l * 0.38, w * 0.12, l * 0.24, w * 0.7, h * 0.46, 3), rock(l * 0.4, w * 0.1, l * 0.2, w * 0.74, h * 0.56, 8),
    // The cleft is open to the front, its floor lies where the water begins to fall.
    rock(0, -w * 0.06, l * 0.5, w * 0.78, h * CLEFT - 0.25, 9, true), rock(l * 0.02, -w * 0.28, l * 0.56, w * 0.42, h * 0.97, 12),
  ];
}

const nothing = (): Part[] => [];
const MAKERS: Record<Landmark["k"], (m: Landmark, detail: Detail) => Part[]> = { rock, wall, tower, gate, palace, vines: vine, cellar, angler, headframe, hut, basalt, vent, crag: spring, puff: nothing, spill: nothing };
/** Shade of the ground reaches this high. */
const REACH: Record<Landmark["k"], number> = { rock: 3, wall: 2.4, tower: 3, gate: 2.4, palace: 2.4, vines: 0.9, cellar: 1.2, angler: 0.4, headframe: 5, hut: 1.6, basalt: 3, vent: 0.8, crag: 3, puff: 0, spill: 0 };

/** Things of these kinds look alike, so that a few models of a usual size are enough for all of them. */
const USUAL: Partial<Record<Landmark["k"], { looks: number; size(m: Landmark): [l: number, w: number, h: number] }>> = {
  rock: { looks: 5, size: (m) => [10, 8, m.h < 10 ? 8.5 : m.h < 15 ? 12 : m.h < 20 ? 17 : 23] },
  vines: { looks: 14, size: () => [6, 0.9, 1.75] },
  cellar: { looks: 3, size: (m) => [m.l, m.w, m.h] },
  hut: { looks: 9, size: (m) => [m.l, m.w, m.h] },
  angler: { looks: 12, size: (m) => [m.l, m.w, m.h] },
  // The wall of a gorge, and blocks that lie about.
  basalt: { looks: 5, size: (m) => (m.l > m.w * 1.8 ? [14.5, 6, 10.5] : [9, 7, 6.5]) },
  vent: { looks: 3, size: (m) => [m.l, m.w, m.h] },
};

const shelf = new Map<string, THREE.BufferGeometry>();
/** Model of a landmark and how much it has to be stretched along x, y and z to fill its room. */
export function landmarkModel(m: Landmark, detail: Detail): { geo: THREE.BufferGeometry; scale: XYZ } {
  const usual = USUAL[m.k];
  if (!usual) return { geo: build(MAKERS[m.k](m, detail), REACH[m.k]), scale: [1, 1, 1] };
  const [l, w, h] = usual.size(m);
  const seed = m.seed % usual.looks;
  const key = `${m.k}${seed}:${l}:${w}:${h}:${detail}`;
  let geo = shelf.get(key);
  if (!geo) shelf.set(key, (geo = build(MAKERS[m.k]({ ...m, l, w, h, seed }, detail), REACH[m.k])));
  return { geo, scale: [m.l / l, m.h / h, m.w / w] };
}

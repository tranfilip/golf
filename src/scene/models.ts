/**
 * Models of everything that stands on a course. They are cut from the same cloth: thick pieces with cut edges,
 * flat faces, clean colours, wood and stone in two or three tones. The shade near the ground is baked in.
 */
import * as THREE from "three";
import { C } from "@/game/palette";
import { BRIDGE_RAMP } from "@/game/world";
import { blob, boulder, build, chunk, dice, pillow, pipe, plate, rough, slab, tube, turned, type Part, type XYZ } from "./shapes";

const HALF = Math.PI / 2;
const both = (f: (s: number) => Part[]): Part[] => [1, -1].flatMap(f);
const S = C.stone;
const PLANKS = [C.wood, C.woodLight, C.wood, C.woodMid] as const;
const plankOf = (n: number) => PLANKS[Math.floor(dice(n * 1.7 + 5) * 4)];
/** Shade of the ground reaches this high up on furniture. */
const FOOT = 0.45;

/** Trunk with a few sides and a cut edge at the top, bottom at y = 0. */
const log = (r: number, h: number, sides = 7, top = 0.92) => turned([[0, 0], [r, 0], [r * top, h - r * 0.3], [r * top * 0.76, h], [0, h]], sides);
/** Ring around a trunk. */
const band = (r: number, h: number, sides = 7) => turned([[r * 0.9, 0], [r, h * 0.12], [r, h * 0.88], [r * 0.9, h]], sides);

/** Boards side by side along x, each a little different. `across` is how far they reach along z. */
function boards(count: number, from: number, to: number, across: number, y: number, thick: number, seed: number, wild = 1): Part[] {
  const step = (to - from) / count;
  return Array.from({ length: count }, (_, i): Part => {
    const [a, b, c] = [dice(seed + i), dice(seed + i + 50), dice(seed + i + 90)];
    return {
      geo: chunk(step * (0.86 + 0.06 * a), thick, across + (a - 0.4) * 0.22 * wild, 0.026), color: plankOf(seed + i),
      at: [from + (i + 0.5) * step, y + (b - 0.5) * 0.012, (c - 0.5) * 0.14 * wild], turn: [0, (b - 0.5) * 0.05 * wild, (c - 0.5) * 0.018],
    };
  });
}

export const bench = () =>
  build([
    ...[0.21, 0.0, -0.21].map((z, i): Part => ({ geo: chunk(1.96 - i * 0.05, 0.085, 0.185, 0.026), color: PLANKS[i], at: [i * 0.015, 0.47, z] })),
    ...[[0.74, -0.33], [0.98, -0.385]].map(([y, z], i): Part => ({ geo: chunk(1.98 - i * 0.08, 0.19, 0.075, 0.026), color: PLANKS[i + 1], at: [-i * 0.02, y, z], turn: [-0.22, 0, i * 0.012] })),
    ...both((s) => [
      { geo: chunk(0.13, 0.44, 0.15, 0.03, 0.86), color: C.woodDark, at: [s * 0.74, 0.21, 0.2] },
      { geo: chunk(0.13, 1.18, 0.13, 0.03, 0.84), color: C.woodDark, at: [s * 0.74, 0.56, -0.36], turn: [-0.2, 0, 0] },
      { geo: chunk(0.12, 0.09, 0.62, 0.025), color: C.woodDark, at: [s * 0.74, 0.4, -0.06] },
      { geo: chunk(0.11, 0.075, 0.52, 0.025), color: C.woodMid, at: [s * 0.86, 0.72, -0.06] },
      { geo: chunk(0.09, 0.34, 0.09, 0.02), color: C.woodDark, at: [s * 0.86, 0.56, 0.16] },
    ]),
  ], FOOT);

/** Staves in two tones, hoops around them. */
function cask(r: number, h: number, at: XYZ, seed: number, lid = true): Part[] {
  const sides = 11;
  const tone = (m: XYZ) => PLANKS[Math.floor(dice(Math.floor(((Math.atan2(m[0] - at[0], m[2] - at[2]) / 6.283 + 1) * sides) % sides) + seed) * 4)];
  return [
    { geo: turned([[0, 0], [r * 0.82, 0], [r * 0.97, h * 0.3], [r, h * 0.5], [r * 0.97, h * 0.7], [r * 0.84, h], [r * 0.72, h], [r * 0.72, h - 0.07]], sides), color: tone, at },
    ...(lid ? [{ geo: turned([[r * 0.73, h - 0.06], [0, h - 0.06]], sides), color: C.woodMid, at } as Part] : []),
    ...[[0.1, 0.9], [0.72, 1.01]].map(([y, k]): Part => ({ geo: band(r * k * 1.06, h * 0.12, sides), color: C.metalDark, at: [at[0], at[1] + h * y, at[2]] })),
  ];
}

/** Box of boards with a frame. */
function box(size: number, at: XYZ, turn: number, seed: number): Part[] {
  const m = new THREE.Matrix4().makeRotationY(turn).setPosition(...at);
  const part = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, about = 0): Part => ({
    geo, color, matrix: m.clone().multiply(new THREE.Matrix4().makeRotationY(about).setPosition(x, y, z)),
  });
  const h = size / 2;
  return [
    part(chunk(size * 0.9, size * 0.9, size * 0.9, 0.02), C.woodMid, 0, h, 0),
    ...[0, HALF, Math.PI, -HALF].flatMap((a, k) => [0.2, 0.5, 0.8].map((y, i) => part(chunk(size * 0.98, size * 0.24, 0.05, 0.016), plankOf(seed + k * 3 + i), Math.sin(a) * h * 0.92, size * y, Math.cos(a) * h * 0.92, a))),
    ...[-1, 1].flatMap((x) => [-1, 1].map((z) => part(chunk(size * 0.15, size * 1.04, size * 0.15, 0.022), C.woodDark, x * h * 0.93, h, z * h * 0.93))),
    ...[-0.3, 0, 0.3].map((x, i) => part(chunk(size * 0.27, 0.05, size * 0.96, 0.016), plankOf(seed + 20 + i), x * size, size * 0.97, 0)),
  ];
}

export const crate = (kind: 0 | 1 | 2) =>
  build(
    kind === 0
      ? cask(0.36, 0.86, [0, 0, 0], 3)
      : kind === 1
        ? box(0.66, [0, 0, 0], 0.3, 7)
        : [...cask(0.36, 0.86, [0, 0, 0], 5), ...cask(0.28, 0.6, [0.66, 0, 0.3], 9), ...box(0.6, [-0.16, 0, 0.86], 0.5, 12), ...box(0.38, [-0.12, 0.62, 0.84], 1.1, 15)],
    FOOT,
  );

/** Post with an arm and a hanging lamp towards +x. */
export const lantern = () =>
  build([
    { geo: boulder(0.3, 0.16, 6, 4), color: S },
    { geo: log(0.1, 2.75, 7, 0.82), color: C.woodDark },
    { geo: band(0.145, 0.16), color: C.woodMid, at: [0, 0.3, 0] },
    { geo: band(0.13, 0.13), color: C.woodMid, at: [0, 1.86, 0] },
    { geo: chunk(0.86, 0.12, 0.12, 0.03), color: C.woodDark, at: [0.3, 2.56, 0] },
    { geo: chunk(0.09, 0.56, 0.09, 0.022), color: C.woodMid, at: [0.2, 2.34, 0], turn: [0, 0, -0.85] },
    { geo: tube(0.014, 0.014, 0.18, 5), color: C.ink, at: [0.62, 2.42, 0] },
    { geo: turned([[0, 0.12], [0.05, 0.11], [0.17, 0.0], [0.17, -0.035], [0, -0.035]], 6), color: C.ink, at: [0.62, 2.24, 0] },
    { geo: turned([[0, -0.3], [0.1, -0.3], [0.125, -0.24], [0.125, -0.03], [0, -0.03]], 6), color: C.lamp, at: [0.62, 2.24, 0] },
    { geo: turned([[0, -0.36], [0.11, -0.36], [0.14, -0.33], [0.13, -0.29], [0, -0.29]], 6), color: C.ink, at: [0.62, 2.24, 0] },
  ], FOOT);

export const bin = () =>
  build([
    ...cask(0.33, 0.78, [0, 0, 0], 21, false),
    { geo: turned([[0.25, 0.7], [0, 0.7]], 11), color: C.ink },
    { geo: turned([[0.2, 0.86], [0.34, 0.8], [0.37, 0.84], [0.35, 0.92], [0.22, 1.02], [0.17, 1.02], [0.17, 0.9]], 11), color: C.teal },
    { geo: turned([[0.18, 0.93], [0, 0.93]], 11), color: C.ink },
  ], FOOT);

/** Ball washer: a round tank on a post, a crank that turns the brushes and a towel on a ring. */
export const washer = () =>
  build([
    { geo: boulder(0.26, 0.1, 7, 2), color: S },
    { geo: log(0.075, 0.86), color: C.woodDark },
    { geo: turned([[0, 0.78], [0.13, 0.78], [0.19, 0.86], [0.19, 1.14], [0.16, 1.17], [0, 1.17]], 10), color: C.red },
    { geo: band(0.202, 0.07, 10), color: C.white, at: [0, 0.87, 0] },
    { geo: turned([[0, 1.15], [0.21, 1.15], [0.215, 1.2], [0.15, 1.28], [0.07, 1.31], [0, 1.31]], 10), color: C.white },
    { geo: blob(1), color: C.yellow, at: [0, 1.35, 0], scale: 0.06 },
    { geo: turned([[0.075, 0], [0.065, 0.02], [0, 0.022]], 8), color: C.yellow, at: [0, 1.04, 0.185], turn: [HALF, 0, 0] },
    { geo: tube(0.03, 0.03, 0.1, 7), color: C.metalDark, at: [0.23, 1.04, 0], turn: [0, 0, HALF] },
    { geo: chunk(0.035, 0.2, 0.035, 0.01), color: C.metal, at: [0.275, 1.11, 0.03], turn: [0.35, 0, 0] },
    { geo: tube(0.032, 0.032, 0.11, 7), color: C.yellow, at: [0.33, 1.2, 0.062], turn: [0, 0, HALF] },
    { geo: chunk(0.2, 0.045, 0.045, 0.012), color: C.woodDark, at: [-0.26, 1.06, 0] },
    { geo: chunk(0.27, 0.4, 0.05, 0.018, 0.84), color: C.white, at: [-0.33, 0.86, 0.02], turn: [0, 0, 0.03] },
    { geo: chunk(0.275, 0.07, 0.058, 0.014), color: C.teal, at: [-0.33, 0.73, 0.02], turn: [0, 0, 0.03] },
  ], FOOT);

export const teeMarker = () =>
  build([
    { geo: blob(1), color: ["#e9a31a", C.yellow, "#ffd75a"], at: [0, 0.15, 0], scale: [0.16, 0.15, 0.16] },
    { geo: band(0.162, 0.045, 10), color: C.white, at: [0, 0.128, 0] },
    { geo: turned([[0, 0], [0.09, 0], [0.07, 0.04], [0, 0.04]], 8), color: C.ink },
  ]);

export const rake = () =>
  build([
    { geo: tube(0.026, 0.026, 1.72, 6), color: C.wood, at: [-0.02, 0.09, 0], turn: [0, 0, HALF + 0.03] },
    { geo: tube(0.034, 0.034, 0.22, 6), color: C.ink, at: [-0.8, 0.067, 0], turn: [0, 0, HALF + 0.03] },
    { geo: chunk(0.08, 0.06, 0.66, 0.02), color: C.red, at: [0.86, 0.085, 0] },
    ...Array.from({ length: 7 }, (_, i): Part => ({ geo: tube(0.015, 0.008, 0.08, 5), color: C.red, at: [0.86, 0.035, (i - 3) * 0.092] })),
  ]);

export const stake = (color: string) =>
  build([{ geo: log(0.07, 0.92, 6), color }, { geo: band(0.077, 0.1, 6), color: color === C.white ? C.red : C.white, at: [0, 0.66, 0] }], FOOT);

/** Outline of a board with round corners, around the origin. */
export function rounded(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const [a, b] = [w / 2, h / 2];
  s.moveTo(-a + r, -b);
  s.lineTo(a - r, -b);
  s.absarc(a - r, -b + r, r, -HALF, 0, false);
  s.lineTo(a, b - r);
  s.absarc(a - r, b - r, r, 0, HALF, false);
  s.lineTo(-a + r, b);
  s.absarc(-a + r, b - r, r, HALF, Math.PI, false);
  s.lineTo(-a, -b + r);
  s.absarc(-a + r, -b + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Place and size of the painted face of the sign, see signface.ts for what is on it. */
export const SIGN = { w: 1.38, h: 0.86, y: 1.17, z: 0.0755 };

/** Wooden board between two posts under a little roof, looks to +z. */
export const holeSign = () =>
  build([
    ...both((s) => [
      { geo: log(0.09, 2.02, 7, 0.88), color: C.woodDark, at: [s * 0.84, -0.1, -0.04], turn: [0, 0, s * 0.02] },
      { geo: band(0.125, 0.12), color: C.woodMid, at: [s * 0.84, 0.34, -0.04] },
      { geo: boulder(0.23, 0.17, 6, 3 + s), color: S, at: [s * 0.84, -0.03, -0.02] },
    ]),
    { geo: plate(rounded(1.54, 1.02, 0.09), 0.09, 0.024, 1, 1), color: C.wood, at: [0, SIGN.y, 0.024] },
    // Roof of three boards on each side.
    ...both((s) =>
      [0, 1, 2].map((i): Part => ({
        geo: chunk(2.12 - (i % 2) * 0.09, 0.055, 0.2, 0.02), color: i === 1 ? C.teal : C.tealDark,
        at: [(i - 1) * 0.02, 1.98 - i * 0.085, -0.02 + s * (0.08 + i * 0.155)], turn: [s * 0.5, 0, (i - 1) * 0.008],
      }))),
    { geo: chunk(2.18, 0.08, 0.13, 0.026), color: C.white, at: [0, 2.03, -0.02] },
  ], FOOT);

const POST: Record<number, string> = { 50: C.yellow, 100: C.red, 150: C.white };
export const distancePost = (metres: number) =>
  build([
    { geo: boulder(0.24, 0.13, 6, metres), color: S },
    { geo: log(0.115, 1.05, 7), color: C.white },
    { geo: band(0.128, 0.26), color: POST[metres] === C.white ? C.ink : (POST[metres] ?? C.teal), at: [0, 0.62, 0] },
    { geo: band(0.122, 0.05), color: C.ink, at: [0, 0.5, 0] },
  ], FOOT);

export const stone = (kind: 0 | 1) =>
  kind === 0
    ? build([
        { geo: boulder(0.72, 0.62, 7, 3), color: S },
        { geo: boulder(0.36, 0.3, 6, 5), color: S, at: [0.78, 0, 0.3] },
        { geo: boulder(0.2, 0.17, 5, 6), color: S, at: [0.42, 0, 0.72] },
      ], 0.5)
    : build([
        { geo: boulder(0.5, 0.36, 6, 8), color: S },
        { geo: boulder(0.27, 0.2, 5, 9), color: S, at: [-0.58, 0, 0.27] },
        { geo: boulder(0.2, 0.15, 5, 10), color: S, at: [0.4, 0, -0.46] },
      ], 0.4);

/** Slabs of stone that lie half in the water, the surface is at y = 0. */
export const bankSlab = () =>
  build([
    { geo: boulder(1.1, 1.5, 6, 31, 0.1), color: S, at: [0, -1.05, 0], turn: [0.06, 0, -0.08] },
    { geo: boulder(0.72, 1.2, 6, 34, 0.12), color: S, at: [1.15, -0.95, 0.62], turn: [-0.1, 0, 0.05] },
    { geo: boulder(0.42, 0.9, 5, 37, 0.14), color: S, at: [-0.98, -0.72, 0.7] },
  ]);

/** How far each of them reaches up from the bottom at its usual size. */
export const SUNKEN_HEIGHT = [0.7, 0.3, 1.25, 0.85] as const;
const BED = ["#7fa79c", "#9cc4b4", "#c8e6d2"] as const;
/** What lies on the bottom: a slab, pebbles, weed, a clump of water flowers. */
export function sunken(kind: 0 | 1 | 2 | 3): THREE.BufferGeometry {
  if (kind === 0)
    return build([
      { geo: boulder(1.3, 0.75, 6, 51, 0.12), color: BED, at: [0, -0.2, 0], turn: [0.1, 0, 0.12] },
      { geo: boulder(0.8, 0.5, 6, 53, 0.14), color: BED, at: [1.55, -0.14, 0.5] },
    ]);
  if (kind === 1)
    return build([
      { geo: boulder(0.36, 0.26, 6, 61), color: BED },
      { geo: boulder(0.24, 0.18, 5, 63), color: BED, at: [0.5, 0, 0.16] },
      { geo: boulder(0.17, 0.13, 5, 65), color: BED, at: [-0.14, 0, 0.46] },
    ]);
  const leaves = (n: number, h: number, w: number, lean: number, colors: readonly string[]): Part[] =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 6.283 + dice(i) * 0.6;
      return { geo: chunk(w, h * (0.75 + 0.5 * dice(i + 9)), 0.035, 0.014, 0.35).translate(0, h / 2, 0), color: colors[i % colors.length], at: [Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12], turn: [Math.sin(a) * lean, a, -Math.cos(a) * lean] };
    });
  return kind === 2
    ? build(leaves(7, 1.0, 0.13, 0.34, C.weed))
    : build([
        ...leaves(5, 0.4, 0.2, 0.8, C.weed),
        ...[0, 1, 2, 3, 4].map((i): Part => ({ geo: blob(0), color: C.coral[i % 3], at: [Math.cos(i * 1.3) * 0.3 * (i ? 1 : 0), 0.42 + dice(i) * 0.24, Math.sin(i * 1.3) * 0.3 * (i ? 1 : 0)], scale: 0.13 + dice(i + 4) * 0.07 })),
      ]);
}

/** Torn rim of foam around whatever stands in the water. Flat, a hand's breadth above the surface. */
export function foam(r: number, seed: number, long = 1): THREE.BufferGeometry {
  const n = 11;
  const at = (i: number) => {
    const a = (i / n) * 6.283;
    const q = r * (0.86 + 0.4 * dice(seed * 7 + (i % n)));
    return [Math.cos(a) * q * long, 0, Math.sin(a) * q];
  };
  const pos = Array.from({ length: n }, (_, i) => [0, 0, 0, ...at(i + 1), ...at(i)]).flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return build([{ geo: g, color: C.foam }]);
}

/** Deck along x with its top at y = 0.02. Wood for walkers and carts, stone for roads. */
export function bridge(len: number, width: number, road: boolean, flat: boolean): THREE.BufferGeometry {
  const w = width + (road ? 1.2 : 1.1);
  const seed = Math.round(len * 13);
  const parts: Part[] = [];
  if (road) {
    parts.push({ geo: chunk(len, 0.24, w, 0.04), color: C.road, at: [0, -0.1, 0] });
    for (const z of [-w / 2, w / 2]) {
      const blocks = Math.max(2, Math.round(len / 0.95));
      for (let i = 0; i < blocks; i++)
        parts.push({ geo: chunk((len / blocks) * 0.97, 0.62 + dice(seed + i) * 0.08, 0.36, 0.06), color: S[1 + (i % 2)], at: [((i + 0.5) / blocks - 0.5) * len, 0.18, z], turn: [0, (dice(seed + i + 9) - 0.5) * 0.08, 0] });
      for (const x of [-len / 2, len / 2]) parts.push({ geo: chunk(0.56, 1.05, 0.56, 0.09, 0.9), color: S[1], at: [x, 0.3, z] }, { geo: chunk(0.66, 0.18, 0.66, 0.06), color: S[2], at: [x, 0.88, z] });
    }
  } else {
    parts.push(...boards(Math.max(4, Math.round(len / 0.44)), -len / 2, len / 2, w + 0.06, -0.035, 0.11, seed));
    const posts = Math.max(2, Math.round(len / 2.2) + 1);
    for (const z of [-w / 2 + 0.06, w / 2 - 0.06]) {
      parts.push({ geo: chunk(len, 0.22, 0.17, 0.04), color: C.woodDark, at: [0, -0.2, z] });
      for (let i = 0; i < posts; i++) {
        const x = (i / (posts - 1) - 0.5) * (len - 0.24);
        const high = 1.08 + (dice(seed + i * 3 + z) - 0.5) * 0.1;
        parts.push(
          { geo: log(0.1, high + 0.17, 7, 0.86), color: C.woodDark, at: [x, -0.17, z] },
          { geo: band(0.118, 0.09), color: C.woodLight, at: [x, high - 0.25, z] },
        );
        if (!flat) parts.push({ geo: log(0.14, 2.6), color: C.woodDark, at: [x, -2.55, z] });
        if (i === posts - 1) continue;
        // Rails from post to post, none of them quite straight.
        const gap = (len - 0.24) / (posts - 1);
        for (const [y, t] of [[0.8, 0.1], [0.44, 0.085]])
          parts.push({ geo: chunk(gap + 0.06, t, t * 0.8, 0.02), color: plankOf(seed + i + y * 10), at: [x + gap / 2, y, z], turn: [0, 0, (dice(seed + i + y * 7) - 0.5) * 0.05] });
      }
    }
  }
  // A deck over a pond lies higher than the banks, a short slope leads onto it.
  if (!flat)
    for (const s of [1, -1]) {
      const [high, run] = [0.42, Math.hypot(BRIDGE_RAMP, 0.42)];
      const lean = s * Math.atan2(high, BRIDGE_RAMP);
      const tilt = new THREE.Matrix4().makeRotationZ(-lean).setPosition(s * (len / 2 + BRIDGE_RAMP / 2), -high / 2 - 0.045, 0);
      if (road) parts.push({ geo: chunk(run + 0.06, 0.12, w - 0.2, 0.03), color: C.road, matrix: tilt });
      else
        for (const b of boards(4, -run / 2 - 0.03, run / 2 + 0.03, w - 0.1, 0.004, 0.11, seed + 40 + s, 0.4)) {
          const own = new THREE.Matrix4().makeTranslation(...b.at!);
          parts.push({ geo: b.geo, color: b.color, matrix: tilt.clone().multiply(own) });
        }
    }
  if (road && !flat) for (let x = -len / 2 + 3; x < len / 2; x += 6) parts.push({ geo: chunk(0.9, 3, w * 0.8, 0.1), color: S[0], at: [x, -1.6, 0] });
  return build(parts);
}

/** Railway bridge along +x: a deck with rails between two girders on stone pillars, the top of the deck at y = 0. */
export function viaduct(len: number, w: number): THREE.BufferGeometry {
  const parts: Part[] = [{ geo: chunk(len, 0.3, w, 0.05), color: C.rail, at: [len / 2, -0.15, 0] }];
  for (const s of [1, -1]) {
    parts.push({ geo: chunk(len, 0.14, 0.16, 0.03), color: C.metalDark, at: [len / 2, 0.07, s * 0.72] });
    parts.push({ geo: chunk(len, 0.22, 0.26, 0.05), color: C.teal, at: [len / 2, 1.5, s * (w / 2)] }, { geo: chunk(len, 0.4, 0.26, 0.05), color: C.teal, at: [len / 2, -0.1, s * (w / 2)] });
    const bays = Math.max(2, Math.round(len / 3));
    for (let i = 0; i <= bays; i++) parts.push({ geo: chunk(0.2, 1.6, 0.2, 0.04), color: C.teal, at: [(i / bays) * len, 0.7, s * (w / 2)] });
  }
  for (let x = 0.4; x < len; x += 0.9) parts.push({ geo: new THREE.BoxGeometry(0.3, 0.1, 2.2), color: C.woodDark, at: [x, 0.02, 0] });
  for (let x = 6; x < len - 3; x += 9) parts.push({ geo: chunk(1.4, 3.2, w * 0.9, 0.16, 0.86), color: S[1], at: [x, -1.8, 0] });
  return build(parts);
}

/** Jetty along +x from its foot on the bank, the top of the deck at y = 0. `drop` is how far below lies the water. */
export function pier(len: number, w: number, drop: number): THREE.BufferGeometry {
  const seed = Math.round(len * 31);
  const parts: Part[] = boards(Math.round(len / 0.4), 0, len, w, -0.055, 0.11, seed, 1.5);
  for (const z of [-w / 2 + 0.2, w / 2 - 0.2]) parts.push({ geo: chunk(len - 0.1, 0.2, 0.16, 0.04), color: C.woodDark, at: [len / 2, -0.2, z] });
  const posts = Math.max(2, Math.round(len / 2.7) + 1);
  for (const [k, z] of [-w / 2 - 0.04, w / 2 + 0.04].entries())
    for (let i = 0; i < posts; i++) {
      const x = 0.3 + (i / (posts - 1)) * (len - 0.5);
      const high = 0.34 + dice(seed + i * 5 + k) * 0.34;
      parts.push(
        { geo: log(0.15, high + drop + 2.4, 7, 0.9), color: C.woodDark, at: [x, -drop - 2.4, z], turn: [0, dice(i + k) * 3, 0] },
        { geo: band(0.158, 0.13), color: C.white, at: [x, high - 0.28, z] },
      );
    }
  // Steps down to the grass.
  parts.push({ geo: chunk(0.42, 0.12, w * 0.92, 0.03), color: C.woodMid, at: [-0.26, -0.22, 0] });
  return build(parts);
}

/** Rowing boat along x, the water line at y = 0. */
export function boat(): THREE.BufferGeometry {
  // Cross-sections from the stern to the bow: place, half width at the top, half width at the keel, height of the edge.
  const ribs = [[-1.25, 0.46, 0.3, 0.4], [-0.6, 0.6, 0.38, 0.36], [0.3, 0.6, 0.36, 0.37], [0.95, 0.4, 0.2, 0.44], [1.45, 0.04, 0.02, 0.56]];
  const skin = (inset: number, floor: number, out: boolean) => {
    const pos: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...(out ? [a, b, c, a, c, d] : [a, c, b, a, d, c]).flat());
    const at = ribs.map(([x, top, keel, h]) => ({ x: x - Math.sign(x) * inset, t: Math.max(0.01, top - inset), k: Math.max(0.005, keel - inset), h }));
    for (let i = 0; i < at.length - 1; i++) {
      const [a, b] = [at[i], at[i + 1]];
      for (const s of [1, -1]) {
        const ring = [[a.x, a.h, s * a.t], [a.x, floor, s * a.k], [b.x, floor, s * b.k], [b.x, b.h, s * b.t]];
        if (s > 0) quad(ring[0], ring[1], ring[2], ring[3]);
        else quad(ring[3], ring[2], ring[1], ring[0]);
      }
      quad([a.x, floor, a.k], [a.x, floor, -a.k], [b.x, floor, -b.k], [b.x, floor, b.k]);
    }
    const s = at[0];
    quad([s.x, s.h, s.t], [s.x, s.h, -s.t], [s.x, floor, -s.k], [s.x, floor, s.k]);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    return g;
  };
  const rim = (s: number): Part => ({ geo: pipe(ribs.map(([x, t, , h]): XYZ => [x, h, s * t]), 0.045, 8, 5), color: C.white });
  return build([
    { geo: skin(0, -0.3, true), color: (m) => (m[1] < -0.12 ? C.white : C.red) },
    { geo: skin(0.06, 0.08, false), color: C.wood },
    rim(1), rim(-1),
    { geo: chunk(0.09, 0.12, 0.96, 0.025), color: C.white, at: [-1.26, 0.38, 0] },
    ...[-0.62, 0.28].map((x, i): Part => ({ geo: chunk(0.27, 0.07, 1.08 - i * 0.02, 0.02), color: C.woodLight, at: [x, 0.2, 0] })),
    { geo: tube(0.028, 0.028, 1.9, 6), color: C.woodLight, at: [-0.1, 0.3, 0.22], turn: [0.06, 0.12, HALF] },
    { geo: chunk(0.42, 0.03, 0.16, 0.012), color: C.woodLight, at: [0.98, 0.3, 0.1], turn: [0.06, 0.12, 0] },
  ]);
}

/** Gable roof along x, eaves at y = 0. */
function gable(len: number, wide: number, high: number): THREE.BufferGeometry {
  const [a, b] = [len / 2, wide / 2];
  const t = 0.18;
  const g = new THREE.BufferGeometry();
  const v = (x: number, y: number, z: number) => [x, y, z];
  const q = (p: number[][]) => [...p[0], ...p[1], ...p[2], ...p[0], ...p[2], ...p[3]];
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        ...q([v(-a, 0, b), v(a, 0, b), v(a, high, 0), v(-a, high, 0)]),
        ...q([v(a, 0, -b), v(-a, 0, -b), v(-a, high, 0), v(a, high, 0)]),
        ...q([v(-a, -t, b), v(a, -t, b), v(a, 0, b), v(-a, 0, b)]),
        ...q([v(a, -t, -b), v(-a, -t, -b), v(-a, 0, -b), v(a, 0, -b)]),
        ...q([v(-a, -t, -b), v(a, -t, -b), v(a, -t, b), v(-a, -t, b)]),
        ...v(a, 0, b), ...v(a, 0, -b), ...v(a, high, 0),
        ...v(-a, 0, -b), ...v(-a, 0, b), ...v(-a, high, 0),
        ...q([v(a, -t, b), v(a, -t, -b), v(a, 0, -b), v(a, 0, b)]),
        ...q([v(-a, -t, -b), v(-a, -t, b), v(-a, 0, b), v(-a, 0, -b)]),
      ],
      3,
    ),
  );
  return g;
}

/** Clubhouse with a terrace towards +z, about 19 by 9 metres. */
export function clubhouse(): THREE.BufferGeometry {
  const wall = "#fff1d2";
  const trim = C.white;
  const roof = C.roofs[0];
  const tile = "#f58f63";
  const parts: Part[] = [
    { geo: chunk(22, 0.5, 15, 0.12), color: S[2], at: [0, 0.02, 1.8] },
    { geo: chunk(18, 3.4, 8, 0.1), color: wall, at: [0, 1.9, -1] },
    { geo: gable(19.6, 10, 3.2), color: roof, at: [0, 3.66, -1] },
    // Front wing with its own gable.
    { geo: chunk(6, 4.2, 3.2, 0.1), color: wall, at: [0, 2.3, 3.3] },
    { geo: gable(4.6, 7.4, 2.6), color: roof, at: [0, 4.42, 3.2], turn: [0, HALF, 0] },
    { geo: tube(0.66, 0.66, 0.14, 12), color: trim, at: [0, 5.25, 5.4], turn: [HALF, 0, 0] },
    { geo: tube(0.52, 0.52, 0.18, 12), color: C.ink, at: [0, 5.25, 5.42], turn: [HALF, 0, 0] },
    { geo: chunk(0.08, 0.36, 0.05, 0.01), color: trim, at: [0, 5.4, 5.53] },
    { geo: chunk(0.28, 0.08, 0.05, 0.01), color: trim, at: [0.12, 5.25, 5.53] },
    { geo: chunk(2.0, 2.6, 0.16, 0.04), color: trim, at: [0, 1.55, 4.94] },
    ...both((s) => [
      { geo: chunk(0.8, 2.24, 0.16, 0.04), color: C.teal, at: [s * 0.44, 1.42, 5.0] },
      { geo: chunk(0.46, 0.9, 0.16, 0.03), color: C.glass, at: [s * 0.44, 1.82, 5.04] },
    ]),
    { geo: chunk(1.2, 2.7, 1.2, 0.1), color: S[1], at: [5.6, 6, -2.4] },
    { geo: chunk(1.46, 0.34, 1.46, 0.1), color: S[2], at: [5.6, 7.35, -2.4] },
  ];
  // Rows of tiles, lighter than the roof itself, and a ridge.
  for (const s of [1, -1])
    for (const [k, y] of [0.12, 0.42, 0.72].entries())
      for (let i = 0; i < 9; i++) {
        if (dice(i * 3 + k * 7 + s) < 0.45) continue;
        parts.push({ geo: chunk(1.9, 0.09, 0.86, 0.04), color: i % 2 ? tile : "#e2683f", at: [(i - 4) * 2.1 + (k % 2) * 0.5, 3.72 + y * 3.2, -1 + s * (1 - y) * 5], turn: [s * 0.57, 0, 0] });
      }
  parts.push({ geo: chunk(19.9, 0.26, 0.46, 0.08), color: tile, at: [0, 6.86, -1] }, { geo: chunk(0.42, 0.24, 5, 0.08), color: tile, at: [0, 7.02, 3.2] });
  // Foot of the walls in field stones.
  for (let i = 0; i < 17; i++) if (Math.abs(i - 8) > 2) parts.push({ geo: chunk(1.02, 0.5 + dice(i) * 0.24, 0.3, 0.09), color: S[1 + (i % 2)], at: [(i - 8) * 1.06, 0.5, 3.05] });
  const pane = (x: number, y: number, z: number, w = 1.5, h = 1.5, turn = 0) => {
    const face: XYZ = [0, turn, 0];
    const out = (d: number): XYZ => [x + Math.sin(turn) * d, y, z + Math.cos(turn) * d];
    parts.push(
      { geo: chunk(w + 0.3, h + 0.3, 0.14, 0.04), color: trim, at: out(0.02), turn: face },
      { geo: chunk(w, h, 0.12, 0.03), color: C.glass, at: out(0.07), turn: face },
      { geo: chunk(0.1, h, 0.12, 0.02), color: trim, at: out(0.1), turn: face },
      { geo: chunk(w + 0.46, 0.17, 0.34, 0.05), color: C.wood, at: [out(0.14)[0], y - h / 2 - 0.12, out(0.14)[2]], turn: face },
    );
  };
  for (const x of [-7.4, -4.8, 4.8, 7.4]) pane(x, 2.2, 3);
  for (const x of [-7, -3.5, 0, 3.5, 7]) pane(x, 2.2, -5, 1.4, 1.4, Math.PI);
  for (const z of [-3, 1]) {
    pane(9, 2.2, z, 1.4, 1.5, HALF);
    pane(-9, 2.2, z, 1.4, 1.5, -HALF);
  }
  // Striped awnings over the veranda.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++)
      parts.push(
        { geo: chunk(0.78, 0.09, 2.5, 0.02), color: i % 2 ? C.white : C.teal, at: [side * 6.1 + (i - 3.5) * 0.78, 3.2, 4.25], turn: [0.2, 0, 0] },
        { geo: chunk(0.74, 0.34, 0.08, 0.03), color: i % 2 ? C.white : C.teal, at: [side * 6.1 + (i - 3.5) * 0.78, 2.78, 5.46] },
      );
    for (const x of [3.2, 6.1, 9.05]) parts.push({ geo: log(0.12, 2.75), color: C.woodDark, at: [side * x, 0.24, 5.3] });
    parts.push({ geo: chunk(5.7, 0.12, 0.12, 0.03), color: C.wood, at: [side * 6.1, 1.1, 5.3] });
  }
  // Tables with parasols on the terrace.
  for (const [x, z, color] of [[-7.4, 7.6, C.yellow], [-3.4, 7.9, C.red], [5, 7.7, C.teal]] as const) {
    const light = (m: XYZ) => (Math.floor(((Math.atan2(m[0] - x, m[2] - z) / 6.283 + 1) * 8) % 8) % 2 ? C.white : color);
    parts.push(
      { geo: turned([[0, 0.94], [0.62, 0.94], [0.68, 1.0], [0.62, 1.06], [0, 1.06]], 10), color: C.wood, at: [x, 0, z] },
      { geo: tube(0.06, 0.06, 2.4, 7), color: C.white, at: [x, 1.4, z] },
      { geo: turned([[1.5, 2.36], [1.56, 2.44], [0.86, 2.86], [0, 3.1]], 8), color: light, at: [x, 0, z] },
      { geo: blob(1), color: color, at: [x, 3.14, z], scale: 0.12 },
    );
    for (const a of [0.6, 2.7, 4.8]) parts.push(...cask(0.25, 0.5, [x + Math.cos(a) * 1.1, 0.26, z + Math.sin(a) * 1.1], a * 10));
  }
  // Hedges and flower tubs close the picture.
  for (const x of [-9.6, 9.6]) parts.push({ geo: chunk(1.1, 1.0, 5.4, 0.28), color: C.bush, at: [x, 0.72, 6.4] });
  for (const x of [-1.8, 1.8])
    parts.push(
      ...cask(0.42, 0.56, [x, 0.26, 5.9], x + 30),
      { geo: rough(blob(1), 0.2, 4), color: C.bush, at: [x, 1.08, 5.9], scale: 0.48 },
      ...[0, 1, 2, 3, 4].map((i): Part => ({ geo: blob(0), color: i % 2 ? C.petals[2] : C.white, at: [x + Math.cos(i * 1.3) * 0.36, 1.34, 5.9 + Math.sin(i * 1.3) * 0.36], scale: 0.11 })),
    );
  parts.push(...cask(0.4, 0.95, [-9.7, 0.26, 2.4], 41), ...cask(0.4, 0.95, [-10.4, 0.26, 3.1], 44), ...box(0.8, [9.9, 0.26, 2.6], 0.3, 47));
  // Flags of the club.
  for (const [x, color] of [[-10.2, C.red], [-11.2, C.teal]] as const)
    parts.push(
      { geo: log(0.09, 7.1), color: C.white, at: [x, 0, 8.6] },
      { geo: chunk(1.5, 0.9, 0.06, 0.02), color, at: [x + 0.82, 6.4, 8.6] },
      { geo: chunk(1.5, 0.22, 0.08, 0.02), color: C.white, at: [x + 0.82, 6.4, 8.6] },
    );
  return build(parts, 1.4);
}

/** Duck on the water line, beak towards +x. */
export const duck = (drake: boolean) => {
  const [low, mid, top] = drake ? ["#c9b9a2", "#eee6d8", "#d9cfbd"] : ["#8f6a48", "#a87f58", "#b98f66"];
  const wing = drake ? "#b7a68c" : "#8f6a48";
  const face = drake ? "#1f8a6a" : "#9c7550";
  return build([
    { geo: pillow(0.62, 0.32, 0.38, 0.8, 0.85, 18, 10), color: mid, at: [0, 0.1, 0], soft: true },
    { geo: blob(2), color: low, at: [0.12, 0.09, 0], scale: [0.18, 0.13, 0.15], smooth: true },
    { geo: turned([[0, 0], [0.045, 0.04], [0.1, 0.16], [0.11, 0.24]], 12), color: drake ? C.ink : low, at: [-0.4, 0.27, 0], turn: [0, 0, -1.15], scale: [1, 1, 1.1], soft: true },
    { geo: tube(0.066, 0.1, 0.24, 14), color: drake ? C.white : mid, at: [0.2, 0.24, 0], turn: [0, 0, -0.2], smooth: true },
    { geo: blob(2), color: face, at: [0.25, 0.39, 0], scale: [0.115, 0.105, 0.1], smooth: true },
    { geo: pillow(0.16, 0.045, 0.09, 0.7, 0.8, 12, 6), color: C.yellow, at: [0.39, 0.37, 0], turn: [0, 0, -0.12], soft: true },
    ...both((s) => [
      { geo: blob(1), color: C.ink, at: [0.315, 0.42, s * 0.076], scale: 0.017, smooth: true },
      { geo: pillow(0.42, 0.2, 0.08, 0.8, 0.8, 14, 8), color: wing, at: [-0.06, 0.17, s * 0.155], turn: [s * 0.2, 0, 0.12], soft: true },
      { geo: slab(0.12, 0.05, 0.02, 0.01), color: drake ? "#2f7fc4" : top, at: [-0.12, 0.15, s * 0.197], turn: [s * 0.2, 0, 0.12], smooth: true },
    ]),
  ]);
};

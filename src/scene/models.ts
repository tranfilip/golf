/** Models of everything that stands on a course. Each one is a handful of coloured primitives. */
import * as THREE from "three";
import { C } from "@/game/palette";
import { blob, box, build, rough, tube, type Part, type XYZ } from "./shapes";

const HALF = Math.PI / 2;

export const bench = () =>
  build([
    { geo: box(1.9, 0.08, 0.17), color: C.wood, at: [0, 0.5, 0.15] },
    { geo: box(1.9, 0.08, 0.17), color: C.wood, at: [0, 0.5, -0.05] },
    { geo: box(1.9, 0.15, 0.07), color: C.wood, at: [0, 0.74, -0.24], turn: [-0.2, 0, 0] },
    { geo: box(1.9, 0.15, 0.07), color: C.wood, at: [0, 0.95, -0.28], turn: [-0.2, 0, 0] },
    ...[-0.75, 0.75].flatMap((x): Part[] => [
      { geo: box(0.1, 0.5, 0.42), color: C.woodDark, at: [x, 0.23, 0.02] },
      { geo: box(0.09, 0.62, 0.08), color: C.woodDark, at: [x, 0.76, -0.31], turn: [-0.2, 0, 0] },
      { geo: box(0.1, 0.07, 0.46), color: C.woodDark, at: [x, 0.72, 0] },
    ]),
  ]);

export const bin = () =>
  build([
    { geo: tube(0.27, 0.24, 0.74, 10), color: C.teal, at: [0, 0.42, 0] },
    ...Array.from({ length: 10 }, (_, i): Part => {
      const a = (i / 10) * 6.283;
      return { geo: box(0.1, 0.6, 0.03), color: i % 2 ? C.wood : C.woodDark, at: [Math.sin(a) * 0.275, 0.42, Math.cos(a) * 0.275], turn: [0, a, 0] };
    }),
    { geo: tube(0.3, 0.3, 0.07, 10), color: C.ink, at: [0, 0.8, 0] },
    { geo: tube(0.14, 0.27, 0.11, 10), color: C.teal, at: [0, 0.89, 0] },
    { geo: tube(0.17, 0.17, 0.03, 10), color: C.ink, at: [0, 0.95, 0] },
  ]);

/** Post with a brush box, a crank and a towel. */
export const washer = () =>
  build([
    { geo: tube(0.05, 0.06, 0.95, 7), color: C.ink, at: [0, 0.45, 0] },
    { geo: tube(0.17, 0.2, 0.06, 8), color: C.metalDark, at: [0, 0.03, 0] },
    { geo: box(0.3, 0.36, 0.24), color: C.red, at: [0, 1.04, 0] },
    { geo: box(0.34, 0.06, 0.28), color: C.white, at: [0, 1.24, 0] },
    { geo: tube(0.022, 0.022, 0.24, 5), color: C.metal, at: [0, 1.36, 0] },
    { geo: blob(0), color: C.yellow, at: [0, 1.5, 0], scale: 0.06 },
    { geo: blob(1), color: C.white, at: [0.1, 1.29, 0.05], scale: 0.05 },
    { geo: box(0.17, 0.4, 0.03), color: C.white, at: [-0.05, 0.86, 0.15] },
    { geo: box(0.17, 0.05, 0.032), color: C.teal, at: [-0.05, 0.72, 0.151] },
  ]);

export const teeMarker = () =>
  build([
    { geo: blob(1), color: C.yellow, at: [0, 0.13, 0], scale: 0.13 },
    { geo: tube(0.03, 0.03, 0.12, 5), color: C.ink, at: [0, 0, 0] },
  ]);

export const rake = () =>
  build([
    { geo: box(1.7, 0.05, 0.05), color: C.wood, at: [0, 0.07, 0] },
    { geo: box(0.07, 0.09, 0.6), color: C.red, at: [0.86, 0.07, 0] },
  ]);

export const stake = (color: string) => build([{ geo: box(0.1, 0.95, 0.1), color, at: [0, 0.42, 0] }]);

/** Digits as blocks on a grid of three by five. */
const DIGITS = [
  "111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001",
  "111100111001111", "111100111101111", "111001001010010", "111101111101111", "111101111001111",
];
export function number(n: number, size: number, color: string, at: XYZ, deep = 0.04): Part[] {
  const text = String(n);
  const parts: Part[] = [];
  const width = text.length * 4 - 1;
  [...text].forEach((d, k) => {
    [...DIGITS[Number(d)]].forEach((on, i) => {
      if (on === "0") return;
      const [cx, cy] = [i % 3, Math.floor(i / 3)];
      parts.push({
        geo: box(size * 1.01, size * 1.01, deep), color,
        at: [at[0] + (k * 4 + cx - width / 2 + 0.5) * size, at[1] + (2 - cy) * size, at[2]],
      });
    });
  });
  return parts;
}

/** Board with the number of the hole and a small flag for each stroke of par. */
export const holeSign = (hole: number, par: number) =>
  build([
    { geo: box(0.11, 1.5, 0.11), color: C.woodDark, at: [-0.62, 0.7, 0] },
    { geo: box(0.11, 1.5, 0.11), color: C.woodDark, at: [0.62, 0.7, 0] },
    { geo: box(1.36, 1.02, 0.09), color: C.wood, at: [0, 1.22, 0.02] },
    { geo: box(1.2, 0.86, 0.05), color: C.ink, at: [0, 1.22, 0.06] },
    { geo: box(1.5, 0.08, 0.24), color: C.red, at: [0, 1.78, 0.02] },
    ...number(hole, 0.105, C.white, [0, 1.32, 0.095]),
    ...Array.from({ length: par }, (_, i): Part => ({ geo: blob(0), color: C.yellow, at: [(i - (par - 1) / 2) * 0.17, 0.9, 0.095], scale: 0.05 })),
  ]);

const POST: Record<number, string> = { 50: C.yellow, 100: C.red, 150: C.white };
export const distancePost = (metres: number) =>
  build([
    { geo: box(0.2, 0.95, 0.2), color: C.white, at: [0, 0.42, 0] },
    { geo: box(0.215, 0.24, 0.215), color: POST[metres] ?? C.teal, at: [0, 0.74, 0] },
    { geo: new THREE.ConeGeometry(0.15, 0.1, 4), color: C.white, at: [0, 0.94, 0], turn: [0, Math.PI / 4, 0] },
  ]);

const S = C.stone;
export const stone = (kind: 0 | 1) =>
  kind === 0
    ? build([
        { geo: rough(blob(1), 0.34, 3), color: S, at: [0, 0.3, 0], scale: [0.8, 0.52, 0.62] },
        { geo: rough(blob(0), 0.3, 5), color: S, at: [0.72, 0.12, 0.3], scale: [0.36, 0.26, 0.32] },
      ])
    : build([
        { geo: rough(blob(0), 0.35, 8), color: S, at: [0, 0.18, 0], scale: [0.52, 0.34, 0.46] },
        { geo: rough(blob(0), 0.35, 9), color: S, at: [-0.5, 0.1, 0.25], scale: [0.26, 0.2, 0.24] },
        { geo: rough(blob(0), 0.35, 10), color: S, at: [0.35, 0.09, -0.4], scale: [0.22, 0.17, 0.26] },
      ]);

/** Deck along x with its top at y = 0. Wood for walkers and carts, stone for roads. */
export function bridge(len: number, width: number, road: boolean, flat: boolean): THREE.BufferGeometry {
  const w = width + (road ? 1.2 : 1.1);
  const parts: Part[] = [];
  if (road) {
    parts.push({ geo: box(len, 0.24, w), color: C.road, at: [0, -0.1, 0] });
    for (const z of [-w / 2, w / 2]) {
      parts.push({ geo: box(len, 0.55, 0.3), color: S[1], at: [0, 0.2, z] }, { geo: box(len + 0.2, 0.1, 0.42), color: S[2], at: [0, 0.52, z] });
      for (const x of [-len / 2, len / 2]) parts.push({ geo: box(0.5, 0.85, 0.5), color: S[1], at: [x, 0.3, z] }, { geo: box(0.6, 0.1, 0.6), color: S[2], at: [x, 0.77, z] });
    }
  } else {
    const planks = Math.max(4, Math.round(len / 0.42));
    for (let i = 0; i < planks; i++)
      parts.push({ geo: box((len / planks) * 0.9, 0.1, w), color: i % 3 === 1 ? C.woodDark : C.wood, at: [((i + 0.5) / planks - 0.5) * len, -0.03, 0] });
    const posts = Math.max(2, Math.round(len / 2.2) + 1);
    for (const z of [-w / 2 + 0.06, w / 2 - 0.06]) {
      parts.push(
        { geo: box(len, 0.2, 0.14), color: C.woodDark, at: [0, -0.16, z] },
        { geo: box(len, 0.09, 0.09), color: C.wood, at: [0, 0.82, z] },
        { geo: box(len, 0.06, 0.06), color: C.wood, at: [0, 0.45, z] },
      );
      for (let i = 0; i < posts; i++) {
        const x = (i / (posts - 1) - 0.5) * (len - 0.2);
        parts.push({ geo: box(0.13, flat ? 1.1 : 1, 0.13), color: C.woodDark, at: [x, 0.38, z] });
        if (!flat) parts.push({ geo: tube(0.12, 0.12, 2.4, 6), color: C.woodDark, at: [x, -1.2, z] });
      }
    }
  }
  if (road && !flat) for (let x = -len / 2 + 3; x < len / 2; x += 6) parts.push({ geo: box(0.9, 3, w * 0.8), color: S[0], at: [x, -1.6, 0] });
  return build(parts);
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
  const wall = "#fff4dd";
  const trim = C.white;
  const roof = "#dd6a48";
  const parts: Part[] = [
    { geo: box(22, 0.5, 15), color: S[2], at: [0, 0.02, 1.8] },
    { geo: box(18, 3.4, 8), color: wall, at: [0, 1.9, -1] },
    { geo: box(18.1, 0.5, 8.1), color: S[1], at: [0, 0.45, -1] },
    { geo: gable(19.4, 9.8, 3.1), color: roof, at: [0, 3.66, -1] },
    // Front wing with its own gable.
    { geo: box(6, 4.2, 3), color: wall, at: [0, 2.3, 3.4] },
    { geo: gable(4.4, 7.2, 2.5), color: roof, at: [0, 4.42, 3.2], turn: [0, HALF, 0] },
    { geo: tube(0.62, 0.62, 0.1, 14), color: trim, at: [0, 5.2, 4.98], turn: [HALF, 0, 0] },
    { geo: tube(0.5, 0.5, 0.12, 14), color: C.ink, at: [0, 5.2, 5], turn: [HALF, 0, 0] },
    { geo: box(0.05, 0.34, 0.04), color: trim, at: [0, 5.35, 5.07] },
    { geo: box(0.26, 0.05, 0.04), color: trim, at: [0.12, 5.2, 5.07] },
    { geo: box(1.9, 2.5, 0.12), color: trim, at: [0, 1.5, 4.92] },
    { geo: box(0.78, 2.2, 0.14), color: C.teal, at: [-0.42, 1.4, 4.95] },
    { geo: box(0.78, 2.2, 0.14), color: C.teal, at: [0.42, 1.4, 4.95] },
    { geo: box(0.46, 0.9, 0.16), color: C.glass, at: [-0.42, 1.8, 4.96] },
    { geo: box(0.46, 0.9, 0.16), color: C.glass, at: [0.42, 1.8, 4.96] },
    { geo: box(1.1, 2.4, 1.1), color: S[1], at: [5.6, 6, -2.4] },
    { geo: box(1.3, 0.2, 1.3), color: S[2], at: [5.6, 7.2, -2.4] },
  ];
  const pane = (x: number, y: number, z: number, w = 1.5, h = 1.5, turn = 0) => {
    const face: XYZ = [0, turn, 0];
    const out = (d: number): XYZ => [x + Math.sin(turn) * d, y, z + Math.cos(turn) * d];
    parts.push(
      { geo: box(w + 0.26, h + 0.26, 0.1), color: trim, at: out(0.02), turn: face },
      { geo: box(w, h, 0.1), color: C.glass, at: out(0.05), turn: face },
      { geo: box(0.08, h, 0.1), color: trim, at: out(0.08), turn: face },
      { geo: box(w + 0.4, 0.12, 0.3), color: trim, at: [out(0.1)[0], y - h / 2 - 0.12, out(0.1)[2]], turn: face },
    );
  };
  for (const x of [-7.4, -4.8, 4.8, 7.4]) pane(x, 2.2, 3);
  for (const x of [-7, -3.5, 0, 3.5, 7]) pane(x, 2.2, -5, 1.4, 1.4, Math.PI);
  for (const z of [-3, 1]) {
    pane(9, 2.2, z, 1.4, 1.5, HALF);
    pane(-9, 2.2, z, 1.4, 1.5, -HALF);
  }
  // Veranda.
  for (const side of [-1, 1]) {
    parts.push({ geo: box(6.2, 0.14, 2.7), color: roof, at: [side * 6.1, 3.25, 4.2], turn: [0.16, 0, 0] });
    for (const x of [3.4, 6.1, 8.9]) parts.push({ geo: box(0.2, 2.9, 0.2), color: trim, at: [side * x, 1.7, 5.3] });
    parts.push({ geo: box(5.6, 0.1, 0.12), color: trim, at: [side * 6.1, 1.1, 5.3] });
  }
  // Tables with parasols on the terrace.
  for (const [x, z, color] of [[-7.4, 7.6, C.yellow], [-3.4, 7.9, C.red], [5, 7.7, C.teal]] as const) {
    parts.push(
      { geo: tube(0.62, 0.62, 0.08, 10), color: C.wood, at: [x, 1.02, z] },
      { geo: tube(0.05, 0.05, 2.4, 6), color: C.white, at: [x, 1.4, z] },
      { geo: new THREE.ConeGeometry(1.5, 0.62, 8), color: [color, color, color], at: [x, 2.75, z] },
      { geo: blob(0), color: C.white, at: [x, 3.1, z], scale: 0.1 },
    );
    for (const a of [0.6, 2.7, 4.8]) parts.push({ geo: box(0.44, 0.5, 0.44), color: C.white, at: [x + Math.cos(a) * 1.05, 0.52, z + Math.sin(a) * 1.05], turn: [0, -a, 0] });
  }
  // Hedges and flower tubs close the picture.
  for (const x of [-9.6, 9.6]) parts.push({ geo: box(1, 0.9, 5.4), color: C.bush, at: [x, 0.7, 6.4] });
  for (const x of [-1.7, 1.7])
    parts.push(
      { geo: tube(0.4, 0.3, 0.55, 8), color: C.woodDark, at: [x, 0.52, 5.7] },
      { geo: rough(blob(1), 0.2, 4), color: C.bush, at: [x, 1.05, 5.7], scale: 0.46 },
      ...[0, 1, 2, 3].map((i): Part => ({ geo: blob(0), color: i % 2 ? "#ff7f9f" : C.white, at: [x + Math.cos(i * 1.6) * 0.32, 1.3, 5.7 + Math.sin(i * 1.6) * 0.32], scale: 0.1 })),
    );
  // Flags of the club.
  for (const [x, color] of [[-10.2, C.red], [-11.2, C.teal]] as const)
    parts.push(
      { geo: tube(0.05, 0.07, 7, 6), color: C.white, at: [x, 3.5, 8.6] },
      { geo: box(1.5, 0.9, 0.04), color, at: [x + 0.78, 6.4, 8.6] },
      { geo: box(1.5, 0.22, 0.05), color: C.white, at: [x + 0.78, 6.4, 8.6] },
    );
  return build(parts);
}

/** Cart without wheels, front towards +x. The seat is at about (−0.15, 0.78). */
export const cartBody = () =>
  build([
    { geo: box(2.3, 0.2, 1.16), color: C.ink, at: [0, 0.4, 0] },
    { geo: box(0.86, 0.42, 1.18), color: C.white, at: [0.82, 0.62, 0], turn: [0, 0, -0.1] },
    { geo: box(0.5, 0.2, 1.1), color: C.white, at: [1.12, 0.44, 0] },
    { geo: box(0.1, 0.5, 1.12), color: C.white, at: [0.44, 0.82, 0], turn: [0, 0, 0.28] },
    { geo: box(0.12, 0.06, 1.0), color: C.ink, at: [0.4, 1.06, 0] },
    { geo: box(0.9, 0.4, 1.18), color: C.white, at: [-0.62, 0.62, 0] },
    { geo: box(0.92, 0.07, 1.2), color: C.teal, at: [-0.62, 0.55, 0] },
    { geo: box(0.88, 0.07, 1.2), color: C.teal, at: [0.82, 0.58, 0], turn: [0, 0, -0.1] },
    { geo: box(0.56, 0.16, 1.08), color: "#c9793f", at: [-0.32, 0.86, 0] },
    { geo: box(0.14, 0.5, 1.08), color: "#c9793f", at: [-0.66, 1.14, 0], turn: [0, 0, 0.16] },
    { geo: tube(0.075, 0.075, 0.04, 9), color: C.yellow, at: [1.38, 0.6, 0.4], turn: [0, 0, HALF] },
    { geo: tube(0.075, 0.075, 0.04, 9), color: C.yellow, at: [1.38, 0.6, -0.4], turn: [0, 0, HALF] },
    // Roof on four posts.
    { geo: box(1.95, 0.09, 1.34), color: C.yellow, at: [-0.14, 2.36, 0] },
    { geo: box(1.72, 0.07, 1.14), color: C.white, at: [-0.14, 2.42, 0] },
    ...[-0.54, 0.54].flatMap((z): Part[] => [
      { geo: box(0.05, 1.46, 0.05), color: C.ink, at: [0.56, 1.62, z], turn: [0, 0, 0.14] },
      { geo: box(0.05, 1.54, 0.05), color: C.ink, at: [-0.88, 1.58, z], turn: [0, 0, 0.05] },
    ]),
    // Steering column.
    { geo: tube(0.025, 0.025, 0.5, 5), color: C.ink, at: [0.26, 1.02, -0.27], turn: [0, 0, 0.8] },
    // Bag with clubs at the back.
    { geo: box(0.34, 0.12, 0.9), color: C.ink, at: [-1.16, 0.5, 0] },
    { geo: tube(0.2, 0.17, 0.86, 9), color: C.red, at: [-1.14, 0.96, 0.2], turn: [0, 0, 0.12] },
    { geo: tube(0.205, 0.205, 0.1, 9), color: C.white, at: [-1.19, 1.34, 0.2], turn: [0, 0, 0.12] },
    { geo: box(0.14, 0.34, 0.26), color: C.red, at: [-1.33, 0.82, 0.2], turn: [0, 0, 0.12] },
    ...([[-0.06, 0.1, 0.52, 0], [0.05, 0.16, 0.46, 1], [-0.02, 0.27, 0.56, 1], [0.07, 0.29, 0.4, 0], [-0.1, 0.22, 0.42, 1]] as const).flatMap(([x, z, h, iron]): Part[] => [
      { geo: tube(0.014, 0.014, h, 4), color: C.metal, at: [-1.22 + x, 1.36 + h / 2, z] },
      iron
        ? { geo: box(0.13, 0.08, 0.035), color: C.metal, at: [-1.18 + x, 1.38 + h, z] }
        : { geo: blob(1), color: z < 0.2 ? C.ink : C.teal, at: [-1.18 + x, 1.4 + h, z], scale: [0.1, 0.07, 0.075] },
    ]),
  ]);

export const cartWheel = () =>
  build([
    { geo: tube(0.27, 0.27, 0.19, 12), color: C.ink, turn: [HALF, 0, 0] },
    { geo: tube(0.15, 0.15, 0.2, 8), color: C.white, turn: [HALF, 0, 0] },
    { geo: box(0.05, 0.24, 0.205), color: C.teal },
    { geo: box(0.24, 0.05, 0.205), color: C.teal },
  ]);

export const steeringWheel = () => build([{ geo: new THREE.TorusGeometry(0.16, 0.022, 5, 12), color: C.ink }, { geo: box(0.3, 0.03, 0.03), color: C.ink }]);

/** Duck on the water line, beak towards +x. */
export const duck = (drake: boolean) =>
  build([
    { geo: blob(1), color: drake ? ["#c9b9a2", "#eee6d8", "#d9cfbd"] : ["#8f6a48", "#a87f58", "#b98f66"], at: [0, 0.09, 0], scale: [0.3, 0.17, 0.19] },
    { geo: new THREE.ConeGeometry(0.1, 0.24, 5), color: drake ? C.ink : "#8f6a48", at: [-0.3, 0.2, 0], turn: [0, 0, 1.05] },
    { geo: tube(0.07, 0.09, 0.2, 7), color: drake ? C.white : "#a87f58", at: [0.2, 0.24, 0], turn: [0, 0, -0.2] },
    { geo: blob(1), color: drake ? ["#17705a", "#1f8a6a", "#2fa57d"] : ["#8f6a48", "#9c7550", "#b08a60"], at: [0.25, 0.39, 0], scale: [0.115, 0.105, 0.1] },
    { geo: box(0.13, 0.03, 0.08), color: C.yellow, at: [0.39, 0.37, 0] },
    { geo: blob(0), color: C.ink, at: [0.31, 0.42, 0.075], scale: 0.018 },
    { geo: blob(0), color: C.ink, at: [0.31, 0.42, -0.075], scale: 0.018 },
    { geo: blob(1), color: drake ? ["#9c8a72", "#b7a68c", "#c9b9a2"] : ["#7a5a3d", "#8f6a48", "#a07a55"], at: [-0.05, 0.16, 0.14], scale: [0.2, 0.09, 0.05] },
    { geo: blob(1), color: drake ? ["#9c8a72", "#b7a68c", "#c9b9a2"] : ["#7a5a3d", "#8f6a48", "#a07a55"], at: [-0.05, 0.16, -0.14], scale: [0.2, 0.09, 0.05] },
  ]);

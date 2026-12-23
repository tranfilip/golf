/** Models of everything that stands on a course. Each one is a handful of coloured primitives with rounded edges. */
import * as THREE from "three";
import { C } from "@/game/palette";
import { BRIDGE_RAMP } from "@/game/terrain";
import { blob, box, build, pillow, pipe, plate, rough, slab, tube, turned, type Part, type XYZ } from "./shapes";

const HALF = Math.PI / 2;
const both = (f: (s: number) => Part[]): Part[] => [1, -1].flatMap(f);
/** Round post with a domed top, bottom at y = 0. */
const post = (r: number, h: number, sides = 12) => turned([[0, 0], [r, 0], [r, h - r * 0.7], [r * 0.82, h - r * 0.25], [r * 0.45, h], [0, h]], sides);

export const bench = () =>
  build([
    ...[0.2, 0.04, -0.12].map((z): Part => ({ geo: slab(1.9, 0.055, 0.14, 0.024, 2), color: C.wood, at: [0, 0.47, z], smooth: true })),
    ...[[0.68, -0.25], [0.84, -0.285], [1.0, -0.32]].map(([y, z]): Part => ({ geo: slab(1.9, 0.13, 0.05, 0.022, 2), color: C.wood, at: [0, y, z], turn: [-0.21, 0, 0], smooth: true })),
    ...[-0.76, 0.76].flatMap((x): Part[] => [
      { geo: pipe([[x, 0.02, 0.27], [x, 0.24, 0.23], [x, 0.43, 0.24], [x, 0.435, -0.16], [x, 0.7, -0.3], [x, 1.07, -0.375]], 0.026, 22, 8), color: C.ink, smooth: true },
      { geo: pipe([[x, 0.43, -0.14], [x, 0.24, -0.2], [x, 0.02, -0.33]], 0.026, 8, 8), color: C.ink, smooth: true },
      { geo: pipe([[x, 0.43, 0.23], [x, 0.62, 0.27], [x, 0.69, 0.2], [x, 0.7, -0.05], [x, 0.69, -0.28]], 0.02, 14, 7), color: C.ink, smooth: true },
      { geo: slab(0.075, 0.035, 0.36, 0.016, 2), color: C.woodDark, at: [x, 0.725, 0.03], smooth: true },
      { geo: turned([[0, 0], [0.055, 0], [0.05, 0.02], [0, 0.025]], 12), color: C.ink, at: [x, 0, 0.27], soft: true },
      { geo: turned([[0, 0], [0.055, 0], [0.05, 0.02], [0, 0.025]], 12), color: C.ink, at: [x, 0, -0.33], soft: true },
    ]),
  ]);

export const bin = () =>
  build([
    { geo: turned([[0, 0.03], [0.24, 0.03], [0.255, 0.06], [0.275, 0.78], [0, 0.78]], 22), color: C.tealDark, soft: true },
    ...Array.from({ length: 14 }, (_, i): Part => {
      const a = (i / 14) * 6.283;
      return { geo: slab(0.1, 0.62, 0.032, 0.014), color: C.wood, at: [Math.sin(a) * 0.278, 0.42, Math.cos(a) * 0.278], turn: [0, a, 0], smooth: true };
    }),
    ...[0.2, 0.64].map((y): Part => ({ geo: new THREE.TorusGeometry(0.296, 0.013, 6, 26), color: C.ink, at: [0, y, 0], turn: [HALF, 0, 0], smooth: true })),
    { geo: turned([[0.29, 0.77], [0.31, 0.78], [0.31, 0.82], [0.28, 0.87], [0.2, 0.92], [0.15, 0.935]], 26), color: C.teal, soft: true },
    { geo: turned([[0.15, 0.935], [0.142, 0.92], [0.142, 0.86], [0, 0.86]], 22), color: C.ink, soft: true },
  ]);

/** Cloth that hangs over a ring, with folds. A strip of it from `a` to `b`, 0 at the ring and 1 at the hem. */
function cloth(w: number, h: number, a: number, b: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h * (b - a), 0.014, 16, Math.max(1, Math.round((b - a) * 8)), 1);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const [x, y] = [p.getX(i), p.getY(i) - h * (a + (b - a) / 2)];
    const down = -y / h;
    // Gathered at the top, wider towards the hem.
    p.setXYZ(i, x * (0.55 + 0.45 * Math.max(0, down) ** 0.7), y, p.getZ(i) + Math.sin((x / w) * 17) * 0.013 * (1.3 - down * 0.6));
  }
  return g;
}

/** Ball washer: a round tank on a post, a crank that turns the brushes, a tray for a ball and a towel on a ring. */
export const washer = () =>
  build([
    { geo: turned([[0, 0], [0.2, 0], [0.2, 0.025], [0.15, 0.05], [0.06, 0.07], [0.043, 0.12], [0.04, 0.82]], 20), color: C.ink, soft: true },
    // Tank with two hoops and a domed lid.
    { geo: turned([[0, 0.8], [0.1, 0.8], [0.145, 0.83], [0.16, 0.88], [0.16, 1.17]], 26), color: C.red, soft: true },
    { geo: turned([[0.158, 0.9], [0.168, 0.905], [0.168, 0.935], [0.158, 0.94]], 26), color: C.white, soft: true },
    { geo: turned([[0.158, 1.13], [0.178, 1.135], [0.18, 1.175], [0.165, 1.19]], 26), color: C.metalDark, soft: true },
    { geo: turned([[0.166, 1.185], [0.15, 1.225], [0.1, 1.258], [0.055, 1.268], [0.05, 1.262], [0, 1.262]], 26), color: C.white, soft: true },
    { geo: new THREE.TorusGeometry(0.052, 0.011, 7, 18), color: C.ink, at: [0, 1.268, 0], turn: [HALF, 0, 0], smooth: true },
    { geo: blob(2), color: C.white, at: [0, 1.296, 0], scale: 0.044, smooth: true },
    // Badge.
    { geo: turned([[0.056, 0], [0.052, 0.008], [0, 0.012]], 18), color: C.yellow, at: [0, 1.035, 0.156], turn: [HALF, 0, 0], soft: true },
    { geo: blob(1), color: C.white, at: [0, 1.035, 0.166], scale: [0.026, 0.026, 0.008], smooth: true },
    // Crank on the right.
    { geo: tube(0.03, 0.034, 0.05, 14), color: C.metalDark, at: [0.178, 1.03, 0], turn: [0, 0, HALF], smooth: true },
    { geo: pipe([[0.18, 1.03, 0], [0.235, 1.03, 0], [0.25, 1.05, 0.012], [0.25, 1.16, 0.075], [0.262, 1.18, 0.086], [0.3, 1.18, 0.086]], 0.0125, 20, 8), color: C.metal, smooth: true },
    { geo: turned([[0, 0], [0.02, 0], [0.03, 0.025], [0.03, 0.085], [0.018, 0.105], [0, 0.105]], 14), color: C.yellow, at: [0.275, 1.18, 0.086], turn: [0, 0, -HALF], soft: true },
    // Towel on the left.
    { geo: pipe([[-0.155, 1.09, 0], [-0.24, 1.105, 0.01], [-0.32, 1.09, 0.02]], 0.011, 8, 7), color: C.metal, smooth: true },
    { geo: new THREE.TorusGeometry(0.066, 0.009, 7, 22), color: C.metal, at: [-0.32, 1.025, 0.02], smooth: true },
    ...([[0, 0.74, C.white], [0.74, 0.84, C.teal], [0.84, 1, C.white]] as const).map(([a, b, color]): Part => ({ geo: cloth(0.27, 0.5, a, b), color, at: [-0.32, 0.975, 0.02], soft: true })),
  ]);

export const teeMarker = () =>
  build([
    { geo: blob(3), color: C.yellow, at: [0, 0.13, 0], scale: [0.125, 0.118, 0.125], smooth: true },
    { geo: new THREE.TorusGeometry(0.119, 0.013, 7, 24), color: C.white, at: [0, 0.13, 0], turn: [HALF, 0, 0], smooth: true },
    { geo: turned([[0, 0], [0.05, 0], [0.04, 0.03], [0, 0.03]], 14), color: C.ink, soft: true },
  ]);

export const rake = () =>
  build([
    { geo: tube(0.021, 0.021, 1.72, 9), color: C.wood, at: [-0.02, 0.09, 0], turn: [0, 0, HALF + 0.03], smooth: true },
    { geo: tube(0.026, 0.026, 0.2, 9), color: C.ink, at: [-0.8, 0.067, 0], turn: [0, 0, HALF + 0.03], smooth: true },
    { geo: slab(0.055, 0.045, 0.62, 0.02), color: C.red, at: [0.86, 0.085, 0], smooth: true },
    ...Array.from({ length: 9 }, (_, i): Part => ({ geo: tube(0.011, 0.006, 0.075, 6), color: C.red, at: [0.86, 0.035, (i - 4) * 0.07], smooth: true })),
  ]);

export const stake = (color: string) => build([{ geo: post(0.055, 0.92), color, soft: true }, { geo: turned([[0.0555, 0.68], [0.058, 0.69], [0.058, 0.72], [0.0555, 0.73]], 12), color: C.ink, soft: true }]);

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

/** Wooden board on two round posts, looks to +z. */
export const holeSign = () =>
  build([
    ...both((s) => [
      { geo: post(0.062, 1.86, 16), color: C.woodDark, at: [s * 0.8, -0.12, -0.02], soft: true },
      { geo: turned([[0, 0], [0.076, 0], [0.076, 0.03], [0.05, 0.055], [0, 0.06]], 16), color: C.red, at: [s * 0.8, 1.7, -0.02], soft: true },
      { geo: rough(blob(2), 0.22, 3 + s), color: C.stone, at: [s * 0.8, 0.0, -0.01], scale: [0.17, 0.09, 0.15] },
      // Bolts that hold the board.
      ...[0.88, 1.46].map((y): Part => ({ geo: turned([[0.024, 0], [0.02, 0.012], [0, 0.018]], 10), color: C.metal, at: [s * 0.8, y, 0.042], turn: [HALF, 0, 0], soft: true })),
    ]),
    // Two rails carry the board, the board itself is one thick plank with round corners.
    ...[0.88, 1.46].map((y): Part => ({ geo: slab(1.66, 0.09, 0.05, 0.02, 2), color: C.woodDark, at: [0, y, -0.005], smooth: true })),
    { geo: plate(rounded(1.5, 0.98, 0.12), 0.075, 0.022, 8, 2), color: C.wood, at: [0, SIGN.y, 0.032], soft: true },
  ]);

const POST: Record<number, string> = { 50: C.yellow, 100: C.red, 150: C.white };
export const distancePost = (metres: number) =>
  build([
    { geo: post(0.09, 1, 16), color: C.white, soft: true },
    { geo: turned([[0.0905, 0.62], [0.096, 0.625], [0.096, 0.815], [0.0905, 0.82]], 16), color: POST[metres] === C.white ? C.ink : (POST[metres] ?? C.teal), soft: true },
    { geo: turned([[0.0905, 0.56], [0.094, 0.565], [0.094, 0.585], [0.0905, 0.59]], 16), color: C.ink, soft: true },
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
      parts.push({ geo: slab(len, 0.55, 0.3, 0.05, 2), color: S[1], at: [0, 0.2, z], smooth: true }, { geo: slab(len + 0.2, 0.11, 0.42, 0.05, 2), color: S[2], at: [0, 0.52, z], smooth: true });
      for (const x of [-len / 2, len / 2])
        parts.push({ geo: slab(0.5, 0.85, 0.5, 0.08, 2), color: S[1], at: [x, 0.3, z], smooth: true }, { geo: slab(0.6, 0.13, 0.6, 0.06, 2), color: S[2], at: [x, 0.78, z], smooth: true });
    }
  } else {
    const planks = Math.max(4, Math.round(len / 0.42));
    for (let i = 0; i < planks; i++)
      parts.push({ geo: slab((len / planks) * 0.93, 0.1, w, 0.03), color: i % 3 === 1 ? C.woodDark : C.wood, at: [((i + 0.5) / planks - 0.5) * len, -0.03, 0], smooth: true });
    const posts = Math.max(2, Math.round(len / 2.2) + 1);
    for (const z of [-w / 2 + 0.06, w / 2 - 0.06]) {
      parts.push(
        { geo: slab(len, 0.2, 0.14, 0.04), color: C.woodDark, at: [0, -0.16, z], smooth: true },
        { geo: tube(0.05, 0.05, len + 0.1, 10), color: C.wood, at: [0, 0.82, z], turn: [0, 0, HALF], smooth: true },
        { geo: tube(0.034, 0.034, len, 9), color: C.wood, at: [0, 0.45, z], turn: [0, 0, HALF], smooth: true },
      );
      for (let i = 0; i < posts; i++) {
        const x = (i / (posts - 1) - 0.5) * (len - 0.2);
        parts.push({ geo: post(0.07, 1.12), color: C.woodDark, at: [x, -0.17, z], soft: true });
        if (!flat) parts.push({ geo: tube(0.12, 0.12, 2.4, 10), color: C.woodDark, at: [x, -1.2, z], smooth: true });
      }
    }
  }
  // A deck over a pond lies higher than the banks, a short slope leads onto it.
  if (!flat)
    for (const s of [1, -1]) {
      const [high, run] = [0.42, Math.hypot(BRIDGE_RAMP, 0.42)];
      parts.push({
        geo: slab(run + 0.06, 0.12, w - (road ? 0.2 : 0.1), 0.03), color: road ? C.road : C.woodDark,
        at: [s * (len / 2 + BRIDGE_RAMP / 2), -high / 2 - 0.045, 0], turn: [0, 0, -s * Math.atan2(high, BRIDGE_RAMP)], smooth: true,
      });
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
    { geo: slab(22, 0.5, 15, 0.12, 2), color: S[2], at: [0, 0.02, 1.8], smooth: true },
    { geo: box(18, 3.4, 8), color: wall, at: [0, 1.9, -1] },
    { geo: slab(18.1, 0.5, 8.1, 0.04), color: S[1], at: [0, 0.45, -1], smooth: true },
    { geo: gable(19.4, 9.8, 3.1), color: roof, at: [0, 3.66, -1] },
    // Front wing with its own gable.
    { geo: box(6, 4.2, 3), color: wall, at: [0, 2.3, 3.4] },
    { geo: gable(4.4, 7.2, 2.5), color: roof, at: [0, 4.42, 3.2], turn: [0, HALF, 0] },
    { geo: tube(0.62, 0.62, 0.1, 30), color: trim, at: [0, 5.2, 4.98], turn: [HALF, 0, 0], smooth: true },
    { geo: tube(0.5, 0.5, 0.12, 30), color: C.ink, at: [0, 5.2, 5], turn: [HALF, 0, 0], smooth: true },
    { geo: box(0.05, 0.34, 0.04), color: trim, at: [0, 5.35, 5.07] },
    { geo: box(0.26, 0.05, 0.04), color: trim, at: [0.12, 5.2, 5.07] },
    { geo: box(1.9, 2.5, 0.12), color: trim, at: [0, 1.5, 4.92] },
    { geo: box(0.78, 2.2, 0.14), color: C.teal, at: [-0.42, 1.4, 4.95] },
    { geo: box(0.78, 2.2, 0.14), color: C.teal, at: [0.42, 1.4, 4.95] },
    { geo: box(0.46, 0.9, 0.16), color: C.glass, at: [-0.42, 1.8, 4.96] },
    { geo: box(0.46, 0.9, 0.16), color: C.glass, at: [0.42, 1.8, 4.96] },
    { geo: slab(1.1, 2.4, 1.1, 0.1, 2), color: S[1], at: [5.6, 6, -2.4], smooth: true },
    { geo: slab(1.3, 0.24, 1.3, 0.09, 2), color: S[2], at: [5.6, 7.2, -2.4], smooth: true },
  ];
  const pane = (x: number, y: number, z: number, w = 1.5, h = 1.5, turn = 0) => {
    const face: XYZ = [0, turn, 0];
    const out = (d: number): XYZ => [x + Math.sin(turn) * d, y, z + Math.cos(turn) * d];
    parts.push(
      { geo: box(w + 0.26, h + 0.26, 0.1), color: trim, at: out(0.02), turn: face },
      { geo: box(w, h, 0.1), color: C.glass, at: out(0.05), turn: face },
      { geo: box(0.08, h, 0.1), color: trim, at: out(0.08), turn: face },
      { geo: slab(w + 0.4, 0.12, 0.3, 0.04), smooth: true, color: trim, at: [out(0.1)[0], y - h / 2 - 0.12, out(0.1)[2]], turn: face },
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
    for (const x of [3.4, 6.1, 8.9]) parts.push({ geo: tube(0.1, 0.11, 2.9, 14), color: trim, at: [side * x, 1.7, 5.3], smooth: true });
    parts.push({ geo: tube(0.05, 0.05, 5.6, 10), color: trim, at: [side * 6.1, 1.1, 5.3], turn: [0, 0, HALF], smooth: true });
  }
  // Tables with parasols on the terrace.
  for (const [x, z, color] of [[-7.4, 7.6, C.yellow], [-3.4, 7.9, C.red], [5, 7.7, C.teal]] as const) {
    parts.push(
      { geo: turned([[0, 0.98], [0.6, 0.98], [0.64, 1.02], [0.6, 1.06], [0, 1.06]], 24), color: C.wood, at: [x, 0, z], soft: true },
      { geo: tube(0.05, 0.05, 2.4, 10), color: C.white, at: [x, 1.4, z], smooth: true },
      { geo: turned([[1.5, 2.4], [1.52, 2.46], [1.0, 2.76], [0.5, 2.97], [0, 3.07]], 24), color, at: [x, 0, z], soft: true },
      { geo: blob(2), color: C.white, at: [x, 3.1, z], scale: 0.1, smooth: true },
    );
    for (const a of [0.6, 2.7, 4.8]) {
      const seat: XYZ = [x + Math.cos(a) * 1.05, 0, z + Math.sin(a) * 1.05];
      parts.push(
        { geo: turned([[0, 0.7], [0.2, 0.7], [0.23, 0.74], [0.2, 0.78], [0, 0.78]], 16), color: C.white, at: seat, soft: true },
        { geo: turned([[0.2, 0.27], [0.18, 0.29], [0.05, 0.34], [0.045, 0.72]], 14), color: C.metalDark, at: seat, soft: true },
      );
    }
  }
  // Hedges and flower tubs close the picture.
  for (const x of [-9.6, 9.6]) parts.push({ geo: slab(1, 0.95, 5.4, 0.3, 3), color: C.bush, at: [x, 0.7, 6.4], smooth: true });
  for (const x of [-1.7, 1.7])
    parts.push(
      { geo: tube(0.4, 0.3, 0.55, 18), color: C.woodDark, at: [x, 0.52, 5.7], smooth: true },
      { geo: rough(blob(1), 0.2, 4), color: C.bush, at: [x, 1.05, 5.7], scale: 0.46 },
      ...[0, 1, 2, 3].map((i): Part => ({ geo: blob(1), smooth: true, color: i % 2 ? "#ff7f9f" : C.white, at: [x + Math.cos(i * 1.6) * 0.32, 1.3, 5.7 + Math.sin(i * 1.6) * 0.32], scale: 0.1 })),
    );
  // Flags of the club.
  for (const [x, color] of [[-10.2, C.red], [-11.2, C.teal]] as const)
    parts.push(
      { geo: tube(0.05, 0.07, 7, 12), color: C.white, at: [x, 3.5, 8.6], smooth: true },
      { geo: box(1.5, 0.9, 0.04), color, at: [x + 0.78, 6.4, 8.6] },
      { geo: box(1.5, 0.22, 0.05), color: C.white, at: [x + 0.78, 6.4, 8.6] },
    );
  return build(parts);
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

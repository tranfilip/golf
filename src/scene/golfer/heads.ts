/** Faces, hair and whatever is on top of it. */
import * as THREE from "three";
import { darker, DYES, HAIR_DYES, SKINS, type Dye, type HairOf, type Outfit, type ThingId } from "@/game/outfit";
import { C } from "@/game/palette";
import { blob, chunk, lumpy, madeOf, moulded, pillow, pipe, tube, turned, type Part, type XYZ } from "../shapes";
import { block, smooth } from "./clothes";
import { B } from "./figure";

const HALF = Math.PI / 2;
const both = (f: (s: number) => Part[]): Part[] => [1, -1].flatMap(f);
const h = B.head;

// ---- face --------------------------------------------------------------------------

/** Two dark eyes, thick eyebrows, a mouth. That is all a face needs, hers has long lashes and red lips as well. */
export function faceParts({ body, skin, hair }: Outfit): Part[] {
  const tone = SKINS[skin];
  const { brow: dark } = HAIR_DYES[hair.dye];
  const she = body === "woman";
  const lip = she ? { light: "#d2453f", deep: "#a8322f" }[skin === "brown" || skin === "deep" ? "deep" : "light"] : tone.lip;
  const brow = (s: number, bone: number): Part => ({ geo: she ? chunk(0.092, 0.021, 0.026, 0.014) : chunk(0.105, 0.032, 0.03, 0.02), color: dark, turn: [0, s * 0.3, 0], bone });
  const curve = (r: number, arc: number, flip: boolean, thick = 0.0125) =>
    new THREE.TorusGeometry(r, thick, 8, 14, arc).rotateZ(flip ? HALF - arc / 2 : -HALF - arc / 2);
  return [
    ...both((s) => [
      { geo: blob(3), color: C.ink, at: [s * 0.094, 0.283, 0.242], scale: she ? [0.035, 0.053, 0.016] : [0.032, 0.049, 0.016], turn: [0, s * 0.3, 0], bone: B.eyes },
      { geo: blob(2), color: C.white, at: [s * 0.094 + 0.011, 0.304, 0.257], scale: [0.012, 0.014, 0.006], bone: B.eyes },
      ...(she
        ? [
            { geo: blob(1), color: C.white, at: [s * 0.094 - 0.012, 0.262, 0.257], scale: [0.006, 0.007, 0.004], bone: B.eyes } as Part,
            ...[0, 1, 2].map((i): Part => ({ geo: chunk(0.032 - i * 0.004, 0.0095, 0.01, 0.005), color: C.ink, at: [s * (0.129 + i * 0.003), 0.318 - i * 0.017, 0.232 - i * 0.002], turn: [0, s * 0.75, s * (0.75 - i * 0.32)], bone: B.eyes })),
          ]
        : []),
    ]),
    brow(1, B.browL), brow(-1, B.browR),
    // Mouths, only one of them is ever full size.
    { geo: curve(she ? 0.064 : 0.072, she ? 1.75 : 1.9, false, she ? 0.015 : 0.0125), color: lip, bone: B.smile },
    { geo: curve(0.055, 1.9, true), color: lip, bone: B.frown },
    { geo: new THREE.SphereGeometry(1, 18, 8, 0, 6.283, HALF, HALF), color: she ? "#8f2a2b" : "#8a2f2a", at: [0, 0.026, 0], scale: [0.078, 0.078, 0.018], bone: B.laugh },
    ...(she ? [{ geo: curve(0.076, 2.7, false, 0.0105), color: lip, at: [0, 0.024, 0.004], bone: B.laugh } as Part] : []),
    { geo: chunk(0.108, 0.022, 0.012, 0.005), color: C.white, at: [0, 0.013, 0.0125], bone: B.laugh },
    { geo: blob(2), color: "#f0857a", at: [0, -0.026, 0.01], scale: [0.036, 0.018, 0.012], bone: B.laugh },
  ];
}

export function skullParts({ body, skin }: Outfit): Part[] {
  const { base, dark, cheek } = SKINS[skin];
  const she = body === "woman";
  const head = she
    ? // A finer chin.
      moulded(pillow(0.5, 0.45, 0.475, 0.94, 0.88, 28, 18), (x, y, z) => {
        const low = Math.max(0, -y / 0.225);
        return [x * (1 - 0.13 * low * low), y, z * (1 - 0.05 * low)];
      })
    : block(0.51, 0.45, 0.48, 0.92, 0.86, 28, 18);
  return [
    { geo: she ? tube(0.062, 0.07, 0.1, 18) : tube(0.078, 0.088, 0.1, 18), color: dark, bone: h },
    { geo: head, color: base, at: [0, 0.225, 0.008], bone: h },
    { geo: she ? block(0.066, 0.06, 0.066, 1, 1, 12, 8) : block(0.084, 0.074, 0.08, 1, 1, 12, 8), color: dark, at: [0, 0.225, she ? 0.25 : 0.252], bone: h },
    ...both((s) => [
      { geo: blob(2), color: cheek, at: [s * (she ? 0.152 : 0.156), 0.186, she ? 0.193 : 0.196], scale: [0.044, 0.033, 0.016], turn: [0, s * 0.68, 0], bone: h },
      { geo: she ? block(0.062, 0.112, 0.088, 1, 1, 12, 8) : block(0.075, 0.13, 0.1, 1, 1, 12, 8), color: base, at: [s * (she ? 0.247 : 0.254), 0.225, -0.005], bone: h },
      ...(she ? [{ geo: blob(2), color: C.yellow, at: [s * 0.27, 0.165, 0.012], scale: 0.0165, bone: h } as Part] : []),
    ]),
  ];
}

// ---- hair --------------------------------------------------------------------------

/** What a head can wear: nothing on the hair, something around it, or something that hides all of its top. */
type Cover = "none" | "ring" | "crown";
const COVER: Record<ThingId<"head">, Cover> = { flatcap: "crown", cap: "crown", hat: "crown", visor: "ring", band: "ring", none: "none" };

/** The mass of hair at the back of the head. */
const back = (color: string, low = 0): Part => ({ geo: block(0.545, 0.39 + low, 0.43, 0.9, 0.84, 24, 14), color, at: [0, 0.27 - low / 2, -0.06], bone: h });
/**
 * All of the hair on a head in one piece: `low` in the neck, above the ears at the sides, or over them if it only rises
 * from `rise` on, and at the forehead in front. Under a band it reaches down to the band.
 */
const mass = (color: string, cover: Cover, { low = 0.075, high = 0.605, wide = 0.55, rise = -0.17 } = {}): Part => {
  const front = cover === "ring" ? 0.35 : 0.398;
  const line = (z: number) => low + (front - low) * smooth(Math.max(0, Math.min(1, (z - rise) / (0.08 - rise * 0.6))));
  const geo = moulded(pillow(wide, 2, 0.505, 0.92, 0.86, 28, 18), (x, y, z) => {
    const from = line(z - 0.035);
    return [x, from + ((high - from) * (y + 1)) / 2, z - 0.035];
  });
  return { geo, color, bone: h };
};
const lump = (color: string, at: XYZ, scale: XYZ, seed: number): Part => ({ geo: lumpy(blob(3), 0.05, seed), color, at, scale, bone: h });
const lock = (color: string, size: XYZ, at: XYZ, turn: XYZ): Part => ({ geo: chunk(...size, Math.min(...size) * 0.48), color, at, turn, bone: h });
const sideburns = (color: string, long = 0.19): Part[] => both((s) => [lock(color, [0.062, long, 0.12], [s * 0.228, 0.395 - long / 2, 0.04], [0.1, 0, 0])]);
/** A strand that gets thinner towards its end. */
const strand = (points: readonly XYZ[], r: number, end = 0.35): THREE.BufferGeometry => {
  const way = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const [along, around] = [14, 12];
  const g = new THREE.TubeGeometry(way, along, 1, around);
  const p = g.getAttribute("position");
  const middle = way.getSpacedPoints(along);
  for (let i = 0; i < p.count; i++) {
    const k = Math.floor(i / (around + 1));
    const t = k / along;
    // Round at both ends and widest in the first half.
    const wide = r * Math.sqrt(Math.max(0, 1 - (2 * Math.max(0, 0.12 - t) / 0.24) ** 2)) * (1 - (1 - end) * Math.max(0, (t - 0.35) / 0.65) ** 1.6) * (t > 0.93 ? Math.sqrt(Math.max(0, 1 - ((t - 0.93) / 0.07) ** 2)) : 1);
    const m = middle[k];
    p.setXYZ(i, m.x + (p.getX(i) - m.x) * wide, m.y + (p.getY(i) - m.y) * wide, m.z + (p.getZ(i) - m.z) * wide);
  }
  // The hair runs along it.
  g.userData.form = { r, len: way.getLength() };
  return moulded(g, (x, y, z) => [x, y, z]);
};
/** Several strands. Whatever a band holds back stays above it. */
const strands = (color: string, cover: Cover, r: number, end: number, ways: XYZ[][]): Part[] => ways.map((way) => ({
  geo: strand(cover === "ring" ? way.map(([x, y, z]): XYZ => [x * 0.96, 0.463 + (y - 0.36) * 0.45, z - 0.012]) : way, r, end), color, bone: h,
}));
/** Curls all over a head: balls of slightly different size around it, evenly spread. */
function curls(color: string, cover: Cover, wide: number, low: number): Part[] {
  const parts: Part[] = [];
  const n = 46;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    const at: XYZ = [Math.sin(a) * r * 0.262 * wide, 0.3 + y * 0.235, Math.cos(a) * r * 0.25 * wide - 0.03];
    // The face stays free, and so does whatever a hat takes up.
    if (at[2] > 0.09 && at[1] < 0.41) continue;
    if (at[1] < low || (cover === "crown" && at[1] > 0.33) || (cover === "ring" && at[1] > 0.3 && at[1] < 0.465)) continue;
    const s = 0.083 + 0.014 * Math.sin(i * 7.1);
    parts.push({ geo: lumpy(blob(2), 0.06, i), color, at, scale: [s, s * 0.96, s], bone: h });
  }
  return parts;
}

type Style = (color: string, cover: Cover) => Part[];
const forelock = (c: string): Part => lock(c, [0.15, 0.06, 0.07], [0.07, 0.392, 0.215], [0.25, 0.25, -0.3]);
/** Thick strands that fall to both sides of a parting. */
const swept = (c: string, cover: Cover): Part[] => strands(c, cover, 0.05, 0.45, [
  [[0.12, 0.53, 0.12], [-0.02, 0.5, 0.182], [-0.15, 0.445, 0.158], [-0.243, 0.36, 0.062]],
  [[0.11, 0.482, 0.175], [0.01, 0.452, 0.21], [-0.1, 0.415, 0.198], [-0.205, 0.362, 0.13]],
  [[0.08, 0.5, 0.165], [0.16, 0.455, 0.168], [0.225, 0.385, 0.105]],
]);
/** Short tufts side by side above the forehead. */
const tufts = (c: string, cover: Cover): Part[] => strands(c, cover, 0.042, 0.55, [-2, -1, 0, 1, 2].map((i) => {
  const x = i * 0.078;
  const back = x * x * 1.7;
  return [[x * 0.9, 0.52, 0.12 - back], [x, 0.47, 0.19 - back], [x * 1.04 + 0.012 * (i % 2 ? 1 : -1), 0.408, 0.213 - back]];
}));

const MAN: Record<HairOf<"man">, Style> = {
  short: (c, cover) => [
    ...(cover === "crown" ? [back(c), forelock(c)] : [mass(c, cover), ...swept(c, cover)]), ...sideburns(c),
    lump(c, [0, 0.1, -0.19], [0.11, 0.095, 0.085], 6), ...both((s) => [lump(c, [s * 0.135, 0.115, -0.17], [0.105, 0.09, 0.085], 4 + s)]),
  ],
  crop: (c, cover) => [
    ...(cover === "crown" ? [{ ...back(c), geo: block(0.525, 0.36, 0.42, 0.92, 0.86, 24, 14), at: [0, 0.29, -0.05] as XYZ }] : [mass(c, cover, { low: 0.12, high: 0.565, wide: 0.53 }), ...tufts(c, cover)]),
    ...sideburns(c, 0.12),
  ],
  curls: (c, cover) => [
    ...(cover === "crown" ? [back(c), lump(c, [0.08, 0.385, 0.2], [0.07, 0.05, 0.045], 3), lump(c, [-0.02, 0.392, 0.21], [0.06, 0.045, 0.045], 8)] : [mass(c, cover)]),
    ...sideburns(c, 0.13), ...curls(c, cover, 1.04, 0.1),
  ],
  tail: (c, cover) => [
    ...(cover === "crown" ? [back(c, -0.03)] : [mass(c, cover, { low: 0.1, high: 0.575 }), ...brushed(c, cover)]), ...sideburns(c, 0.13),
    { geo: strand([[0, 0.24, -0.255], [0, 0.2, -0.34], [0.01, 0.09, -0.36], [0.02, 0.0, -0.33]], 0.068), color: c, bone: h },
    { geo: tube(0.045, 0.045, 0.04, 14), color: C.ink, finish: "cloth", at: [0, 0.235, -0.285], turn: [1.1, 0, 0], bone: h },
  ],
  // Down to the collar, brushed back behind the ears.
  bob: (c, cover) => [
    ...(cover === "crown" ? [back(c, 0.06), forelock(c)] : [mass(c, cover, { low: 0.03 }), ...parted(c, cover)]),
    lump(c, [0, 0.04, -0.17], [0.16, 0.1, 0.09], 6),
    ...both((s) => [lump(c, [s * 0.17, 0.09, -0.12], [0.105, 0.14, 0.12], 4 + s), lock(c, [0.075, 0.2, 0.13], [s * 0.232, 0.28, -0.01], [0.15, 0, s * 0.06])]),
  ],
};

/** Hair that frames the face on both sides. It ends under whatever is worn. */
const curtain = (c: string, long: number, cover: Cover, wide = 1): Part[] => both((s) => {
  const from = cover === "none" ? 0.42 : 0.372;
  const low = 0.4 - long;
  return [{ geo: pillow(0.085, from - low, 0.17, 0.9, 0.7, 14, 12), color: c, at: [s * 0.236 * wide, (from + low) / 2, 0.055], turn: [0.06, 0, s * 0.05], bone: h }];
});
/** One lock in front of each ear. */
const temples = (c: string, cover: Cover, long = 0.15): Part[] => both((s) => {
  const from = cover === "none" ? 0.425 : 0.385;
  return [{ geo: strand([[s * 0.2, from, 0.105], [s * 0.24, from - 0.05, 0.085], [s * 0.256, from - long * 0.7, 0.062], [s * 0.246, from - long, 0.06]], 0.043, 0.3), color: c, bone: h }];
});
/** Parted in the middle. */
const parted = (c: string, cover: Cover): Part[] => both((s) => strands(c, cover, 0.05, 0.55, [
  [[s * 0.012, 0.545, 0.115], [s * 0.1, 0.5, 0.165], [s * 0.19, 0.43, 0.135], [s * 0.25, 0.33, 0.055]],
  [[s * 0.01, 0.488, 0.175], [s * 0.08, 0.458, 0.2], [s * 0.155, 0.41, 0.168], [s * 0.222, 0.33, 0.105]],
]));
/** Pulled back from the forehead. */
const brushed = (c: string, cover: Cover): Part[] => strands(c, cover, 0.06, 0.7, [-0.17, -0.085, 0, 0.085, 0.17].map((x) =>
  [[x, 0.425 - x * x, 0.193 - x * x * 2.4], [x * 0.98, 0.495 - x * x, 0.155 - x * x * 1.6], [x * 0.85, 0.54, 0.06], [x * 0.6, 0.55, -0.07]]));
/** Straight fringe down to the eyebrows. */
const fringe = (c: string, cover: Cover, from = 0.47): Part[] => strands(c, cover, 0.044, 0.75, [-0.17, -0.102, -0.034, 0.034, 0.102, 0.17].map((x, i) =>
  [[x * 0.92, from, 0.17 - x * x * 1.7], [x, (from + 0.36) / 2 + 0.01, 0.208 - x * x * 2], [x * 1.03, 0.358 - (i % 2) * 0.008, 0.216 - x * x * 2.1]]));

const WOMAN: Record<HairOf<"woman">, Style> = {
  // High at the back, but below the brim of a hat.
  tail: (c, cover) => {
    const down = cover === "crown" ? 0.085 : 0;
    return [
      ...(cover === "crown" ? [back(c, -0.04), lock(c, [0.16, 0.05, 0.06], [0.09, 0.385, 0.205], [0.2, 0.35, -0.22])] : [mass(c, cover, { low: 0.115, high: 0.58, rise: -0.1 }), ...swept(c, cover)]),
      ...temples(c, cover, 0.17),
      { geo: strand([[0, 0.33 - down, -0.25], [0, 0.37 - down, -0.36], [0.01, 0.27 - down, -0.44], [0.02, 0.1 - down, -0.44], [0.03, -0.05 - down * 0.5, -0.38]], 0.092, 0.3), color: c, bone: h },
      { geo: tube(0.05, 0.05, 0.046, 16), color: C.red, finish: "cloth", at: [0, 0.342 - down, -0.285], turn: [1.45, 0, 0], bone: h },
    ];
  },
  bob: (c, cover) => [
    ...(cover === "crown" ? [{ geo: block(0.59, 0.37, 0.45, 0.82, 0.7, 28, 16), color: c, at: [0, 0.2, -0.07], bone: h } as Part, ...fringe(c, cover, 0.41)] : [mass(c, cover, { low: 0.01, wide: cover === "ring" ? 0.56 : 0.595, rise: -0.05 }), ...fringe(c, cover)]),
    ...curtain(c, 0.33, cover, 1.05),
  ],
  curls: (c, cover) => [
    ...(cover === "crown" ? [back(c), lump(c, [0.1, 0.38, 0.195], [0.07, 0.05, 0.045], 3), lump(c, [-0.1, 0.38, 0.195], [0.065, 0.045, 0.045], 8)] : [mass(c, cover)]),
    ...curls(c, cover, 1.2, 0.02), ...both((s) => [lump(c, [s * 0.255, 0.3, 0.07], [0.075, 0.075, 0.07], 5 + s), lump(c, [s * 0.275, 0.19, 0.045], [0.08, 0.085, 0.08], 9 + s)]),
  ],
  long: (c, cover) => [
    ...(cover === "crown" ? [back(c, 0.09), ...both((s) => [lock(c, [0.2, 0.05, 0.07], [s * 0.105, 0.383, 0.19], [0.25, s * 0.42, -s * 0.3])])] : [mass(c, cover, { low: 0, high: 0.59, rise: -0.05 }), ...parted(c, cover)]),
    ...curtain(c, 0.36, cover, 1.02),
    { geo: moulded(pillow(0.52, 0.6, 0.2, 0.8, 0.62, 24, 18), (x, y, z) => [x * (1 - 0.18 * Math.max(0, -y / 0.3) ** 2) + 0.008 * Math.sin(y * 26), y, z + 0.012 * Math.sin(y * 20 + x * 5)]), color: c, at: [0, 0.05, -0.195], turn: [0.06, 0, 0], bone: h },
  ],
  pixie: (c, cover) => [
    ...(cover === "crown" ? [back(c, 0.01), forelock(c)] : [
      mass(c, cover, { low: 0.085 }),
      ...strands(c, cover, 0.054, 0.3, [
        [[0.17, 0.52, 0.08], [0.05, 0.51, 0.175], [-0.1, 0.455, 0.185], [-0.225, 0.36, 0.1]],
        [[0.18, 0.47, 0.13], [0.07, 0.462, 0.205], [-0.05, 0.42, 0.217], [-0.155, 0.372, 0.18]],
        [[0.16, 0.5, 0.13], [0.215, 0.44, 0.115], [0.245, 0.35, 0.06]],
      ]),
    ]),
    ...temples(c, cover, 0.19),
  ],
  bun: (c, cover) => [
    ...temples(c, cover),
    // Under a hat it is worn low.
    ...(cover === "crown"
      ? [back(c, -0.06), lump(c, [0, 0.17, -0.3], [0.1, 0.095, 0.085], 5), { geo: tube(0.062, 0.062, 0.03, 16), color: C.teal, finish: "cloth", at: [0, 0.18, -0.255], turn: [HALF, 0, 0], bone: h } as Part, lock(c, [0.15, 0.05, 0.06], [-0.08, 0.385, 0.205], [0.2, -0.35, 0.2])]
      : [mass(c, cover, { low: 0.13, high: 0.58, rise: -0.1 }), ...brushed(c, cover), lump(c, [0, 0.58, -0.225], [0.115, 0.105, 0.105], 5), { geo: tube(0.075, 0.085, 0.04, 18), color: C.teal, finish: "cloth", at: [0, 0.525, -0.19], turn: [-0.6, 0, 0], bone: h } as Part]),
  ],
};

export function hairParts({ body, hair, head }: Outfit): Part[] {
  const style: Style = body === "man" ? MAN[hair.man] : WOMAN[hair.woman];
  return madeOf("hair", style(HAIR_DYES[hair.dye].base, COVER[head.id]));
}

// ---- hats --------------------------------------------------------------------------

/** Outline of the flat cap from its rim to the button. A curve through a few points, so that no edge shows against the sky. */
const crown = (points: [number, number][]) => new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y)))
  .getPoints(16).map((p, i): [number, number] => [i === 16 ? 0 : p.x, p.y]);
const FLAT = crown([[0.268, -0.02], [0.304, 0.03], [0.29, 0.1], [0.215, 0.152], [0.1, 0.18], [0, 0.187]]);
const BALL = crown([[0.272, -0.03], [0.286, 0.03], [0.28, 0.09], [0.232, 0.155], [0.13, 0.199], [0, 0.213]]);
const ring = (points: [number, number][]) => turned(points, 36);
const TILT: XYZ = [0.1, 0, 0];
/** Heads are not as deep as they are wide, a band lies close to the forehead. */
const SNUG: XYZ = [1, 1, 0.92];
/** Peak that is bent down on both sides. */
const peak = (color: Part["color"], long: number): Part => ({
  geo: moulded(pillow(0.4, 0.034, long, 0.86, 0.7, 28, 10), (x, y, z) => [x, y - x * x * 1.15 + 0.01, z]), color, at: [0, 0.374, 0.215], turn: [0.16, 0, 0], bone: h,
});

const HATS: Record<ThingId<"head">, (dye: Dye) => Part[]> = {
  /** Six panels in two tones, a peak and a button. */
  flatcap: ({ base, dark }) => {
    const panel = (m: XYZ) => (Math.floor(((Math.atan2(m[0], m[2]) / 6.283 + 1) * 6) % 6) % 2 ? base : dark);
    return [
      { geo: turned(FLAT, 42), color: panel, at: [0, 0.385, -0.008], turn: TILT, bone: h },
      { geo: ring([[0.262, -0.035], [0.281, -0.02], [0.281, 0.018], [0.262, 0.03]]), color: C.white, at: [0, 0.383, -0.004], turn: TILT, bone: h },
      { geo: block(0.4, 0.056, 0.38, 0.95, 0.7, 26, 10), color: [base === C.yellow ? "#d9950c" : darker(dark, 0.2), dark, base], at: [0, 0.372, 0.2], turn: [0.2, 0, 0], bone: h },
      { geo: blob(3), color: base === C.red ? C.yellow : C.red, at: [0, 0.572, -0.028], scale: [0.045, 0.035, 0.045], bone: h },
    ];
  },
  cap: ({ base, dark, trim }) => {
    // The front is one stiff panel of another colour. White caps have a coloured peak instead.
    const plain = base === C.white;
    const panel = ([x, y, z]: XYZ) => {
      // Back to upright, so that the seams follow the corners of the model.
      const [up, front] = [y - 0.385 + (z + 0.008) * TILT[0], z + 0.008 - (y - 0.385) * TILT[0]];
      return !plain && front > 0 && Math.abs(Math.atan2(x, front)) < (Math.PI * 8) / 42 && up < BALL[10][1] ? C.white : base;
    };
    return [
    { geo: turned(BALL, 42), color: panel, at: [0, 0.385, -0.008], turn: TILT, bone: h },
    { geo: ring([[0.26, -0.04], [0.282, -0.03], [0.288, 0.004], [0.27, 0.012]]), color: dark, at: [0, 0.385, -0.006], turn: TILT, bone: h },
    // Seams between the panels.
    ...[0, 1, 2, 3, 4, 5].flatMap((i): Part[] => {
      const a = (i / 6) * Math.PI * 2;
      const on = ([r, y]: readonly [number, number], lift: number): XYZ => [Math.sin(a) * (r + lift), y + lift * 0.6, Math.cos(a) * (r + lift)];
      return [
        { geo: pipe([1, 4, 7, 10, 13, 15].map((k) => on(BALL[k], 0.0005)), 0.0042, 12, 5), color: darker(base, 0.2), at: [0, 0.385, -0.008], turn: TILT, bone: h },
      ];
    }),
    peak(plain ? [darker(trim, 0.35), darker(trim), trim] : [darker(dark, 0.2), dark, base], 0.4),
    { geo: blob(2), color: plain ? trim : dark, at: [0, 0.596, -0.03], scale: [0.026, 0.015, 0.026], bone: h },
    { geo: turned([[0.052, 0], [0.05, 0.008], [0, 0.012]], 20), color: plain ? trim : base === C.yellow ? C.red : base, at: [0, 0.452, 0.279], turn: [HALF, 0, 0], bone: h },
    { geo: turned([[0.024, 0], [0.022, 0.007], [0, 0.01]], 14), color: plain ? C.white : C.yellow, at: [0, 0.452, 0.2895], turn: [HALF, 0, 0], bone: h },
    ];
  },
  /** Soft summer hat with a wide brim and a ribbon. */
  hat: ({ base, dark, trim }) => [
    { geo: turned([[0.27, -0.03], [0.28, 0.02], [0.27, 0.1], [0.246, 0.158], [0.2, 0.182], [0.13, 0.17], [0, 0.158]], 40), color: base, at: [0, 0.385, -0.008], turn: TILT, bone: h },
    { geo: moulded(turned([[0.25, -0.03], [0.335, -0.042], [0.392, -0.03], [0.4, -0.018], [0.392, -0.008], [0.335, -0.02], [0.25, -0.004]], 40), (x, y, z) => [x, y + 0.36 * x * x * (z > 0 ? 0.75 : 1) - 0.1 * Math.max(0, z) ** 2, z]), color: [dark, base, base], at: [0, 0.385, -0.008], turn: TILT, bone: h },
    { geo: ring([[0.27, -0.006], [0.2895, 0], [0.287, 0.05], [0.268, 0.056]]), color: base === C.red || trim === C.shoe ? C.ink : trim === C.teal ? C.teal : trim, at: [0, 0.385, -0.008], turn: TILT, bone: h },
  ],
  visor: ({ base, dark, trim }) => [
    { geo: ring([[0.272, -0.04], [0.29, -0.03], [0.293, 0.028], [0.276, 0.038]]), color: base, at: [0, 0.392, -0.03], turn: TILT, scale: SNUG, bone: h },
    { geo: ring([[0.285, -0.006], [0.2955, -0.003], [0.2955, 0.009], [0.285, 0.012]]), color: trim, at: [0, 0.392, -0.03], turn: TILT, scale: SNUG, bone: h },
    peak([darker(dark, 0.12), dark, base], 0.42),
  ],
  /** Broad band of terry cloth. */
  band: ({ base, trim }) => [
    { geo: ring([[0.262, -0.036], [0.281, -0.032], [0.289, 0], [0.281, 0.032], [0.262, 0.036]]), color: base, at: [0, 0.4, -0.03], turn: [0.04, 0, 0], scale: SNUG, bone: h },
    ...[-0.012, 0.012].map((y): Part => ({ geo: ring([[0.278, y - 0.0045], [0.291, y - 0.003], [0.291, y + 0.003], [0.278, y + 0.0045]]), color: trim, at: [0, 0.4, -0.03], turn: [0.04, 0, 0], scale: SNUG, bone: h })),
  ],
  none: () => [],
};

export const hatParts = ({ head }: Outfit): Part[] => madeOf(head.id === "band" ? "knit" : "cloth", HATS[head.id](DYES[head.dye]));

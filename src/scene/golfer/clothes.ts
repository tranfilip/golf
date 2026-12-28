/**
 * Everything the golfer wears below the neck. Cloth follows the surface of the body, so each thing fits both of them:
 * patterns, pockets and zips are patches that lie a little above it.
 */
import * as THREE from "three";
import { darker, DYES, SKINS, type Body, type Dye, type Outfit } from "@/game/outfit";
import { C } from "@/game/palette";
import type { Finish } from "../finish";
import { blob, capsule, chunk, cloth, madeOf, pillow, pipe, tube, turned, type Part, type XYZ } from "../shapes";
import { B, SIZES } from "./figure";

const both = (f: (s: number) => Part[]): Part[] => [1, -1].flatMap(f);
export const block = (x: number, y: number, z: number, side = 0.86, top = 0.84, across = 20, up = 12) => pillow(x, y, z, side, top, across, up);
const TURN = Math.PI * 2;

// ---- the upper part of the body -------------------------------------------------

type Row = readonly [y: number, r: number];
/** Outline of the body from the waist to the neck. */
const OUTLINE: Record<Body, Row[]> = {
  man: [[0.02, 0.2], [0.06, 0.216], [0.17, 0.2185], [0.255, 0.2195], [0.31, 0.216], [0.365, 0.203], [0.415, 0.175], [0.448, 0.125], [0.46, 0.06], [0.462, 0]],
  woman: [[0.02, 0.194], [0.06, 0.184], [0.12, 0.17], [0.18, 0.174], [0.24, 0.188], [0.3, 0.19], [0.35, 0.176], [0.396, 0.15], [0.43, 0.11], [0.444, 0.055], [0.446, 0]],
};
/** Bodies are wider than they are deep. */
const DEPTH = 0.78;
/** The rows above this one close the shoulders. */
const SHOULDER: Record<Body, number> = { man: 0.415, woman: 0.396 };

/** Radius at any height, along a soft curve through the rows. */
function radius(rows: Row[], y: number): number {
  let i = 0;
  while (i < rows.length - 2 && rows[i + 1][0] < y) i++;
  const [a, b] = [rows[i], rows[i + 1]];
  const slope = (k: number) => {
    const [p, q] = [rows[Math.max(0, k - 1)], rows[Math.min(rows.length - 1, k + 1)]];
    return (q[1] - p[1]) / (q[0] - p[0]);
  };
  const h = b[0] - a[0];
  const t = Math.max(0, Math.min(1, (y - a[0]) / h));
  const [t2, t3] = [t * t, t * t * t];
  return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * h * slope(i) + (3 * t2 - 2 * t3) * b[1] + (t3 - t2) * h * slope(i + 1);
}

/**
 * Surface of one body: a place for an angle, 0 in front and growing to the left, a height and a distance from the skin.
 * What is worn over the trousers is `loose` and gets wide enough for the hips at the bottom.
 */
function surface(body: Body, loose = false) {
  const rows = OUTLINE[body];
  const wide = (y: number) => (loose ? smooth(Math.max(0, Math.min(1, (0.13 - y) / 0.13))) : 0);
  const place = (angle: number, y: number, r: number): XYZ => {
    const front = Math.max(0, Math.cos(angle)) ** 1.5;
    const chest = body === "woman" ? 0.026 * Math.exp(-(((y - 0.268) / 0.062) ** 2)) * front : 0;
    const k = wide(y);
    return [Math.sin(angle) * (r + 0.026 * k), y, Math.cos(angle) * (r + 0.026 * k) * (DEPTH + 0.08 * k) + chest];
  };
  const on = (angle: number, y: number, lift = 0): XYZ => place(angle, y, radius(rows, y) + lift);
  /** All around between two heights. Up to 1 it goes over the shoulders to the neck. */
  const shell = (from: number, to: number, lift = 0): THREE.BufferGeometry => {
    const top = SHOULDER[body];
    const end = Math.min(to, top);
    const n = Math.max(1, Math.round((end - from) / 0.036));
    const rings: Row[] = Array.from({ length: n + 1 }, (_, i) => {
      const y = from + ((end - from) * i) / n;
      return [y, radius(rows, y) + lift];
    });
    if (to > top) for (const [y, r] of rows) if (y > top) rings.push([y + lift * 0.8, r && r + lift]);
    return cloth((u, v) => place(u * TURN - Math.PI, ...rings[Math.round(v * (rings.length - 1))]), 30, rings.length - 1);
  };
  /** Band with round edges between two heights. */
  const band = (from: number, to: number, lift: number) => {
    const rows = [[from, -0.012], [from + 0.003, -0.003], [from + 0.01, 0], [to - 0.01, 0], [to - 0.003, -0.003], [to, -0.012]];
    return cloth((u, v) => { const [y, l] = rows[Math.round(v * 5)]; return on(u * TURN - Math.PI, y, lift + l); }, 30, 5);
  };
  /** Patch between two angles and two heights. */
  const patch = (a: readonly [number, number], y: readonly [number, number], lift: number, across = 6, up = 6) =>
    cloth((u, v) => on(a[0] + (a[1] - a[0]) * u, y[0] + (y[1] - y[0]) * v, lift), across, up);
  /** Lozenge around a place. */
  const lozenge = (angle: number, y: number, w: number, h: number, lift: number) =>
    cloth((u, v) => on(angle + (u + v - 1) * w, y + (v - u) * h, lift), 4, 4);
  /** Thin line along the surface. */
  const line = (a: readonly [number, number], b: readonly [number, number], thick: number, lift: number, steps = 8) => {
    const [da, dy] = [(b[0] - a[0]) * 0.2, b[1] - a[1]];
    const l = Math.hypot(da, dy) || 1;
    return cloth((u, v) => on(a[0] + (b[0] - a[0]) * u - ((dy / l) * thick * (v - 0.5)) / 0.2, a[1] + dy * u + (da / l) * thick * (v - 0.5), lift), steps, 1);
  };
  return { on, shell, band, patch, lozenge, line, top: rows.at(-1)![0] };
}

/** Ribbed hem that ends at the belt. */
const hem = (color: string, body: Body): Part => {
  const [r, deep, top] = body === "man" ? [0.224, DEPTH, 0.068] : [0.209, 0.87, 0.078];
  return { geo: turned([[r - 0.018, 0.005], [r, 0.015], [r, top - 0.008], [r - 0.013, top]], 28), color, finish: "knit", scale: [1, 1, deep], bone: B.chest };
};

/** Two leaves of a collar that lie on the shoulders. */
const collar = (color: string, body: Body): Part[] => {
  const down = body === "man" ? 0 : -0.017;
  return madeOf("cloth", [
    { geo: tube(0.092, 0.118, 0.07, 20), color, at: [0, 0.45 + down, 0.004], bone: B.chest },
    ...both((s) => [{ geo: chunk(0.115, 0.034, 0.07, 0.012), color, at: [s * 0.06, 0.446 + down, 0.1], turn: [0.65, s * 0.35, -s * 0.5], bone: B.chest }]),
  ]);
};

function sweater(body: Body, { base, dark }: Dye): Part[] {
  const c = B.chest;
  const s = surface(body);
  const [from, to] = body === "man" ? [0.17, 0.255] : [0.155, 0.235];
  const down = body === "man" ? 0 : -0.017;
  const scarf = base === C.red ? C.yellow : C.red;
  return [
    // One broad stripe, a ribbed hem and the shirt showing at the neck.
    { geo: s.shell(0.02, from), color: base, bone: c },
    { geo: s.shell(from, to), color: C.shirt, bone: c },
    { geo: s.shell(to, 1), color: base, bone: c },
    hem(dark, body),
    { geo: tube(0.092, 0.125, 0.08, 20), color: C.shirt, finish: "cloth", at: [0, 0.452 + down, 0.004], bone: c },
    ...both((k) => madeOf("cloth", [
      { geo: chunk(0.115, 0.034, 0.07, 0.012), color: C.white, at: [k * 0.06, 0.446 + down, 0.1], turn: [0.65, k * 0.35, -k * 0.5], bone: c },
      { geo: chunk(0.07, 0.062, 0.04, 0.014), color: scarf, at: [k * 0.04, 0.418 + down, 0.146], turn: [-0.3, k * 0.2, k * 0.14], bone: c },
    ])),
    { geo: blob(1), color: darker(scarf, 0.14), at: [0, 0.417 + down, 0.158], scale: [0.022, 0.024, 0.018], finish: "cloth", bone: c },
  ];
}

function polo(body: Body, { base, dark, trim }: Dye): Part[] {
  const c = B.chest;
  const s = surface(body, true);
  const high = s.top - 0.04;
  return [
    { geo: s.shell(-0.024, 1, 0.003), color: base, bone: c },
    { geo: s.band(-0.034, -0.01, 0.005), color: base, bone: c },
    ...collar(trim, body),
    // Buttons on a strip, and a small badge.
    { geo: s.patch([-0.085, 0.085], [high - 0.13, high + 0.01], 0.007, 2, 6), color: dark, bone: c },
    ...[0.045, 0.095].map((y): Part => ({ geo: blob(1), color: trim, at: s.on(0, high - y, 0.011), scale: [0.008, 0.008, 0.005], finish: "plastic", bone: c })),
    { geo: s.lozenge(0.5, high - 0.1, 0.075, 0.02, 0.0065), color: trim, bone: c },
  ];
}

function argyle(body: Body, { base, dark, trim }: Dye): Part[] {
  const c = B.chest;
  const s = surface(body);
  const eighth = TURN / 8;
  const [low, step] = body === "man" ? [0.135, 0.15] : [0.128, 0.146];
  const neck = s.top - 0.03;
  /** Colour of the lozenges and of the thin lines that cross on them. */
  const [light, thread] = base === C.yellow ? [C.teal, C.white] : base === C.red ? [trim, C.trousers] : [trim, base === C.ink || base === C.trousers ? C.red : C.yellow];
  const parts: Part[] = [
    { geo: s.shell(0.02, 1), color: base, bone: c },
    hem(dark, body),
    // The shirt in the opening, framed by the ribs of the vest.
    { geo: cloth((u, v) => s.on((u - 0.5) * 1.15 * v, neck - 0.125 + 0.125 * v, 0.0068), 8, 6), color: C.shirt, finish: "cloth", bone: c },
    ...both((k) => [{ geo: s.line([0, neck - 0.13], [k * 0.62, neck + 0.004], 0.017, 0.0095), color: dark, bone: c }]),
    ...[0.03, 0.07].map((y): Part => ({ geo: blob(1), color: C.ink, at: s.on(0, neck - y, 0.0095), scale: [0.007, 0.007, 0.004], finish: "plastic", bone: c })),
    ...collar(C.white, body),
  ];
  for (let i = 0; i < 8; i++) {
    const a = i * eighth;
    for (const k of [0, 1]) parts.push({ geo: s.lozenge(a, low + k * step, eighth * 0.42, step * 0.42, 0.003), color: light, bone: c });
    for (const d of [-1, 1]) parts.push({ geo: s.line([a - d * eighth * 0.4, low - step * 0.4], [a + d * eighth * 1.3, low + step * 1.3], 0.0055, 0.0052, 8), color: thread, bone: c });
  }
  return parts;
}

function hoodie(body: Body, { base, dark, trim }: Dye): Part[] {
  const c = B.chest;
  const s = surface(body, true);
  const down = body === "man" ? 0 : -0.017;
  const cord = base === C.white || base === C.shirt ? C.teal : C.white;
  return [
    { geo: s.shell(0, 1, 0.01), color: base, bone: c },
    { geo: s.band(-0.036, 0.03, 0.014), color: dark, bone: c },
    // Pocket for both hands, wider at the bottom.
    { geo: cloth((u, v) => s.on((u - 0.5) * (1.45 - 0.55 * smooth(v)), 0.045 + v * 0.115, 0.02 - 0.009 * edge(u, v)), 14, 7), color: dark, bone: c },
    // The hood lies on the shoulders like a thick scarf that is open in front.
    { geo: pipe([[0.05, 0.425, 0.142], [0.118, 0.447, 0.07], [0.142, 0.452, -0.03], [0.09, 0.44, -0.118], [0, 0.435, -0.142], [-0.09, 0.44, -0.118], [-0.142, 0.452, -0.03], [-0.118, 0.447, 0.07], [-0.05, 0.425, 0.142]], 0.037, 30, 10), color: base, at: [0, down, 0], bone: c },
    { geo: block(0.3, 0.2, 0.15, 0.8, 0.8, 20, 10), color: base, at: [0, 0.39 + down, -0.165], turn: [0.2, 0, 0], bone: c },
    { geo: block(0.17, 0.07, 0.05, 0.9, 0.9, 14, 8), color: dark, at: [0, 0.462 + down, -0.17], turn: [0.35, 0, 0], bone: c },
    { geo: tube(0.092, 0.115, 0.06, 20), color: dark, at: [0, 0.448 + down, 0.004], bone: c },
    { geo: s.patch([0.42, 0.72], [s.top - 0.17, s.top - 0.125], 0.0135, 4, 2), color: trim === C.white ? C.white : trim, bone: c },
    ...both((k) => {
      const [p, q, r] = [s.on(k * 0.16, s.top - 0.045, 0.024), s.on(k * 0.2, s.top - 0.09, 0.019), s.on(k * 0.19, s.top - 0.14 - k * 0.01, 0.017)];
      return [{ geo: pipe([p, q, r], 0.0062, 8, 6), color: cord, bone: c }, { geo: blob(1), color: cord, at: r, scale: [0.0095, 0.014, 0.0095], bone: c }];
    }),
  ];
}

function jacket(body: Body, { base, dark, trim }: Dye): Part[] {
  const c = B.chest;
  const s = surface(body, true);
  const down = body === "man" ? 0 : -0.017;
  const split = body === "man" ? 0.3 : 0.29;
  const light = base === C.white ? C.teal : trim;
  return [
    { geo: s.shell(0, split, 0.012), color: base, bone: c },
    // Shoulders of another tone with piping along the seam.
    { geo: s.shell(split, 1, 0.012), color: dark, bone: c },
    { geo: s.shell(split - 0.006, split + 0.006, 0.0165), color: light, bone: c },
    { geo: s.band(-0.036, 0.024, 0.016), color: C.ink, bone: c },
    // High collar, open in front.
    { geo: cloth((u, v) => stand(u, v, 0.128), 22, 4), color: dark, at: [0, 0.425 + down, 0], bone: c },
    { geo: cloth((u, v) => stand(u, v, 0.116), 22, 4, true), color: light, at: [0, 0.425 + down, 0], bone: c },
    { geo: tube(0.09, 0.115, 0.05, 20), color: C.white, at: [0, 0.445 + down, 0], bone: c },
    { geo: s.patch([-0.05, 0.05], [0.0, s.top - 0.02], 0.017, 2, 12), color: C.white, finish: "metal", bone: c },
    { geo: chunk(0.014, 0.034, 0.012, 0.005), color: C.ink, finish: "plastic", at: s.on(0, s.top - 0.075, 0.024), turn: [-0.35, 0, 0], bone: c },
    ...both((k) => [{ geo: s.line([k * 0.62, 0.07], [k * 0.86, 0.15], 0.011, 0.0165, 4), color: C.ink, bone: c }]),
    { geo: s.patch([0.4, 0.72], [split - 0.05, split - 0.035], 0.0155, 4, 1), color: light, bone: c },
  ];
}
export const smooth = (t: number) => t * t * (3 - 2 * t);
/** 1 along the rim of a patch, 0 in its middle: sewn on there and loose elsewhere. */
const edge = (u: number, v: number) => Math.max(0, Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2 - 0.7) / 0.3;
/** Collar that stands up around the neck with a gap in front. */
const stand = (u: number, v: number, r: number): XYZ => {
  const a = 0.3 + u * (TURN - 0.6);
  const low = 0.85 + 0.15 * Math.min(1, Math.min(u, 1 - u) * 5);
  return [Math.sin(a) * (r - v * 0.012), v * 0.075 * low, Math.cos(a) * (r - v * 0.012) * 0.94];
};

const STUFF: Record<Outfit["top"]["id"], Finish> = { sweater: "knit", polo: "cloth", argyle: "knit", hoodie: "cloth", jacket: "cloth" };
const TOPS = { sweater, polo, argyle, hoodie, jacket };

export function topParts({ body, top }: Outfit): Part[] {
  return madeOf(STUFF[top.id], TOPS[top.id](body, DYES[top.dye]));
}

// ---- arms --------------------------------------------------------------------------

/**
 * Fist around something that lies along y, whose other end is at −y. The back of the hand looks away from the side of `s`. From there
 * the fingers go around over +z until their tips meet the palm, and the thumb lies along the grip on the side of −z.
 */
function fist(color: string, s: number, bone: number, k: number): Part[] {
  /** Around the grip: 0 is the back of the hand, a quarter of a turn further the knuckles, half a turn the palm. */
  const around = (a: number, r: number, y: number): XYZ => [-s * Math.cos(a) * r * k, y * k, Math.sin(a) * r * k];
  /** The tip of the forefinger lies hidden under the thumb. */
  const finger = (y: number, r: number, thick: number, to: number): Part[] => [
    { geo: pipe([around(-0.5, r * 0.45, y), ...[0.25, 0.95, 1.6, 2.25, 2.9, to].map((a) => around(a, r, y))], thick * k, 8, 6), color, bone },
    { geo: blob(to > 4 ? 0 : 1), color, at: around(to, r, y), scale: thick * k, bone },
  ];
  const thumb: XYZ[] = [[-s * 0.016, 0.03, -0.034], [-s * 0.004, 0.0, -0.045], [s * 0.004, -0.03, -0.046], [s * 0.004, -0.058, -0.038]].map(([x, y, z]) => [x * k, y * k, z * k]);
  return [
    { geo: block(0.084 * k, 0.108 * k, 0.082 * k, 0.8, 0.72, 12, 7), color, at: [-s * 0.005 * k, 0.004 * k, -0.007 * k], bone },
    // From the forefinger, which is next to the club head, to the little one.
    ...finger(-0.037, 0.0345, 0.0155, 4.25), ...finger(-0.0115, 0.038, 0.016, 3.85), ...finger(0.0145, 0.037, 0.0155, 3.5), ...finger(0.0385, 0.034, 0.014, 3.4),
    { geo: pipe(thumb, 0.0165 * k, 5, 7), color, bone },
    { geo: blob(1), color, at: thumb[3], scale: 0.0165 * k, bone },
  ];
}

/** Arms and sleeves. The glove is on the left hand, as with every right-handed player. */
export function armParts({ body, skin, top, glove }: Outfit): Part[] {
  const { upper, lower } = SIZES[body];
  const tone = SKINS[skin];
  const { base, dark, trim } = DYES[top.dye];
  /** Her arms and hands are a little slimmer. */
  const k = body === "man" ? 1 : 0.86;
  const long = top.id === "hoodie" || top.id === "jacket";
  const [sleeve, rim] = top.id === "polo" ? [base, trim] : top.id === "sweater" ? [C.shirt, base] : [C.shirt, C.white];
  return [[B.armL, B.foreL, B.handL, 1], [B.armR, B.foreR, B.handR, -1]].flatMap(([arm, fore, hand, s]) => {
    const worn = s > 0 && glove.id === "glove" ? DYES[glove.dye] : null;
    const cuff = top.id === "jacket" ? C.ink : dark;
    return madeOf("cloth", [
      ...(long
        ? [
            { geo: turned([[0.066 * k, -upper * 1.02], [0.079 * k, -upper * 0.8], [0.086 * k, -upper * 0.3], [0.088 * k, -0.012], [0.077 * k, 0.036], [0.046 * k, 0.066], [0, 0.076]], 18), color: top.id === "jacket" ? dark : base, bone: arm },
            { geo: blob(3), color: base, scale: 0.071 * k, bone: fore },
            { geo: turned([[0.062 * k, -lower * 0.82], [0.071 * k, -lower * 0.74], [0.074 * k, -lower * 0.4], [0.071 * k, 0]], 18), color: base, bone: fore },
            { geo: turned([[0.05 * k, -lower * 0.93], [0.057 * k, -lower * 0.915], [0.058 * k, -lower * 0.8], [0.05 * k, -lower * 0.78]], 18), color: cuff, bone: fore },
          ] as Part[]
        : [
            // Wide sleeves, the forearms are bare.
            { geo: turned([[0.095 * k, -upper * 0.79], [0.094 * k, -upper * 0.6], [0.088 * k, -upper * 0.2], [0.086 * k, -0.012], [0.074 * k, 0.036], [0.044 * k, 0.066], [0, 0.075]], 18), color: sleeve, bone: arm },
            { geo: tube(0.098 * k, 0.099 * k, 0.036, 18), color: rim, at: [0, -upper * 0.77, 0], bone: arm },
            { geo: capsule(0.054 * k, 0.053 * k, upper * 0.94, 14), color: tone.base, finish: "plain", bone: arm },
          ] as Part[]),
      { geo: capsule(0.053 * k, 0.045 * k, lower * 0.95, 14), color: tone.base, finish: "plain", bone: fore },
      ...(worn && !long ? [{ geo: tube(0.054 * k, 0.05 * k, 0.08, 16), color: worn.base, finish: "leather", at: [0, -lower * 0.92, 0], bone: fore } as Part] : []),
      ...madeOf(worn ? "leather" : "plain", fist(worn?.base ?? tone.base, s, hand, k === 1 ? 1 : 0.92)),
    ]);
  });
}

// ---- legs --------------------------------------------------------------------------

/** Middle of the hips. Everything around the waist is wider on her, for its size. */
function seat(color: string, body: Body): Part {
  return { geo: body === "man" ? block(0.43, 0.27, 0.35, 0.92, 0.84, 24, 12) : block(0.41, 0.25, 0.34, 0.95, 0.9, 24, 12), color, at: body === "man" ? undefined : [0, -0.012, 0], bone: B.hips };
}
function belt(body: Body, color = "#7a4c2e"): Part[] {
  const k = body === "man" ? 1 : 0.915;
  return [
    { geo: tube(0.217 * k, 0.215 * k, 0.042, 28), color, finish: "leather", at: [0, 0.03, 0], scale: [1, 1, 0.8], bone: B.hips },
    { geo: chunk(0.066, 0.056, 0.026, 0.01), color: C.yellow, finish: "metal", at: [0, 0.03, 0.174 * k], bone: B.hips },
  ];
}

/** Height of the skirt at both ends, from the middle of the hips. */
const SKIRT = { top: 0.05, hem: -0.215, pleats: 14 };
/** Skirt that hangs from the hips and goes along with both legs, each side with its own one. */
function skirt(body: Body, { base, dark, trim }: Dye): Part[] {
  const k = body === "man" ? 1.06 : 1;
  const bones = ([x, y]: XYZ): [number, number][] => {
    const down = Math.max(0, Math.min(1, (0.03 - y) / 0.16));
    const legs = smooth(down);
    const left = smooth(Math.max(0, Math.min(1, x / 0.24 + 0.5)));
    return [[B.hips, 1 - legs], [B.hemL, legs * left], [B.hemR, legs * (1 - left)]];
  };
  const place = (from: number, to: number, lift: number) => (u: number, v: number): XYZ => {
    const y = from + (to - from) * v;
    const down = Math.max(0, (SKIRT.top - y) / (SKIRT.top - SKIRT.hem));
    const a = u * TURN - Math.PI;
    const r = (0.187 + 0.082 * down ** 0.8 + 0.009 * down * Math.cos(a * SKIRT.pleats) + lift) * k;
    return [Math.sin(a) * r, y, Math.cos(a) * r * (0.82 + 0.06 * down)];
  };
  const { top, hem: low } = SKIRT;
  return [
    { geo: cloth(place(low + 0.03, top, 0), SKIRT.pleats * 4, 7), color: base, bones },
    { geo: cloth(place(low, low + 0.03, 0), SKIRT.pleats * 4, 1), color: trim, bones },
    { geo: cloth(place(low, top - 0.05, -0.006), SKIRT.pleats * 4, 5, true), color: dark, bones },
  ];
}

export function legParts({ body, skin, bottom, top }: Outfit): Part[] {
  const { thigh, shin } = SIZES[body];
  const tone = SKINS[skin];
  const dye = DYES[bottom.dye];
  const { base, dark } = dye;
  const k = body === "man" ? 1 : 0.86;
  const parts: Part[] = [seat(base, body)];
  if (bottom.id === "skirt") parts.push(...skirt(body, dye));
  else if (top.id === "sweater" || top.id === "argyle") parts.push(...belt(body, bottom.dye === "brown" ? C.ink : undefined));
  const socks = base === C.red ? C.teal : C.sock;
  for (const [leg, low] of [[B.thighL, B.shinL], [B.thighR, B.shinR]]) {
    const bare: Part[] = [
      { geo: capsule(0.088 * k, 0.07 * k, thigh * 0.98, 16), color: tone.base, finish: "plain", bone: leg },
      { geo: turned([[0.045 * k, -shin * 0.95], [0.052 * k, -shin * 0.8], [0.066 * k, -shin * 0.42], [0.063 * k, -shin * 0.14], [0.066 * k, 0]], 16), color: tone.base, finish: "plain", bone: low },
      { geo: tube(0.0615 * k, 0.053 * k, shin * 0.26, 16), color: C.white, finish: "knit", at: [0, -shin * 0.84, 0], bone: low },
      { geo: tube(0.064 * k, 0.0635 * k, 0.018, 16), color: dye.base === C.white ? C.red : base, finish: "knit", at: [0, -shin * 0.74, 0], bone: low },
    ];
    if (bottom.id === "knickers")
      parts.push(
        { geo: capsule(0.108 * (k + 0.06 * (1 - k)), 0.115 * k, thigh * 0.96, 18), color: base, bone: leg },
        // Baggy, gathered below the knee.
        { geo: blob(2), color: base, at: [0, -0.01, 0], scale: [0.121 * k, 0.105, 0.122 * k], bone: low },
        { geo: tube(0.078 * k, 0.076 * k, 0.036, 16), color: C.vest, at: [0, -0.092, 0], bone: low },
        { geo: tube(0.07 * k, 0.052 * k, shin * 0.68, 16), color: socks, finish: "knit", at: [0, -shin * 0.62, 0], bone: low },
        { geo: tube(0.0705 * k, 0.0655 * k, 0.036, 16), color: C.white, finish: "knit", at: [0, -shin * 0.6, 0], bone: low },
      );
    else if (bottom.id === "trousers")
      parts.push(
        { geo: capsule(0.108 * k, 0.092 * k, thigh * 0.98, 18), color: base, bone: leg },
        { geo: turned([[0.05 * k, -shin * 0.93], [0.081 * k, -shin * 0.95], [0.083 * k, -shin * 0.6], [0.09 * k, -shin * 0.2], [0.092 * k, 0]], 18), color: base, bone: low },
        // Turned up at the bottom.
        { geo: turned([[0.066 * k, -shin * 0.965], [0.0865 * k, -shin * 0.955], [0.0865 * k, -shin * 0.83], [0.07 * k, -shin * 0.815]], 18), color: dark, bone: low },
      );
    else if (bottom.id === "shorts")
      parts.push(
        ...bare,
        { geo: turned([[0.085 * k, -thigh * 0.8], [0.119 * k, -thigh * 0.82], [0.114 * k, -thigh * 0.4], [0.107 * k, 0], [0.08 * k, 0.06], [0, 0.09]], 18), color: base, bone: leg },
        { geo: turned([[0.09 * k, -thigh * 0.835], [0.122 * k, -thigh * 0.825], [0.121 * k, -thigh * 0.73], [0.1 * k, -thigh * 0.72]], 18), color: dark, bone: leg },
      );
    else
      parts.push(...bare, { geo: turned([[0.075 * k, -thigh * 0.42], [0.094 * k, -thigh * 0.4], [0.1 * k, 0], [0.07 * k, 0.05], [0, 0.07]], 16), color: dark, bone: leg });
  }
  return madeOf("cloth", parts);
}

/** Heavy shoes with a light toe and a thick sole. */
export function shoeParts({ body, shoes }: Outfit): Part[] {
  const { base } = DYES[shoes.dye];
  const [toe, sole] = shoes.dye === "brown" ? [C.white, "#5a3520"] : shoes.dye === "white" ? [C.shirt, C.metalDark] : [C.white, darker(base, 0.45)];
  const k = body === "man" ? 1 : 0.9;
  return [B.footL, B.footR].flatMap((bone): Part[] => madeOf("leather", [
    { geo: block(0.145 * k, 0.135, 0.22 * k, 0.9, 0.84, 18, 10), color: base, at: [0, -0.01, 0.005], bone },
    { geo: block(0.155 * k, 0.105, 0.185 * k, 0.92, 0.84, 18, 10), color: toe, at: [0, -0.026, 0.108 * k], bone },
    { geo: block(0.166 * k, 0.038, 0.305 * k, 0.88, 0.55, 22, 8), color: sole, finish: "rubber", at: [0, -0.059, 0.052 * k], bone },
    ...[0.05, 0.08].map((z, i): Part => ({ geo: chunk(0.068 * k, 0.014, 0.014, 0.006), color: shoes.dye === "white" ? C.ink : C.white, finish: "cloth", at: [0, 0.042 - i * 0.014, z * k], turn: [0.35, 0, 0], bone })),
  ]));
}

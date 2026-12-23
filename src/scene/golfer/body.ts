/** Model of the golfer: rounded parts, each tied to one bone. Bones have no hierarchy, the pose sets them all. */
import * as THREE from "three";
import { C } from "@/game/palette";
import { HEADS, headParts, hoselParts } from "../clubheads";
import { blob, buildRig, chunk, pillow, rough, slab, tube, turned, type Part, type XYZ } from "../shapes";

export const BONES = [
  "hips", "chest", "head", "armL", "armR", "foreL", "foreR", "handL", "handR", "thighL", "thighR", "shinL", "shinR", "footL", "footR",
  "grip", "shaft", "hosel", ...HEADS, "eyes", "browL", "browR", "smile", "laugh", "frown",
] as const;
export type BoneName = (typeof BONES)[number];
export const B = Object.fromEntries(BONES.map((n, i) => [n, i])) as Record<BoneName, number>;

/** `head` is how much larger than life the head is, everything on it follows. */
export const SIZE = { shoulder: 0.205, chest: 0.4, neck: 0.465, upper: 0.27, lower: 0.27, hip: 0.1, thigh: 0.29, shin: 0.28, ankle: 0.075, head: 1.2 };

const HALF = Math.PI / 2;
const both = (f: (s: number) => Part[]): Part[] => [1, -1].flatMap(f);
/** Block with a few faces and round corners, what the whole golfer is made of. */
const block = (x: number, y: number, z: number, side = 0.7, top = 0.72, across = 12, up = 7) => pillow(x, y, z, side, top, across, up);
const DARK_YELLOW = "#f2ae14";

/** Two dark eyes, thick eyebrows, a mouth. That is all the face needs. */
function face(): Part[] {
  const brow = (s: number, bone: number): Part => ({ geo: chunk(0.105, 0.032, 0.03, 0.01), color: C.hair, turn: [0, s * 0.3, 0], bone });
  const curve = (r: number, arc: number, flip: boolean) =>
    new THREE.TorusGeometry(r, 0.0125, 5, 9, arc).rotateZ(flip ? HALF - arc / 2 : -HALF - arc / 2);
  return [
    ...both((s) => [
      { geo: blob(2), color: C.ink, at: [s * 0.094, 0.283, 0.242], scale: [0.032, 0.049, 0.016], turn: [0, s * 0.3, 0], smooth: true, bone: B.eyes },
      { geo: blob(1), color: C.white, at: [s * 0.094 + 0.011, 0.304, 0.257], scale: [0.012, 0.014, 0.006], smooth: true, bone: B.eyes },
    ]),
    brow(1, B.browL), brow(-1, B.browR),
    // Mouths, only one of them is ever full size.
    { geo: curve(0.072, 1.9, false), color: "#8a3b2a", smooth: true, bone: B.smile },
    { geo: curve(0.055, 1.9, true), color: "#8a3b2a", smooth: true, bone: B.frown },
    { geo: new THREE.SphereGeometry(1, 12, 6, 0, 6.283, HALF, HALF), color: "#8a2f2a", at: [0, 0.026, 0], scale: [0.078, 0.078, 0.018], smooth: true, bone: B.laugh },
    { geo: slab(0.108, 0.022, 0.012, 0.005), color: C.white, at: [0, 0.013, 0.0125], smooth: true, bone: B.laugh },
    { geo: blob(1), color: "#f0857a", at: [0, -0.026, 0.01], scale: [0.036, 0.018, 0.012], smooth: true, bone: B.laugh },
  ];
}

function head(): Part[] {
  const h = B.head;
  const panel = (m: XYZ) => (Math.floor(((Math.atan2(m[0], m[2]) / 6.283 + 1) * 6) % 6) % 2 ? C.yellow : DARK_YELLOW);
  return [
    { geo: tube(0.078, 0.088, 0.1, 8), color: C.skinDark, bone: h },
    { geo: block(0.5, 0.44, 0.47, 0.8, 0.72, 14, 8), color: C.skin, at: [0, 0.225, 0.008], bone: h },
    { geo: block(0.08, 0.07, 0.075, 0.8, 0.8, 8, 5), color: C.skinDark, at: [0, 0.225, 0.252], bone: h },
    ...both((s) => [
      { geo: blob(1), color: C.cheek, at: [s * 0.156, 0.186, 0.196], scale: [0.044, 0.033, 0.016], turn: [0, s * 0.68, 0], bone: h },
      { geo: block(0.07, 0.13, 0.1, 0.8, 0.8, 8, 5), color: C.skin, at: [s * 0.254, 0.225, -0.005], bone: h },
      { geo: chunk(0.06, 0.19, 0.12, 0.022), color: C.hair, at: [s * 0.228, 0.3, 0.04], turn: [0.1, 0, 0], bone: h },
      { geo: rough(blob(1), 0.1, 4 + s), color: C.hair, at: [s * 0.135, 0.115, -0.17], scale: [0.105, 0.09, 0.085], bone: h },
    ]),
    // Ginger hair under the cap: one mass at the back and a lock over the forehead.
    { geo: block(0.54, 0.38, 0.42, 0.75, 0.7), color: C.hair, at: [0, 0.27, -0.06], bone: h },
    { geo: rough(blob(1), 0.1, 6), color: C.hair, at: [0, 0.1, -0.19], scale: [0.11, 0.095, 0.085], bone: h },
    { geo: chunk(0.15, 0.06, 0.07, 0.02), color: C.hair, at: [0.07, 0.392, 0.215], turn: [0.25, 0.25, -0.3], bone: h },
    // Flat cap of six panels in two tones, a peak and a button.
    { geo: turned([[0.27, -0.02], [0.305, 0.025], [0.3, 0.09], [0.215, 0.155], [0.07, 0.185], [0, 0.185]], 12), color: panel, at: [0, 0.385, -0.008], turn: [0.1, 0, 0], bone: h },
    { geo: turned([[0.262, -0.035], [0.281, -0.02], [0.281, 0.018], [0.262, 0.03]], 12), color: C.white, at: [0, 0.383, -0.004], turn: [0.1, 0, 0], bone: h },
    { geo: block(0.4, 0.05, 0.38, 0.85, 0.5, 14, 4), color: ["#d9950c", DARK_YELLOW, C.yellow], at: [0, 0.372, 0.2], turn: [0.2, 0, 0], bone: h },
    { geo: blob(1), color: C.red, at: [0, 0.572, -0.028], scale: [0.045, 0.035, 0.045], bone: h },
  ];
}

function torso(): Part[] {
  const c = B.chest;
  return [
    // Vest with one broad stripe, a ribbed hem and the shirt showing at the neck.
    { geo: turned([[0, 0.02], [0.2, 0.02], [0.216, 0.06], [0.218, 0.17]], 12), color: C.vest, scale: [1, 1, 0.78], bone: c },
    { geo: turned([[0.2185, 0.17], [0.2195, 0.255]], 12), color: C.shirt, scale: [1, 1, 0.78], bone: c },
    { geo: turned([[0.2185, 0.255], [0.212, 0.33], [0.185, 0.405], [0.12, 0.455], [0, 0.46]], 12), color: C.vest, scale: [1, 1, 0.78], bone: c },
    { geo: turned([[0.205, 0.005], [0.224, 0.015], [0.224, 0.06], [0.21, 0.068]], 12), color: C.vestDark, scale: [1, 1, 0.78], bone: c },
    { geo: tube(0.092, 0.125, 0.08, 8), color: C.shirt, at: [0, 0.452, 0.004], bone: c },
    ...both((s) => [
      { geo: chunk(0.115, 0.034, 0.07, 0.012), color: C.white, at: [s * 0.06, 0.446, 0.1], turn: [0.65, s * 0.35, -s * 0.5], bone: c },
      { geo: chunk(0.07, 0.062, 0.04, 0.014), color: C.red, at: [s * 0.04, 0.418, 0.146], turn: [-0.3, s * 0.2, s * 0.14], bone: c },
    ]),
    { geo: blob(0), color: "#c93d26", at: [0, 0.417, 0.158], scale: [0.022, 0.024, 0.018], bone: c },
    { geo: block(0.42, 0.26, 0.34, 0.8, 0.75), color: C.trousers, bone: B.hips },
    { geo: tube(0.217, 0.215, 0.042, 12), color: "#7a4c2e", at: [0, 0.03, 0], scale: [1, 1, 0.8], bone: B.hips },
    { geo: chunk(0.066, 0.056, 0.026, 0.01), color: C.yellow, at: [0, 0.03, 0.174], bone: B.hips },
  ];
}

/** Closed hand around something that lies along y, the thumb is on the side of `s`. */
function palm(color: string, dark: string, s: number, bone: number): Part[] {
  return [
    { geo: block(0.1, 0.112, 0.092, 0.75, 0.75, 9, 6), color, at: [0, -0.004, 0.002], bone },
    ...[0.03, 0, -0.03].map((y): Part => ({ geo: chunk(0.078, 0.027, 0.036, 0.009), color: y ? color : dark, at: [-s * 0.004, y, 0.04], bone })),
    { geo: chunk(0.034, 0.072, 0.034, 0.011), color, at: [s * 0.045, 0.022, 0.024], turn: [0.35, 0, s * 0.45], bone },
  ];
}

function limbs(): Part[] {
  const parts: Part[] = [];
  const { upper, lower, thigh, shin } = SIZE;
  for (const [arm, fore, hand, glove] of [[B.armL, B.foreL, B.handL, true], [B.armR, B.foreR, B.handR, false]] as const)
    parts.push(
      // Wide sleeves, the forearms are bare.
      { geo: blob(1), color: C.shirt, at: [0, -0.015, 0], scale: [0.086, 0.088, 0.086], bone: arm },
      { geo: tube(0.08, 0.092, upper * 0.74, 8), color: C.shirt, at: [0, -upper * 0.4, 0], bone: arm },
      { geo: tube(0.096, 0.096, 0.034, 8), color: C.vest, at: [0, -upper * 0.77, 0], bone: arm },
      { geo: tube(0.054, 0.052, upper * 0.36, 7), color: C.skin, at: [0, -upper * 0.86, 0], bone: arm },
      { geo: blob(1), color: C.skin, scale: 0.054, bone: fore },
      { geo: tube(0.053, 0.044, lower * 0.95, 7), color: C.skin, at: [0, -lower * 0.48, 0], bone: fore },
      ...(glove ? [{ geo: tube(0.054, 0.05, 0.05, 7), color: C.white, at: [0, -lower * 0.86, 0], bone: fore } as Part] : []),
      ...palm(glove ? C.white : C.skin, glove ? "#e3ebe4" : C.skinDark, glove ? 1 : -1, hand),
    );
  for (const [leg, low, foot] of [[B.thighL, B.shinL, B.footL], [B.thighR, B.shinR, B.footR]] as const)
    parts.push(
      { geo: blob(1), color: C.trousers, at: [0, -0.02, 0], scale: [0.112, 0.095, 0.116], bone: leg },
      { geo: tube(0.106, 0.114, thigh * 0.94, 8), color: C.trousers, at: [0, -thigh * 0.5, 0], bone: leg },
      // Baggy knickerbockers gathered below the knee.
      { geo: blob(1), color: C.trousers, at: [0, -0.01, 0], scale: [0.121, 0.105, 0.122], bone: low },
      { geo: tube(0.078, 0.076, 0.036, 8), color: C.vest, at: [0, -0.092, 0], bone: low },
      { geo: tube(0.07, 0.052, shin * 0.68, 8), color: C.sock, at: [0, -shin * 0.62, 0], bone: low },
      { geo: tube(0.0705, 0.0655, 0.036, 8), color: C.white, at: [0, -shin * 0.6, 0], bone: low },
      // Heavy shoes with a light toe and a thick sole.
      { geo: block(0.14, 0.13, 0.215, 0.75, 0.7, 10, 6), color: C.shoe, at: [0, -0.01, 0.005], bone: foot },
      { geo: block(0.15, 0.1, 0.175, 0.75, 0.7, 10, 6), color: C.white, at: [0, -0.026, 0.108], bone: foot },
      { geo: block(0.164, 0.034, 0.3, 0.7, 0.35, 12, 4), color: "#5a3520", at: [0, -0.059, 0.052], bone: foot },
      ...[0.05, 0.08].map((z, i): Part => ({ geo: chunk(0.068, 0.014, 0.014, 0.004), color: C.white, at: [0, 0.042 - i * 0.014, z], turn: [0.35, 0, 0], bone: foot })),
    );
  return parts;
}

/** Clubs point down along −y from the hands. The toe looks to +z, the face to +x. */
function clubs(): Part[] {
  return [
    { geo: turned([[0, -0.15], [0.0125, -0.15], [0.0135, -0.05], [0.0165, 0.09], [0.0185, 0.1], [0.0185, 0.113], [0.012, 0.12], [0, 0.12]], 12), color: C.ink, soft: true, bone: B.grip },
    { geo: tube(0.0192, 0.0192, 0.012, 12), color: C.red, at: [0, 0.103, 0], smooth: true, bone: B.grip },
    { geo: tube(0.0145, 0.0138, 0.01, 12), color: C.red, at: [0, -0.146, 0], smooth: true, bone: B.grip },
    // One metre long, stretched to the length of each club.
    { geo: tube(0.0095, 0.0078, 1, 8), color: C.metal, at: [0, -0.5, 0], smooth: true, bone: B.shaft },
    ...hoselParts().map((p) => ({ ...p, bone: B.hosel })),
    ...HEADS.flatMap((h) => headParts[h]().map((p) => ({ ...p, bone: B[h] }))),
  ];
}

export function golferGeometry(): THREE.BufferGeometry {
  // The eyes and all of the head are drawn at the usual size, only their bones know how large they are to be.
  return buildRig([...torso(), ...head(), ...face(), ...limbs(), ...clubs()]);
}

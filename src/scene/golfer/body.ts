/** Model of the golfer: rounded parts, each tied to one bone. Bones have no hierarchy, the pose sets them all. */
import * as THREE from "three";
import { C } from "@/game/palette";
import { HEADS, headParts, hoselParts } from "../clubheads";
import { blob, buildRig, pillow, pipe, rough, slab, tube, turned, type Part } from "../shapes";

export const BONES = [
  "hips", "chest", "head", "armL", "armR", "foreL", "foreR", "handL", "handR", "thighL", "thighR", "shinL", "shinR", "footL", "footR",
  "grip", "shaft", "hosel", ...HEADS, "eyes", "browL", "browR", "smile", "laugh", "frown",
] as const;
export type BoneName = (typeof BONES)[number];
export const B = Object.fromEntries(BONES.map((n, i) => [n, i])) as Record<BoneName, number>;

export const SIZE = { shoulder: 0.205, chest: 0.4, neck: 0.47, upper: 0.27, lower: 0.27, hip: 0.1, thigh: 0.29, shin: 0.28, ankle: 0.075 };

const HALF = Math.PI / 2;
const ball = (detail = 2) => blob(detail);

function face(): Part[] {
  const eye = (s: number): Part[] => [
    { geo: ball(), color: C.white, at: [s * 0.088, 0.29, 0.222], scale: [0.05, 0.066, 0.026], smooth: true, bone: B.eyes },
    { geo: ball(), color: C.ink, at: [s * 0.083, 0.287, 0.241], scale: [0.029, 0.042, 0.014], smooth: true, bone: B.eyes },
    { geo: ball(1), color: C.white, at: [s * 0.083 + 0.011, 0.305, 0.253], scale: 0.0105, smooth: true, bone: B.eyes },
  ];
  const brow = (s: number, bone: number): Part => ({
    geo: new THREE.CapsuleGeometry(0.0145, 0.07, 3, 7), color: C.hair, turn: [0, s * 0.32, HALF], smooth: true, bone,
  });
  const curve = (r: number, arc: number, flip: boolean) =>
    new THREE.TorusGeometry(r, 0.0105, 5, 10, arc).rotateZ(flip ? HALF - arc / 2 : -HALF - arc / 2);
  return [
    ...eye(1), ...eye(-1), brow(1, B.browL), brow(-1, B.browR),
    // Mouths, only one of them is ever full size.
    { geo: curve(0.075, 1.9, false), color: "#8a3b2a", smooth: true, bone: B.smile },
    { geo: curve(0.055, 1.9, true), color: "#8a3b2a", smooth: true, bone: B.frown },
    { geo: new THREE.SphereGeometry(1, 12, 6, 0, 6.283, HALF, HALF), color: "#8a2f2a", at: [0, 0.026, 0], scale: [0.075, 0.075, 0.018], smooth: true, bone: B.laugh },
    { geo: slab(0.1, 0.018, 0.012, 0.005), color: C.white, at: [0, 0.013, 0.0125], smooth: true, bone: B.laugh },
    { geo: ball(1), color: "#e8776a", at: [0, -0.026, 0.01], scale: [0.036, 0.018, 0.012], smooth: true, bone: B.laugh },
  ];
}

function head(): Part[] {
  const skin = C.skin;
  const h = B.head;
  const parts: Part[] = [
    { geo: tube(0.075, 0.085, 0.1, 10), color: C.skinDark, smooth: true, bone: h },
    { geo: ball(3), color: skin, at: [0, 0.25, 0.012], scale: [0.25, 0.245, 0.235], smooth: true, bone: h },
    // A generous chin and round cheeks.
    { geo: ball(), color: skin, at: [0, 0.12, 0.07], scale: [0.175, 0.12, 0.165], smooth: true, bone: h },
    { geo: ball(), color: C.cheek, at: [0.147, 0.195, 0.172], scale: [0.046, 0.034, 0.022], turn: [0, 0.65, 0], smooth: true, bone: h },
    { geo: ball(), color: C.cheek, at: [-0.147, 0.195, 0.172], scale: [0.046, 0.034, 0.022], turn: [0, -0.65, 0], smooth: true, bone: h },
    { geo: ball(), color: C.skinDark, at: [0, 0.228, 0.262], scale: [0.05, 0.045, 0.05], smooth: true, bone: h },
    { geo: ball(), color: skin, at: [0.25, 0.24, 0], scale: [0.034, 0.06, 0.045], smooth: true, bone: h },
    { geo: ball(), color: skin, at: [-0.25, 0.24, 0], scale: [0.034, 0.06, 0.045], smooth: true, bone: h },
    // Ears have an inside.
    { geo: ball(1), color: C.skinDark, at: [0.268, 0.24, 0.008], scale: [0.02, 0.036, 0.026], smooth: true, bone: h },
    { geo: ball(1), color: C.skinDark, at: [-0.268, 0.24, 0.008], scale: [0.02, 0.036, 0.026], smooth: true, bone: h },
    // Ginger hair under the cap: one mass and a few locks.
    { geo: rough(ball(3), 0.02, 2), color: C.hair, at: [0, 0.275, -0.035], scale: [0.262, 0.215, 0.23], soft: true, bone: h },
    ...[1, -1].flatMap((s): Part[] => [
      { geo: ball(), color: C.hair, at: [s * 0.226, 0.285, 0.06], scale: [0.036, 0.085, 0.05], turn: [0.15, 0, 0], smooth: true, bone: h },
      { geo: ball(), color: C.hair, at: [s * 0.13, 0.125, -0.165], scale: [0.085, 0.08, 0.075], turn: [0.4, 0, s * 0.35], smooth: true, bone: h },
    ]),
    { geo: ball(), color: C.hair, at: [0, 0.115, -0.185], scale: [0.095, 0.085, 0.075], turn: [0.45, 0, 0], smooth: true, bone: h },
    { geo: ball(), color: C.hair, at: [0.07, 0.398, 0.205], scale: [0.07, 0.032, 0.045], turn: [0.3, 0.2, -0.3], smooth: true, bone: h },
    { geo: ball(1), color: C.hair, at: [0.005, 0.4, 0.222], scale: [0.045, 0.026, 0.034], turn: [0.3, 0, 0.25], smooth: true, bone: h },
    // Flat cap with seams, a band, a peak and a button.
    {
      geo: new THREE.SphereGeometry(1, 28, 9, 0, 6.283, 0, HALF * 1.12), color: C.yellow,
      at: [0, 0.385, -0.01], scale: [0.3, 0.145, 0.295], turn: [0.1, 0, 0], soft: true, bone: h,
    },
    { geo: tube(0.262, 0.257, 0.05, 28), color: "#e0a10f", at: [0, 0.382, 0.004], turn: [0.1, 0, 0], smooth: true, bone: h },
    { geo: ball(), color: C.red, at: [0, 0.535, -0.02], scale: [0.034, 0.026, 0.034], smooth: true, bone: h },
    { geo: pillow(0.37, 0.036, 0.36, 0.9, 0.6, 26, 6), color: "#f3b41c", at: [0, 0.366, 0.185], turn: [0.2, 0, 0], soft: true, bone: h },
  ];
  for (let i = 0; i < 4; i++)
    parts.push({
      geo: new THREE.TorusGeometry(1, 0.011, 5, 26, Math.PI), color: "#e0a10f",
      at: [0, 0.387, -0.01], scale: [0.303, 0.148, 0.298], turn: [0.1, i * (Math.PI / 4), 0], bone: h,
    });
  return parts;
}

function torso(): Part[] {
  const c = B.chest;
  const parts: Part[] = [
    { geo: ball(3), color: C.vest, at: [0, 0.23, 0], scale: [0.215, 0.255, 0.158], smooth: true, bone: c },
    { geo: tube(0.198, 0.206, 0.12, 24), color: C.vest, at: [0, 0.085, 0], scale: [1, 1, 0.76], smooth: true, bone: c },
    { geo: tube(0.211, 0.211, 0.045, 24), color: C.vestDark, at: [0, 0.042, 0], scale: [1, 1, 0.76], smooth: true, bone: c },
    { geo: tube(0.09, 0.115, 0.07, 12), color: C.shirt, at: [0, 0.455, 0.004], smooth: true, bone: c },
    // Collar and the open neck of the vest.
    { geo: slab(0.1, 0.024, 0.066, 0.011, 2), color: C.white, at: [0.056, 0.446, 0.1], turn: [0.65, 0.35, -0.5], smooth: true, bone: c },
    { geo: slab(0.1, 0.024, 0.066, 0.011, 2), color: C.white, at: [-0.056, 0.446, 0.1], turn: [0.65, -0.35, 0.5], smooth: true, bone: c },
    { geo: new THREE.ConeGeometry(0.066, 0.13, 3), color: C.shirt, at: [0, 0.375, 0.118], turn: [Math.PI - 0.42, 0, 0], scale: [1, 1, 0.36], bone: c },
    // Ribbed edge of the neck, meets in a V.
    { geo: pipe([[0.1, 0.44, 0.075], [0.066, 0.385, 0.125], [0.012, 0.305, 0.155]], 0.011, 8, 6), color: C.vestDark, smooth: true, bone: c },
    { geo: pipe([[-0.1, 0.44, 0.075], [-0.066, 0.385, 0.125], [-0.012, 0.305, 0.155]], 0.011, 8, 6), color: C.vestDark, smooth: true, bone: c },
    // Bow tie.
    { geo: pillow(0.06, 0.05, 0.03, 0.6, 0.7, 12, 6), color: C.red, at: [0.032, 0.425, 0.142], turn: [-0.3, 0.2, 0.12], soft: true, bone: c },
    { geo: pillow(0.06, 0.05, 0.03, 0.6, 0.7, 12, 6), color: C.red, at: [-0.032, 0.425, 0.142], turn: [-0.3, -0.2, -0.12], soft: true, bone: c },
    { geo: ball(1), color: C.red, at: [0, 0.424, 0.152], scale: [0.016, 0.018, 0.014], smooth: true, bone: c },
  ];
  // Argyle: rows of diamonds that follow the belly.
  for (const [row, y] of [[0, 0.265], [1, 0.155]] as const)
    for (let i = -2; i <= 2; i++) {
      const a = (i + (row ? 0.5 : 0)) * 0.44;
      if (Math.abs(a) > 1) continue;
      parts.push({
        geo: new THREE.OctahedronGeometry(1, 0), color: (i + row) % 2 ? C.yellow : C.shirt,
        at: [Math.sin(a) * 0.21, y, Math.cos(a) * 0.155], scale: [0.036, 0.055, 0.009], turn: [0, a * 1.15, 0], bone: c,
      });
    }
  parts.push(
    { geo: ball(), color: C.trousers, scale: [0.205, 0.13, 0.165], smooth: true, bone: B.hips },
    { geo: tube(0.211, 0.209, 0.038, 24), color: "#6b432b", at: [0, 0.03, 0], scale: [1, 1, 0.8], smooth: true, bone: B.hips },
    { geo: slab(0.058, 0.048, 0.02, 0.008), color: C.yellow, at: [0, 0.03, 0.168], smooth: true, bone: B.hips },
    { geo: slab(0.032, 0.024, 0.022, 0.005), color: "#6b432b", at: [0, 0.03, 0.169], smooth: true, bone: B.hips },
  );
  return parts;
}

/** Closed hand around something that lies along y, the thumb is on the side of `s`. */
function palm(color: string, dark: string, s: number, bone: number): Part[] {
  return [
    { geo: pillow(0.082, 0.1, 0.07, 0.75, 0.75, 14, 8), color, at: [0, -0.005, -0.006], soft: true, bone },
    ...[0.034, 0.011, -0.012, -0.034].map((y): Part => ({
      geo: new THREE.CapsuleGeometry(0.0125, 0.05, 3, 8), color, at: [-s * 0.004, y, 0.036], turn: [0, 0, HALF], smooth: true, bone,
    })),
    ...[0.0225, 0, -0.023].map((y): Part => ({ geo: slab(0.05, 0.003, 0.006, 0.001), color: dark, at: [-s * 0.004, y, 0.046], smooth: true, bone })),
    { geo: new THREE.CapsuleGeometry(0.0145, 0.034, 3, 8), color, at: [s * 0.036, 0.022, 0.022], turn: [0.35, 0, s * 0.45], smooth: true, bone },
  ];
}

function limbs(): Part[] {
  const parts: Part[] = [];
  const { upper, lower, thigh, shin } = SIZE;
  for (const [arm, fore, hand, glove] of [[B.armL, B.foreL, B.handL, true], [B.armR, B.foreR, B.handR, false]] as const)
    parts.push(
      { geo: ball(), color: C.shirt, at: [0, -0.02, 0], scale: [0.078, 0.082, 0.078], smooth: true, bone: arm },
      { geo: tube(0.074, 0.08, upper * 0.72, 10), color: C.shirt, at: [0, -upper * 0.4, 0], smooth: true, bone: arm },
      { geo: tube(0.083, 0.083, 0.026, 10), color: C.vest, at: [0, -upper * 0.75, 0], smooth: true, bone: arm },
      { geo: tube(0.05, 0.048, upper * 0.4, 9), color: C.skin, at: [0, -upper * 0.86, 0], smooth: true, bone: arm },
      { geo: ball(1), color: C.skin, scale: 0.05, smooth: true, bone: fore },
      { geo: tube(0.049, 0.039, lower * 0.95, 9), color: C.skin, at: [0, -lower * 0.48, 0], smooth: true, bone: fore },
      ...(glove ? [{ geo: tube(0.046, 0.044, 0.05, 9), color: C.white, at: [0, -lower * 0.86, 0], smooth: true, bone: fore } as Part] : []),
      ...palm(glove ? C.white : C.skin, glove ? "#dfe8e2" : C.skinDark, glove ? 1 : -1, hand),
    );
  for (const [leg, low, foot] of [[B.thighL, B.shinL, B.footL], [B.thighR, B.shinR, B.footR]] as const)
    parts.push(
      { geo: ball(1), color: C.trousers, at: [0, -0.02, 0], scale: [0.105, 0.09, 0.11], smooth: true, bone: leg },
      { geo: tube(0.103, 0.108, thigh * 0.92, 11), color: C.trousers, at: [0, -thigh * 0.5, 0], smooth: true, bone: leg },
      // Baggy knickerbockers gathered below the knee.
      { geo: ball(), color: C.trousers, at: [0, -0.01, 0], scale: [0.112, 0.1, 0.114], smooth: true, bone: low },
      { geo: tube(0.07, 0.07, 0.03, 11), color: C.vest, at: [0, -0.088, 0], smooth: true, bone: low },
      { geo: tube(0.066, 0.046, shin * 0.68, 11), color: C.sock, at: [0, -shin * 0.62, 0], smooth: true, bone: low },
      { geo: tube(0.0655, 0.0625, 0.022, 11), color: C.white, at: [0, -shin * 0.49, 0], smooth: true, bone: low },
      { geo: tube(0.0615, 0.0585, 0.022, 11), color: C.white, at: [0, -shin * 0.66, 0], smooth: true, bone: low },
      // Two-tone shoes with laces, a heel and a welt.
      { geo: pillow(0.122, 0.125, 0.2, 0.8, 0.75, 18, 8), color: C.shoe, at: [0, -0.012, 0.01], soft: true, bone: foot },
      { geo: pillow(0.128, 0.088, 0.17, 0.8, 0.75, 18, 8), color: C.white, at: [0, -0.028, 0.095], soft: true, bone: foot },
      { geo: pillow(0.122, 0.074, 0.075, 0.8, 0.75, 16, 8), color: C.shoe, at: [0, -0.034, 0.151], soft: true, bone: foot },
      { geo: pillow(0.14, 0.026, 0.286, 0.72, 0.4, 22, 4), color: "#4b2c1c", at: [0, -0.063, 0.052], soft: true, bone: foot },
      { geo: slab(0.1, 0.02, 0.08, 0.008), color: "#4b2c1c", at: [0, -0.068, -0.045], smooth: true, bone: foot },
      ...[0.062, 0.084, 0.106].map((z, i): Part => ({ geo: slab(0.056, 0.007, 0.008, 0.003), color: C.shoe, at: [0, 0.018 - i * 0.0065, z], turn: [0.3, 0, 0], smooth: true, bone: foot })),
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
  return buildRig([...torso(), ...head(), ...face(), ...limbs(), ...clubs()]);
}

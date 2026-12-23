/** Model of the golfer: rounded low-poly parts, each tied to one bone. Bones have no hierarchy, the pose sets them all. */
import * as THREE from "three";
import { C } from "@/game/palette";
import { blob, box, buildRig, rough, tube, type Part, type XYZ } from "../shapes";

export const BONES = [
  "hips", "chest", "head", "armL", "armR", "foreL", "foreR", "handL", "handR", "thighL", "thighR", "shinL", "shinR", "footL", "footR",
  "grip", "shaft", "driver", "iron", "putter", "eyes", "browL", "browR", "smile", "laugh", "frown",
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
    { geo: box(0.118, 0.018, 0.012), color: C.white, at: [0, 0.018, 0.009], bone: B.laugh },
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
    // Ginger hair under the cap.
    { geo: rough(ball(), 0.08, 2), color: C.hair, at: [0, 0.275, -0.035], scale: [0.262, 0.215, 0.23], bone: h },
    { geo: rough(blob(1), 0.12, 3), color: C.hair, at: [0.225, 0.29, 0.06], scale: [0.04, 0.085, 0.05], bone: h },
    { geo: rough(blob(1), 0.12, 4), color: C.hair, at: [-0.225, 0.29, 0.06], scale: [0.04, 0.085, 0.05], bone: h },
    { geo: rough(blob(1), 0.14, 5), color: C.hair, at: [0, 0.12, -0.19], scale: [0.17, 0.09, 0.07], bone: h },
    { geo: rough(blob(1), 0.12, 6), color: C.hair, at: [0.06, 0.405, 0.2], scale: [0.08, 0.035, 0.05], turn: [0.3, 0.2, -0.25], bone: h },
    // Flat cap with seams, a peak and a button.
    {
      geo: new THREE.SphereGeometry(1, 16, 6, 0, 6.283, 0, HALF * 1.12), color: C.yellow,
      at: [0, 0.385, -0.01], scale: [0.3, 0.145, 0.295], turn: [0.1, 0, 0], bone: h,
    },
    { geo: tube(0.262, 0.257, 0.05, 16), color: "#e0a10f", at: [0, 0.382, 0.004], turn: [0.1, 0, 0], smooth: true, bone: h },
    { geo: ball(1), color: C.red, at: [0, 0.535, -0.02], scale: [0.034, 0.026, 0.034], smooth: true, bone: h },
    {
      geo: new THREE.SphereGeometry(1, 14, 4, 0, 6.283, 0, HALF), color: "#f3b41c",
      at: [0, 0.362, 0.2], scale: [0.185, 0.034, 0.155], turn: [0.2, 0, 0], smooth: true, bone: h,
    },
  ];
  for (let i = 0; i < 4; i++)
    parts.push({
      geo: new THREE.TorusGeometry(1, 0.012, 4, 14, Math.PI), color: "#e0a10f",
      at: [0, 0.387, -0.01], scale: [0.303, 0.148, 0.298], turn: [0.1, i * (Math.PI / 4), 0], bone: h,
    });
  return parts;
}

function torso(): Part[] {
  const c = B.chest;
  const parts: Part[] = [
    { geo: ball(3), color: C.vest, at: [0, 0.23, 0], scale: [0.215, 0.255, 0.158], smooth: true, bone: c },
    { geo: tube(0.198, 0.206, 0.13, 16), color: C.vest, at: [0, 0.07, 0], scale: [1, 1, 0.76], smooth: true, bone: c },
    { geo: tube(0.211, 0.211, 0.045, 16), color: C.vestDark, at: [0, 0.025, 0], scale: [1, 1, 0.76], smooth: true, bone: c },
    { geo: tube(0.09, 0.115, 0.07, 12), color: C.shirt, at: [0, 0.455, 0.004], smooth: true, bone: c },
    // Collar and the open neck of the vest.
    { geo: box(0.085, 0.022, 0.06), color: C.shirt, at: [0.056, 0.44, 0.1], turn: [0.65, 0.35, -0.5], bone: c },
    { geo: box(0.085, 0.022, 0.06), color: C.shirt, at: [-0.056, 0.44, 0.1], turn: [0.65, -0.35, 0.5], bone: c },
    { geo: new THREE.ConeGeometry(0.066, 0.13, 3), color: C.shirt, at: [0, 0.375, 0.118], turn: [Math.PI - 0.42, 0, 0], scale: [1, 1, 0.36], bone: c },
    { geo: box(0.036, 0.09, 0.016), color: C.red, at: [0, 0.385, 0.142], turn: [-0.35, 0, 0], bone: c },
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
    { geo: tube(0.206, 0.206, 0.036, 16), color: "#6b432b", at: [0, 0.052, 0], scale: [1, 1, 0.78], smooth: true, bone: B.hips },
    { geo: box(0.055, 0.045, 0.02), color: C.yellow, at: [0, 0.052, 0.163], bone: B.hips },
  );
  return parts;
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
      { geo: ball(), color: glove ? C.white : C.skin, scale: [0.055, 0.06, 0.05], smooth: true, bone: hand },
      { geo: ball(1), color: glove ? C.white : C.skin, at: [0.03, 0.02, 0.03], scale: [0.02, 0.036, 0.02], smooth: true, bone: hand },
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
      { geo: ball(), color: C.shoe, at: [0, -0.02, 0.045], scale: [0.062, 0.052, 0.115], smooth: true, bone: foot },
      { geo: ball(), color: C.white, at: [0, -0.018, 0.095], scale: [0.0635, 0.05, 0.05], smooth: true, bone: foot },
      { geo: ball(1), color: C.shoe, at: [0, -0.012, 0.135], scale: [0.05, 0.042, 0.034], smooth: true, bone: foot },
      { geo: box(0.115, 0.022, 0.23), color: C.shirt, at: [0, -0.064, 0.045], bone: foot },
    );
  return parts;
}

/** Clubs point down along −y from the hands. The toe looks to +z, the face to +x. */
function clubs(): Part[] {
  const at = (x: number, y: number, z: number): XYZ => [x, y, z];
  return [
    { geo: tube(0.0165, 0.0125, 0.25, 7), color: C.ink, at: at(0, -0.02, 0), smooth: true, bone: B.grip },
    { geo: tube(0.018, 0.018, 0.02, 7), color: C.red, at: at(0, 0.105, 0), smooth: true, bone: B.grip },
    // One metre long, stretched to the length of each club.
    { geo: tube(0.0095, 0.0075, 1, 6), color: C.metal, at: at(0, -0.5, 0), smooth: true, bone: B.shaft },
    { geo: ball(), color: C.red, at: at(-0.03, 0.036, 0.035), scale: [0.066, 0.036, 0.062], smooth: true, bone: B.driver },
    { geo: box(0.018, 0.05, 0.105), color: C.ink, at: at(0.03, 0.03, 0.035), bone: B.driver },
    { geo: tube(0.013, 0.011, 0.07, 6), color: C.ink, at: at(0, 0.055, 0), bone: B.driver },
    { geo: box(0.016, 0.052, 0.09), color: C.metal, at: at(0.004, 0.03, 0.036), turn: [-0.14, 0, 0.3], bone: B.iron },
    { geo: box(0.022, 0.014, 0.088), color: C.metalDark, at: at(0.002, 0.008, 0.036), bone: B.iron },
    { geo: tube(0.012, 0.01, 0.07, 6), color: C.metalDark, at: at(0, 0.05, 0), bone: B.iron },
    { geo: box(0.042, 0.032, 0.135), color: C.ink, at: at(0, 0.02, 0.02), bone: B.putter },
    { geo: box(0.05, 0.014, 0.03), color: C.yellow, at: at(-0.006, 0.034, 0.02), bone: B.putter },
  ];
}

export function golferGeometry(): THREE.BufferGeometry {
  return buildRig([...torso(), ...head(), ...face(), ...limbs(), ...clubs()]);
}

/**
 * Club heads, the same ones in the hands of the golfer and in the bag. The shaft ends at the origin and comes from +y,
 * the sole lies at y = 0, the toe looks to +z and the face to +x.
 */
import * as THREE from "three";
import type { ClubId } from "@/game/clubs";
import { C } from "@/game/palette";
import { blob, plate, slab, tube, type Part } from "./shapes";

export const HEADS = ["driver", "wood", "iron", "wedge", "putter"] as const;
export type Head = (typeof HEADS)[number];
export const headOf = (club: ClubId): Head =>
  club === "driver" ? "driver" : club.startsWith("wood") || club === "hybrid" ? "wood" : club.startsWith("iron") ? "iron" : club === "putter" ? "putter" : "wedge";

/** Big and round behind a flat face, low at the back: `upper` gives the crown, otherwise the sole. */
function bulb(upper: boolean): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 18, 6, 0, Math.PI * 2, upper ? 0 : Math.PI / 2, Math.PI / 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const back = Math.max(0, -x);
    p.setXYZ(i, x > 0 ? 0.42 * Math.tanh(x * 2.4) : x * 1.15, upper ? Math.max(0, y) ** 0.8 * (1 - 0.35 * back) : y * 0.62, z * (1 - 0.16 * back));
  }
  return g;
}

/** Driver and fairway woods. `s` is half of the length from heel to toe. */
function wood(s: number, crown: string, mark: string): Part[] {
  const h = s * 0.42;
  const z = s * 0.62;
  return [
    { geo: bulb(true), color: crown, at: [-0.012, h, z], scale: [s, s * 0.56, s], soft: true },
    { geo: bulb(false), color: C.ink, at: [-0.012, h, z], scale: [s * 1.004, h / 0.62, s * 1.004], soft: true },
    { geo: slab(0.014, s * 0.74, s * 1.42, 0.014), color: C.metal, at: [-0.012 + s * 0.41, h * 1.06, z], turn: [0, 0, 0.17], smooth: true },
    ...[-0.18, 0.06, 0.3].map((y): Part => ({ geo: slab(0.004, 0.004, s * 0.8, 0.001), color: C.metalDark, at: [-0.003 + s * (0.415 - y * 0.18), h + y * s, z], smooth: true })),
    // Aiming mark on the crown.
    { geo: slab(s * 0.24, 0.006, 0.008, 0.002), color: mark, at: [s * 0.02, h + s * 0.545, z], turn: [0, 0, -0.16], smooth: true },
  ];
}

/** Blade seen from the front, x runs from the heel to the toe. */
function blade(long: number, heel: number, toe: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.012, 0.004);
  s.quadraticCurveTo(long * 0.45, -0.008, long * 0.82, 0.004);
  s.quadraticCurveTo(long * 1.04, 0.012, long, toe * 0.72);
  s.quadraticCurveTo(long * 0.96, toe * 1.06, long * 0.76, toe);
  s.lineTo(0.02, heel);
  s.quadraticCurveTo(-0.004, heel * 0.94, -0.012, heel * 0.7);
  s.lineTo(-0.012, 0.004);
  return s;
}

function iron(long: number, heel: number, toe: number, loft: number, sole: number, back: string): Part[] {
  /** The outline is drawn in x and y, the face has to look to +x and lean back by the loft. */
  const lay = (g: THREE.BufferGeometry, off: number) => g.rotateY(-Math.PI / 2).translate(off, 0, 0).rotateZ(loft);
  const grooves = [0.24, 0.38, 0.52, 0.66].map((k): Part => ({
    geo: lay(slab(long * (0.66 - 0.42 * k), 0.0028, 0.003, 0.0008).translate(long * (0.47 + 0.24 * k), toe * k, 0), 0.0098), color: C.metalDark, smooth: true,
  }));
  return [
    { geo: lay(plate(blade(long, heel, toe), 0.018, 0.005, 7), 0), color: C.metal, soft: true },
    ...grooves,
    // Muscle at the back and a sole that gets wider with the loft.
    { geo: lay(slab(long * 0.62, toe * 0.36, 0.012, 0.005).translate(long * 0.48, toe * 0.36, 0), -0.012), color: back, smooth: true },
    { geo: slab(sole, 0.012, long * 0.9, 0.006), color: C.metalDark, at: [-sole * 0.32, 0.004, long * 0.42], smooth: true },
  ];
}

function putter(): Part[] {
  const body = new THREE.Shape();
  body.moveTo(0.022, -0.062);
  body.lineTo(0.022, 0.062);
  body.lineTo(-0.012, 0.062);
  body.absarc(-0.012, 0, 0.062, Math.PI / 2, (3 * Math.PI) / 2, false);
  body.lineTo(0.022, -0.062);
  // The outline lies on the ground: its y becomes −z.
  const flat = plate(body, 0.034, 0.006, 8).rotateX(-Math.PI / 2);
  return [
    { geo: flat, color: C.ink, at: [-0.004, 0.019, 0.026], soft: true },
    { geo: slab(0.008, 0.03, 0.116, 0.004), color: C.metal, at: [0.017, 0.019, 0.026], smooth: true },
    { geo: slab(0.056, 0.006, 0.01, 0.002), color: C.white, at: [-0.036, 0.0365, 0.026], smooth: true },
    ...[-1, 1].map((s): Part => ({ geo: slab(0.05, 0.006, 0.006, 0.002), color: C.yellow, at: [-0.034, 0.0365, 0.026 + s * 0.03], smooth: true })),
  ];
}

export const headParts: Record<Head, () => Part[]> = {
  driver: () => wood(0.088, C.red, C.white),
  wood: () => wood(0.066, C.teal, C.white),
  iron: () => iron(0.098, 0.036, 0.068, 0.42, 0.024, C.red),
  wedge: () => iron(0.096, 0.04, 0.078, 0.78, 0.036, C.yellow),
  putter,
};

/** Neck between the shaft and any head. It goes with the shaft, which comes at an angle. */
export const hoselParts = (): Part[] => [
  { geo: tube(0.0115, 0.0155, 0.09, 10), color: C.metal, at: [0, 0.04, 0], smooth: true },
  { geo: tube(0.013, 0.0125, 0.022, 10), color: C.ink, at: [0, 0.094, 0], smooth: true },
];

/** Knitted cover over a wood, with a bobble. Stands on the end of the shaft like the head it hides. */
export const coverParts = (color: string, trim: string): Part[] => [
  { geo: blob(2), color, at: [0, 0.06, 0.02], scale: [0.07, 0.085, 0.08], smooth: true },
  { geo: tube(0.036, 0.03, 0.12, 10), color, at: [0, -0.05, 0], smooth: true },
  { geo: tube(0.039, 0.037, 0.022, 10), color: trim, at: [0, -0.03, 0], smooth: true },
  { geo: tube(0.034, 0.032, 0.018, 10), color: trim, at: [0, -0.1, 0], smooth: true },
  { geo: blob(1), color: trim, at: [0, 0.155, 0.02], scale: 0.032, smooth: true },
];

/** Foam around whatever stands in the water, and the waves that it lies on. The foam along the banks is painted by the water itself, see Ground.tsx. */
import * as THREE from "three";
import { smoothstep } from "@/game/geom";
import { shared } from "./skylight";
import { breeze } from "./wind";

/** Two waves that cross, for the shaders of everything that floats. How high they are is up to `LIFT`, times the share of open water. */
export const SWELL = "uTime * vec2(1.1, 0.83) + position.x * vec2(0.42, -0.19) + position.z * vec2(0.23, 0.47)";
export const LIFT = "(sin(swell.x) + sin(swell.y)) * 0.05";

/** Points around a thing, and across the band: metres outwards from its middle for each one of width, and how much of the water it hides. */
const AROUND = 48;
const ROUNDED = 6;
const ACROSS = [[-1.3, 0], [-0.35, 0.92], [0.35, 0.92], [1.5, 0]] as const;

/** Something in the water: its place, the level of the water, and metres from its middle to its edge in the direction `a`. */
export type Swimmer = { x: number; y: number; z: number; turn: number; s: number; edge: (a: number) => number; seed: number };

/** An oval, `long` times as long as it is wide. */
export const oval = (r: number, long = 1) => (a: number): number => (r * long) / Math.hypot(Math.cos(a), Math.sin(a) * long);
/** Around several round things that stand close together, each with its place and its radius. The first one is in the middle. */
export const cluster = (...rounds: readonly (readonly [x: number, y: number, r: number])[]) => (a: number): number =>
  Math.max(...rounds.map(([x, y, r]) => {
    const along = x * Math.cos(a) + y * Math.sin(a);
    const cut = r * r - (x * x + y * y - along * along);
    return cut > 0 ? along + Math.sqrt(cut) : 0;
  }));

/**
 * A thin wavy band around each of them that fades out on both sides. `water` tells how many metres a place lies from the
 * bank: on dry land there is no foam, so that of a rock at the bank ends where the land begins.
 */
export function foamOf(things: readonly Swimmer[], water: (x: number, y: number) => number): THREE.BufferGeometry | null {
  const [pos, out, col, wet, index]: number[][] = [[], [], [], [], []];
  for (const { x, y, z, turn, s, edge, seed } of things) {
    const first = pos.length / 3;
    let reach = Array.from({ length: AROUND }, (_, i) => edge((i / AROUND) * 2 * Math.PI) * s);
    // The mean of the neighbours takes the corners out of it.
    for (let k = 0; k < ROUNDED; k++) reach = reach.map((r, i) => (reach[(i + AROUND - 1) % AROUND] + 2 * r + reach[(i + 1) % AROUND]) / 4);
    for (let i = 0; i < AROUND; i++) {
      const a = (i / AROUND) * 2 * Math.PI;
      const near = reach[i];
      const wave = 0.05 * Math.sin(a * 3 + seed) + 0.035 * Math.sin(a * 5 + seed * 2.3);
      const half = Math.min(0.1, 0.05 + near * 0.05) * (1 + 0.45 * Math.sin(a * 2 + seed * 1.7) * Math.cos(a * 3 + seed));
      const [c, d] = [Math.cos(a + turn), Math.sin(a + turn)];
      for (const [k, full] of ACROSS) {
        const r = near + 0.07 + wave * Math.min(1, near) + k * half;
        const [px, py] = [x + c * r, y + d * r];
        const deep = -water(px, py);
        pos.push(px, z, -py);
        out.push(c, 0, -d);
        col.push(1, 1, 1, full * smoothstep((deep - 0.05) / 0.3));
        wet.push(Math.max(0, Math.min(1, deep / 3)));
      }
      const n = ACROSS.length;
      const next = first + ((i + 1) % AROUND) * n;
      for (let k = 0; k < n - 1; k++) {
        const [p, q] = [first + i * n + k, next + k];
        if (col[p * 4 + 3] || col[p * 4 + 7] || col[q * 4 + 3] || col[q * 4 + 7]) index.push(p, p + 1, q + 1, p, q + 1, q);
      }
    }
  }
  if (!index.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(out, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute("wet", new THREE.Float32BufferAttribute(wet, 1));
  g.setIndex(index);
  return g;
}

/** It goes up and down with the water and breathes a little. */
export function foamMaterial(): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  // As bright as the foam at the bank, by day and by night.
  mat.color = shared.uOwn.value;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = breeze;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float wet;\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec2 swell = ${SWELL};
        transformed.y += 0.015 + wet * ${LIFT};
        transformed.xz += normal.xz * 0.03 * sin(uTime * 0.8 + position.x * 1.7 + position.z * 1.3);`,
      );
  };
  return mat;
}

/** Small kit for building low-poly objects from primitives with colours on the faces. */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rgb, type RGB } from "@/game/palette";

export type Part = {
  geo: THREE.BufferGeometry;
  /** One colour, or three from the shaded underside to the lit top. */
  color: string | readonly [string, string, string];
  at?: [number, number, number];
  turn?: [number, number, number];
  scale?: [number, number, number] | number;
};

/** Merges the parts into one flat-shaded geometry with vertex colours. */
export function build(parts: Part[]): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const done = parts.map(({ geo, color, at = [0, 0, 0], turn = [0, 0, 0], scale = 1 }) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const s = typeof scale === "number" ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
    m.compose(new THREE.Vector3(...at), q.setFromEuler(e.set(...turn)), s);
    g.applyMatrix4(m);
    for (const name of Object.keys(g.attributes)) if (name !== "position") g.deleteAttribute(name);
    g.computeVertexNormals();
    const n = g.getAttribute("normal");
    const tones: RGB[] = typeof color === "string" ? [rgb(color)] : color.map(rgb);
    const out = new Float32Array(n.count * 3);
    for (let i = 0; i < n.count; i++) {
      const y = n.getY(i);
      const c = tones.length === 1 ? tones[0] : tones[y > 0.45 ? 2 : y > -0.25 ? 1 : 0];
      out.set(c, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(out, 3));
    return g;
  });
  const merged = mergeGeometries(done);
  if (!merged) throw new Error("Parts could not be merged");
  return merged;
}

/** Moves the vertices a little so that spheres stop looking like spheres. */
export function rough(geo: THREE.BufferGeometry, amount: number, seed: number): THREE.BufferGeometry {
  const p = geo.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const h = Math.sin(x * 12.98 + y * 78.23 + z * 37.71 + seed * 9.17) * 43758.5453;
    const f = 1 + (h - Math.floor(h) - 0.5) * amount;
    p.setXYZ(i, x * f, y * f, z * f);
  }
  return geo;
}

export const flatMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true });

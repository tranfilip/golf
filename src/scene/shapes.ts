/** Small kit for building low-poly objects from primitives with colours on the faces. */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rgb, type RGB } from "@/game/palette";

export type XYZ = [number, number, number];
export type Part = {
  geo: THREE.BufferGeometry;
  /** One colour, or three from the shaded underside to the lit top. */
  color: string | readonly [string, string, string];
  at?: XYZ;
  turn?: XYZ;
  scale?: XYZ | number;
  /** Keeps the rounded normals of the primitive instead of flat faces. */
  smooth?: boolean;
  /** Index of the bone that carries the part, for buildRig only. */
  bone?: number;
};

export const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
export const tube = (top: number, bottom: number, h: number, sides = 8) => new THREE.CylinderGeometry(top, bottom, h, sides);
export const blob = (detail = 1) => new THREE.IcosahedronGeometry(1, detail);

function shape({ geo, color, at = [0, 0, 0], turn = [0, 0, 0], scale = 1, smooth }: Part): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const s = typeof scale === "number" ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), s);
  if (smooth && geo.type.startsWith("Icosahedron")) {
    // Polyhedra come with flat faces, on a ball the position is the normal.
    const p = g.getAttribute("position").clone() as THREE.BufferAttribute;
    g.setAttribute("normal", p);
  }
  g.applyMatrix4(m);
  for (const name of Object.keys(g.attributes)) if (name !== "position" && !(smooth && name === "normal")) g.deleteAttribute(name);
  if (smooth) g.normalizeNormals();
  else g.computeVertexNormals();
  const n = g.getAttribute("normal");
  const tones: RGB[] = typeof color === "string" ? [rgb(color)] : color.map(rgb);
  const out = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const y = n.getY(i);
    out.set(tones.length === 1 ? tones[0] : tones[y > 0.45 ? 2 : y > -0.25 ? 1 : 0], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g;
}

/** Merges the parts into one flat-shaded geometry with vertex colours. */
export function build(parts: Part[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts.map(shape));
  if (!merged) throw new Error("Parts could not be merged");
  return merged;
}

/** Same, with every part tied to one bone. */
export function buildRig(parts: Part[]): THREE.BufferGeometry {
  const merged = mergeGeometries(
    parts.map((p) => {
      const g = shape(p);
      const n = g.getAttribute("position").count;
      const index = new Uint8Array(n * 4);
      const weight = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        index[i * 4] = p.bone ?? 0;
        weight[i * 4] = 1;
      }
      g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
      g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
      return g;
    }),
  );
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

/** Flat colour that keeps a little light of its own, so that shaded sides stay cheerful. */
export function brightMaterial(own = 0.2): THREE.MeshLambertMaterial {
  const mat = flatMaterial();
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `totalEmissiveRadiance += vColor.rgb * ${own.toFixed(2)};`,
    );
  };
  mat.customProgramCacheKey = () => `bright${own}`;
  return mat;
}

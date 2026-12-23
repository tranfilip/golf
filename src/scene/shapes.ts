/** Small kit for building low-poly objects from primitives with colours on the faces. */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { rgb, type RGB } from "@/game/palette";

export type XYZ = [number, number, number];
export type Part = {
  geo: THREE.BufferGeometry;
  /** One colour, three from the shaded underside to the lit top, or one for each face from its middle and the way it looks. */
  color: string | readonly [string, string, string] | ((middle: XYZ, normal: XYZ) => string);
  at?: XYZ;
  turn?: XYZ;
  scale?: XYZ | number;
  /** Keeps the rounded normals of the primitive instead of flat faces. */
  smooth?: boolean;
  /** Smooths everything except real edges, for shapes that come without rounded normals. */
  soft?: boolean;
  /** Whole place, turn and size at once, instead of the three above. */
  matrix?: THREE.Matrix4;
  /** Index of the bone that carries the part, for buildRig only. */
  bone?: number;
};

export const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
export const tube = (top: number, bottom: number, h: number, sides = 8) => new THREE.CylinderGeometry(top, bottom, h, sides);
export const blob = (detail = 1) => new THREE.IcosahedronGeometry(1, detail);
/** Box with rounded edges. Use it with `smooth`. */
export const slab = (x: number, y: number, z: number, r = 0.02, segments = 1) =>
  new RoundedBoxGeometry(x, y, z, segments, Math.min(r, x / 2.01, y / 2.01, z / 2.01));

/**
 * Box with cut edges, the plain building block of everything made of wood and stone. It stays flat-shaded.
 * @param taper size of the top against the bottom
 */
export function chunk(x: number, y: number, z: number, cut = 0.03, taper = 1): THREE.BufferGeometry {
  const c = Math.min(cut, x / 2.2, y / 2.2, z / 2.2);
  const half = [x / 2, y / 2, z / 2];
  /** The corner `s` as it lies on the face across the axis `k`. */
  const v = (k: number, s: readonly number[]): number[] => {
    const p = half.map((h, i) => s[i] * (i === k ? h : h - c));
    const f = 1 + (taper - 1) * (p[1] / y + 0.5);
    return [p[0] * f, p[1], p[2] * f];
  };
  const pos: number[] = [];
  const tri = (a: number[], b: number[], d: number[], out: readonly number[]) => {
    const [ux, uy, uz, wx, wy, wz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const side = (uy * wz - uz * wy) * out[0] + (uz * wx - ux * wz) * out[1] + (ux * wy - uy * wx) * out[2];
    pos.push(...a, ...(side > 0 ? b : d), ...(side > 0 ? d : b));
  };
  const quad = (a: number[], b: number[], d: number[], e: number[], out: readonly number[]) => {
    tri(a, b, d, out);
    tri(a, d, e, out);
  };
  const signs = [1, -1];
  for (let k = 0; k < 3; k++) {
    const [i, j] = [(k + 1) % 3, (k + 2) % 3];
    const s = (a: number, b: number, d: number) => {
      const o = [0, 0, 0];
      [o[k], o[i], o[j]] = [a, b, d];
      return o;
    };
    for (const a of signs) quad(v(k, s(a, 1, 1)), v(k, s(a, -1, 1)), v(k, s(a, -1, -1)), v(k, s(a, 1, -1)), s(a, 0, 0));
    // Edges along the axis `k`, between the faces across the other two.
    for (const b of signs)
      for (const d of signs) quad(v(i, s(1, b, d)), v(j, s(1, b, d)), v(j, s(-1, b, d)), v(i, s(-1, b, d)), s(0, b, d));
  }
  for (const a of signs) for (const b of signs) for (const d of signs) tri(v(0, [a, b, d]), v(1, [a, b, d]), v(2, [a, b, d]), [a, b, d]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Same numbers for the same seed, between 0 and 1. */
export const dice = (n: number) => {
  const h = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return h - Math.floor(h);
};

/** Flat-shaded block of stone with a few sides, cut edges and a top that leans a little. It stands at y = 0. */
export function boulder(r: number, h: number, sides: number, seed: number, cut = 0.16): THREE.BufferGeometry {
  const lean = [(dice(seed + 0.3) - 0.5) * 0.5, (dice(seed + 0.7) - 0.5) * 0.5];
  const ring = (grow: number, y: number, tilt: number) =>
    Array.from({ length: sides }, (_, i) => {
      const a = ((i + (dice(seed + i) - 0.5) * 0.55) / sides) * Math.PI * 2;
      const q = r * grow * (0.8 + 0.35 * dice(seed * 3 + i));
      const [x, z] = [Math.cos(a) * q, Math.sin(a) * q];
      return [x, y + tilt * (x * lean[0] + z * lean[1]), z];
    });
  const rings = [ring(1.08, 0, 0), ring(1, h * (1 - cut * 1.6), 0.9), ring(1 - cut, h, 1)];
  const pos: number[] = [];
  for (let k = 0; k < 2; k++)
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      pos.push(...rings[k][i], ...rings[k + 1][i], ...rings[k + 1][j], ...rings[k][i], ...rings[k + 1][j], ...rings[k][j]);
    }
  const top = rings[2];
  for (let i = 1; i < sides - 1; i++) pos.push(...top[0], ...top[i + 1], ...top[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Something between a ball and a box: cushions, roofs, bags. The smaller the exponents, the squarer. Use it with `soft`. */
export function pillow(x: number, y: number, z: number, side = 0.35, top = 0.5, across = 20, up = 8): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, across, up);
  const p = g.getAttribute("position");
  const bend = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
  for (let i = 0; i < p.count; i++) {
    const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
    const r = Math.hypot(a, c);
    const ring = bend(Math.min(1, r), top);
    p.setXYZ(i, (r > 1e-6 ? bend(a / r, side) * ring : 0) * (x / 2), bend(b, top) * (y / 2), (r > 1e-6 ? bend(c / r, side) * ring : 0) * (z / 2));
  }
  return g;
}

/** Turned on a lathe from points given as radius and height. They go up the outside, a dome ends in its middle. Use it with `soft`. */
export const turned = (points: readonly (readonly [number, number])[], sides = 16) =>
  new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides);

/** Flat outline in x and y with a thickness along z and rounded edges, in the middle of the z axis. Use it with `soft`. */
export function plate(outline: THREE.Shape, thick: number, round = 0.01, curve = 8, steps = 1): THREE.BufferGeometry {
  const deep = Math.max(0.0001, thick - 2 * round);
  return new THREE.ExtrudeGeometry(outline, { depth: deep, bevelEnabled: round > 0, bevelSize: round, bevelThickness: round, bevelOffset: -round, bevelSegments: steps, curveSegments: curve })
    .translate(0, 0, -deep / 2);
}

/** Bent pipe through the given places. Use it with `smooth`. */
export const pipe = (points: readonly XYZ[], r: number, along = 10, around = 7, closed = false) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, "catmullrom", 0.35), along, r, around, closed);

function shape({ geo, color, at = [0, 0, 0], turn = [0, 0, 0], scale = 1, matrix, smooth, soft }: Part): THREE.BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  const s = typeof scale === "number" ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
  const m = matrix ?? new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), s);
  if (smooth && geo.type.startsWith("Icosahedron")) {
    // Polyhedra come with flat faces, on a ball the position is the normal.
    const p = g.getAttribute("position").clone() as THREE.BufferAttribute;
    g.setAttribute("normal", p);
  }
  g.applyMatrix4(m);
  for (const name of Object.keys(g.attributes)) if (name !== "position" && !(smooth && name === "normal")) g.deleteAttribute(name);
  // Mirrored parts would show their inside.
  if (m.determinant() < 0) flip(g);
  if (soft) g = toCreasedNormals(g, 0.75);
  else if (smooth) g.normalizeNormals();
  else g.computeVertexNormals();
  const n = g.getAttribute("normal");
  const out = new Float32Array(n.count * 3);
  if (typeof color === "function") {
    const p = g.getAttribute("position").array;
    for (let i = 0; i < n.count; i += 3) {
      const middle = [0, 1, 2].map((k) => (p[i * 3 + k] + p[i * 3 + 3 + k] + p[i * 3 + 6 + k]) / 3) as XYZ;
      const c = rgb(color(middle, [n.getX(i), n.getY(i), n.getZ(i)]));
      for (let k = 0; k < 3; k++) out.set(c, (i + k) * 3);
    }
  } else {
    const tones: RGB[] = typeof color === "string" ? [rgb(color)] : color.map(rgb);
    for (let i = 0; i < n.count; i++) {
      const y = n.getY(i);
      out.set(tones.length === 1 ? tones[0] : tones[y > 0.45 ? 2 : y > -0.25 ? 1 : 0], i * 3);
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g;
}

function flip(g: THREE.BufferGeometry): void {
  for (const a of Object.values(g.attributes))
    for (let i = 0; i < a.count; i += 3) {
      const [x, y, z] = [a.getX(i), a.getY(i), a.getZ(i)];
      a.setXYZ(i, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2));
      a.setXYZ(i + 2, x, y, z);
    }
}

/** Lets triangles share the corners that look the same, which leaves the graphics chip a third of the work. */
function weld(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const attrs = Object.values(g.attributes) as THREE.BufferAttribute[];
  const n = attrs[0].count;
  const size = 1 << Math.ceil(Math.log2(n * 2 + 2));
  const table = new Int32Array(size).fill(-1);
  const index = new Uint32Array(n);
  const keep = new Uint32Array(n);
  const same = (a: number, b: number) =>
    attrs.every((t) => {
      for (let k = 0; k < t.itemSize; k++) if (Math.abs(t.array[a * t.itemSize + k] - t.array[b * t.itemSize + k]) > 1e-4) return false;
      return true;
    });
  const [p, m] = [g.getAttribute("position").array, g.getAttribute("normal").array];
  let count = 0;
  for (let i = 0; i < n; i++) {
    let h = 17;
    for (let k = 0; k < 3; k++) h = Math.imul(Math.imul(h, 31) + Math.round(p[i * 3 + k] * 2e3), 0x9e3779b1) ^ Math.round(m[i * 3 + k] * 40);
    let at = (h ^ (h >>> 15)) & (size - 1);
    while (table[at] >= 0 && !same(keep[table[at]], i)) at = (at + 1) & (size - 1);
    if (table[at] < 0) {
      table[at] = count;
      keep[count++] = i;
    }
    index[i] = table[at];
  }
  const out = new THREE.BufferGeometry();
  for (const [name, t] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) {
    const array = new (t.array.constructor as Float32ArrayConstructor)(count * t.itemSize);
    for (let i = 0; i < count; i++) for (let k = 0; k < t.itemSize; k++) array[i * t.itemSize + k] = t.array[keep[i] * t.itemSize + k];
    out.setAttribute(name, new THREE.BufferAttribute(array, t.itemSize, t.normalized));
  }
  out.setIndex(new THREE.BufferAttribute(count < 65536 ? new Uint16Array(index) : index, 1));
  return out;
}

/** Parts smaller than this across, in metres, cannot be told in a shadow. */
const DETAIL = 0.13;

/** One geometry of all the pieces. Those that count in a shadow come first, `userData.large` says how far they go. */
function join(pieces: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const across = new Map(pieces.map((g) => (g.computeBoundingSphere(), [g, g.boundingSphere!.radius * 2])));
  const [large, small] = [pieces.filter((g) => across.get(g)! >= DETAIL), pieces.filter((g) => across.get(g)! < DETAIL)];
  const merged = mergeGeometries([...large, ...small]);
  if (!merged) throw new Error("Parts could not be merged");
  const out = weld(merged);
  out.userData.large = large.reduce((s, g) => s + g.getAttribute("position").count, 0);
  return out;
}

/** The same geometry without its small parts, enough for a shadow. It shares all the data. */
export function outlineOf(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ["position", "skinIndex", "skinWeight"]) if (g.hasAttribute(name)) out.setAttribute(name, g.getAttribute(name));
  out.setIndex(g.index);
  out.setDrawRange(0, g.userData.large ?? Infinity);
  return out;
}

/**
 * Soft shade baked into the colours: undersides are darker and so is whatever is close to the ground.
 * @param reach height above y = 0 up to which the ground takes light away
 */
function occlude(g: THREE.BufferGeometry, reach: number): THREE.BufferGeometry {
  const [p, n, c] = [g.getAttribute("position"), g.getAttribute("normal"), g.getAttribute("color")];
  for (let i = 0; i < p.count; i++) {
    const up = Math.max(0, Math.min(1, p.getY(i) / reach));
    const f = (0.74 + 0.26 * up * (2 - up)) * (n.getY(i) < -0.4 ? 0.84 : 1);
    c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
  }
  return g;
}

/** Merges the parts into one flat-shaded geometry with vertex colours. `reach` turns on the shade of the ground, see `occlude`. */
export const build = (parts: Part[], reach = 0): THREE.BufferGeometry => join(parts.map((p) => (reach > 0 ? occlude(shape(p), reach) : shape(p))));

/** Same, with every part tied to one bone. */
export function buildRig(parts: Part[]): THREE.BufferGeometry {
  return join(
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

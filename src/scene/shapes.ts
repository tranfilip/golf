/** Small kit for building soft low-poly objects: few triangles, rounded edges, smooth normals and colours in the corners. */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mix, rgb, type RGB } from "@/game/palette";
import { finished, stuffOf, type Finish } from "./finish";
import { litByLamps, snowedIn } from "./skylight";
import { surfaceOf, type FinishOf, type Form, type LayOf } from "./surface";

export type XYZ = [number, number, number];
export type Part = {
  geo: THREE.BufferGeometry;
  /** One colour, three from the shaded underside to the lit top, or one for each face from its middle and the way it looks. */
  color: string | readonly [string, string, string] | ((middle: XYZ, normal: XYZ) => string);
  /** Colour of every corner on its own, for soft passages. It goes before `color`. */
  shade?: (at: XYZ, normal: XYZ) => RGB;
  at?: XYZ;
  turn?: XYZ;
  scale?: XYZ | number;
  /** Whole place, turn and size at once, instead of the three above. */
  matrix?: THREE.Matrix4;
  /** What it is made of, for each face if it is a function. Without it the colour tells: wood looks like wood, see finish.ts. */
  finish?: FinishOf;
  /** Own place on the surface for every corner, see surface.ts. */
  lay?: LayOf;
  /** Index of the bone that carries the part, for buildRig only. */
  bone?: number;
  /** Several bones that share a corner, each with its weight. For cloth that hangs between them, it goes before `bone`. */
  bones?: (at: XYZ) => [bone: number, weight: number][];
  /** How loosely a corner hangs, from 0 to 1, for buildLoose only. A geometry of loose triangles can bring its own numbers in `userData.loose`. */
  loose?: (at: XYZ) => number;
};

/** Says what all those parts are made of that do not know it themselves. */
export const madeOf = (finish: Finish, parts: Part[]): Part[] => parts.map((p) => ({ finish, ...p }));

/** Marks a geometry whose normals are right already, all the others get theirs from `soften`. `form` tells how its surface runs. */
function ready<T extends THREE.BufferGeometry>(g: T, form: Form = "box"): T {
  g.userData.ready = true;
  g.userData.form = form;
  return g;
}
const formOf = (g: THREE.BufferGeometry): Form => g.userData.form ?? "box";

/** Same numbers for the same seed, between 0 and 1. */
export const dice = (n: number) => {
  const h = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return h - Math.floor(h);
};

export function blob(detail = 2): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  // Polyhedra come with flat faces, on a ball the position is the normal.
  g.setAttribute("normal", g.getAttribute("position").clone());
  return ready(g, "round");
}

/**
 * Box with round edges and corners, the plain building block of everything made of wood, stone and metal.
 * @param round  radius of the edges, thin boards end up as round as a stick
 * @param taper  size of the top against the bottom
 */
export function chunk(x: number, y: number, z: number, round = 0.03, taper = 1): THREE.BufferGeometry {
  const r = Math.min(round * 1.6, x * 0.48, y * 0.48, z * 0.48);
  const n = r < 0.02 ? 1 : r < 0.09 ? 2 : 3;
  const core = [x / 2 - r, y / 2 - r, z / 2 - r];
  const pos: number[] = [];
  const nor: number[] = [];
  /** Corner of the box `s` pushed out along a direction given by three shares. */
  const put = (s: readonly number[], share: readonly number[]) => {
    const l = Math.hypot(share[0], share[1], share[2]);
    const d = share.map((v, k) => (v / l) * s[k]);
    const p = core.map((c, k) => c * s[k] + d[k] * r);
    const grow = (taper - 1) / y;
    const f = 1 + (taper - 1) * (p[1] / y + 0.5);
    const up = d[1] - ((p[0] * d[0] + p[2] * d[2]) * grow) / f;
    const m = Math.hypot(d[0] / f, up, d[2] / f) || 1;
    pos.push(p[0] * f, p[1], p[2] * f);
    nor.push(d[0] / f / m, up / m, d[2] / f / m);
  };
  type Corner = [readonly number[], readonly number[]];
  const tri = (a: Corner, b: Corner, c: Corner, out: boolean) => {
    for (const [s, share] of out ? [a, b, c] : [a, c, b]) put(s, share);
  };
  const signs = [1, -1];
  for (let k = 0; k < 3; k++) {
    const [i, j] = [(k + 1) % 3, (k + 2) % 3];
    const at = (values: readonly [number, number, number]) => {
      const o = [0, 0, 0];
      [o[k], o[i], o[j]] = values;
      return o;
    };
    const flat = at([1, 0, 0]);
    for (const a of signs) {
      const c = ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([u, v]): Corner => [at([a, u, v]), flat]);
      tri(c[0], c[1], c[2], a > 0);
      tri(c[0], c[2], c[3], a > 0);
    }
    // Edges along the axis `k`, between the faces across the other two.
    for (const b of signs)
      for (const d of signs)
        for (let q = 0; q < n; q++) {
          const [from, to] = [at([0, n - q, q]), at([0, n - q - 1, q + 1])];
          const [lo, hi] = [at([-1, b, d]), at([1, b, d])];
          tri([lo, from], [hi, from], [hi, to], b * d < 0);
          tri([lo, from], [hi, to], [lo, to], b * d < 0);
        }
  }
  for (const a of signs)
    for (const b of signs)
      for (const d of signs) {
        const s = [a, b, d];
        const out = a * b * d > 0;
        for (let u = 0; u < n; u++)
          for (let v = 0; v < n - u; v++) {
            const e = (i: number, j: number): Corner => [s, [n - i - j, i, j]];
            tri(e(u, v), e(u + 1, v), e(u, v + 1), out);
            if (u + v < n - 1) tri(e(u + 1, v), e(u + 1, v + 1), e(u, v + 1), out);
          }
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return ready(g, "chunk");
}

/** Block of stone the water and the weather have worn round, with a few bulges and a top that leans a little. It stands at y = 0. */
export function boulder(r: number, h: number, bulges: number, seed: number): THREE.BufferGeometry {
  const lean = [(dice(seed + 0.3) - 0.5) * 0.42, (dice(seed + 0.7) - 0.5) * 0.42];
  const sides = r > 0.6 ? 20 : r > 0.25 ? 16 : 12;
  const wide = Array.from({ length: sides }, (_, i) => {
    const at = (i / sides) * bulges;
    const [a, b] = [Math.floor(at), (Math.floor(at) + 1) % bulges];
    const k = 0.5 - 0.5 * Math.cos((at - a) * Math.PI);
    return r * (0.86 + 0.28 * (dice(seed * 3 + a) * (1 - k) + dice(seed * 3 + b) * k));
  });
  const rings = [[1.04, 0, 0], [1.05, 0.4, 0.4], [0.9, 0.78, 0.9], [0.56, 0.97, 1]].map(([grow, up, tilt]) =>
    wide.map((q, i) => {
      const a = (i / sides) * Math.PI * 2;
      const [x, z] = [Math.cos(a) * q * grow, Math.sin(a) * q * grow];
      return [x, h * up + tilt * (x * lean[0] + z * lean[1]), z];
    }));
  const pos: number[] = [];
  for (let k = 0; k < rings.length - 1; k++)
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      pos.push(...rings[k][i], ...rings[k + 1][i], ...rings[k + 1][j], ...rings[k][i], ...rings[k + 1][j], ...rings[k][j]);
    }
  const top = rings[rings.length - 1];
  for (let i = 0; i < sides; i++) pos.push(0, h * 1.02, 0, ...top[(i + 1) % sides], ...top[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return ready(soften(g, 3), "round");
}

/** Something between a ball and a box: heads, cushions, roofs, bags. The smaller the exponents, the squarer. */
export function pillow(x: number, y: number, z: number, side = 0.5, top = 0.6, across = 20, up = 10): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, across, up);
  const p = g.getAttribute("position");
  const bend = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
  for (let i = 0; i < p.count; i++) {
    const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
    const r = Math.hypot(a, c);
    const ring = bend(Math.min(1, r), top);
    p.setXYZ(i, (r > 1e-6 ? bend(a / r, side) * ring : 0) * (x / 2), bend(b, top) * (y / 2), (r > 1e-6 ? bend(c / r, side) * ring : 0) * (z / 2));
  }
  g.deleteAttribute("uv");
  return ready(soften(g.toNonIndexed(), 1.3), "round");
}

type Point = readonly [number, number];
/** Replaces every sharp corner of a profile with a small bend. */
function bendCorners(points: readonly Point[]): Point[] {
  return points.flatMap((p, i): Point[] => {
    const [a, b] = [points[i - 1], points[i + 1]];
    if (!a || !b) return [p];
    const [u, v] = [[a[0] - p[0], a[1] - p[1]], [b[0] - p[0], b[1] - p[1]]];
    const [lu, lv] = [Math.hypot(...u), Math.hypot(...v)];
    if (lu < 1e-5 || lv < 1e-5) return [p];
    const straight = -(u[0] * v[0] + u[1] * v[1]) / (lu * lv);
    if (straight > 0.86) return [p];
    // A wide flat part next to a narrow rim would otherwise lose its shape.
    const r = Math.min(lu * 0.42, lv * 0.42, Math.max(lu, lv) * 0.3);
    const from: Point = [p[0] + (u[0] / lu) * r, p[1] + (u[1] / lu) * r];
    const to: Point = [p[0] + (v[0] / lv) * r, p[1] + (v[1] / lv) * r];
    return [from, [(from[0] + to[0]) / 4 + p[0] / 2, (from[1] + to[1]) / 4 + p[1] / 2], to];
  });
}

/** Turned on a lathe from points given as radius and height. They go up the outside, a dome ends in its middle. Corners come out round. */
export const turned = (points: readonly Point[], sides = 16) =>
  ready(new THREE.LatheGeometry(bendCorners(points).map(([r, y]) => new THREE.Vector2(r, y)), sides), "round");

/** The same without the bends, for things far away. */
export const spun = (points: readonly Point[], sides: number) => ready(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides), "round");

/** Round stick around the origin with soft ends. */
export function tube(top: number, bottom: number, h: number, sides = 10): THREE.BufferGeometry {
  const [a, b] = [Math.min(top * 0.4, h * 0.2), Math.min(bottom * 0.4, h * 0.2)];
  return ready(new THREE.LatheGeometry(
    [[0, -h / 2], [bottom - b, -h / 2], [bottom, -h / 2 + b], [top, h / 2 - a], [top - a, h / 2], [0, h / 2]].map(([r, y]) => new THREE.Vector2(r, y)), sides), "round");
}

/** Part of an arm or a leg: from the origin down along −y, with a half ball at both ends. */
export function capsule(top: number, bottom: number, len: number, sides = 16): THREE.BufferGeometry {
  const round = (r: number, y: number, from: number) =>
    [0, 1, 2, 3].map((i) => {
      const a = ((from + i) / 3) * (Math.PI / 2);
      return new THREE.Vector2(Math.max(0, Math.cos(a) * r), y + Math.sin(a) * r);
    });
  return ready(new THREE.LatheGeometry([...round(bottom, -len, -3), ...round(top, 0, 0)], sides), "round");
}

/** Leaf of a water plant: flat, pointed, thick in the middle. It stands at y = 0. */
export function leaf(w: number, h: number, thick: number): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry([[0.55, 0], [1, 0.4], [0.72, 0.78], [0, 1]].map(([r, y]) => new THREE.Vector2(r, y * h)), 6);
  return ready(g.applyMatrix4(new THREE.Matrix4().makeScale(w / 2, 1, thick / 2)), "round");
}

/** Closed outline through the given corners, each of them cut round by up to `r`. */
export function outline(points: readonly Point[], r: number): THREE.Shape {
  const s = new THREE.Shape();
  points.forEach((p, i) => {
    const [a, b] = [points[(i + points.length - 1) % points.length], points[(i + 1) % points.length]];
    const near = (q: Point): Point => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const k = Math.min(r, l * 0.45) / l;
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    };
    if (i) s.lineTo(...near(a));
    else s.moveTo(...near(a));
    s.quadraticCurveTo(p[0], p[1], ...near(b));
  });
  s.closePath();
  return s;
}

/** Flat outline in x and y with a thickness along z and rounded edges, in the middle of the z axis. */
export function plate(outline: THREE.Shape, thick: number, round = 0.01, curve = 8, steps = 2): THREE.BufferGeometry {
  const deep = Math.max(0.0001, thick - 2 * round);
  const g = new THREE.ExtrudeGeometry(outline, { depth: deep, bevelEnabled: round > 0, bevelSize: round, bevelThickness: round, bevelOffset: -round, bevelSegments: steps, curveSegments: curve })
    .translate(0, 0, -deep / 2);
  return g.index ? g.toNonIndexed() : g;
}

/** Curved piece of cloth: `f` gives a place for `u` from left to right and `v` from bottom to top, both from 0 to 1, as seen from outside. */
export function cloth(f: (u: number, v: number) => XYZ, across: number, up: number, inside = false): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < across; i++)
    for (let k = 0; k < up; k++) {
      const [a, b, c, d] = [f(i / across, k / up), f((i + 1) / across, k / up), f((i + 1) / across, (k + 1) / up), f(i / across, (k + 1) / up)];
      for (const [p, q, r] of [[a, b, c], [a, c, d]]) {
        // Where the cloth runs into a point one side of the square is missing.
        if ([[p, q], [q, r], [r, p]].some(([s, t]) => Math.hypot(s[0] - t[0], s[1] - t[1], s[2] - t[2]) < 1e-6)) continue;
        pos.push(...p, ...(inside ? r : q), ...(inside ? q : r));
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return ready(soften(g, 1.3), "round");
}

/** Moves every corner of a shape and smooths it again. */
export function moulded(geo: THREE.BufferGeometry, f: (x: number, y: number, z: number) => XYZ): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...f(p.getX(i), p.getY(i), p.getZ(i)));
  return ready(soften(g, 1.3), formOf(geo));
}

/** Bent pipe through the given places. */
export const pipe = (points: readonly XYZ[], r: number, along = 12, around = 9, closed = false) => {
  const line = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, "catmullrom", 0.35);
  return ready(new THREE.TubeGeometry(line, along, r, around, closed), { r, len: line.getLength() });
};

/**
 * Gives a loose set of triangles normals that run smoothly over every edge less sharp than `crease`, in radians.
 */
export function soften(g: THREE.BufferGeometry, crease = 0.85): THREE.BufferGeometry {
  const p = g.getAttribute("position").array;
  const n = p.length / 3;
  const face = new Float32Array(n);
  const dir = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    const [a, b, c] = [i * 3, i * 3 + 3, i * 3 + 6];
    const [ux, uy, uz, vx, vy, vz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2], p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.sqrt(x * x + y * y + z * z) || 1e-9;
    for (let k = 0; k < 3; k++) {
      face[i + k] = l;
      dir.set([x / l, y / l, z / l], (i + k) * 3);
    }
  }
  // Corners at the same place hang on one chain.
  const size = 1 << Math.ceil(Math.log2(n * 2 + 2));
  const first = new Int32Array(size).fill(-1);
  const next = new Int32Array(n).fill(-1);
  const key = new Int32Array(n * 3);
  for (let i = 0; i < n * 3; i++) key[i] = Math.round(p[i] * 2e4);
  const slot = (i: number) => {
    const h = Math.imul(key[i * 3], 73856093) ^ Math.imul(key[i * 3 + 1], 19349663) ^ Math.imul(key[i * 3 + 2], 83492791);
    return (h ^ (h >>> 13)) & (size - 1);
  };
  for (let i = 0; i < n; i++) {
    const h = slot(i);
    next[i] = first[h];
    first[h] = i;
  }
  const limit = Math.cos(crease);
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const at = i * 3;
    let [x, y, z] = [0, 0, 0];
    for (let j = first[slot(i)]; j >= 0; j = next[j]) {
      const to = j * 3;
      if (key[at] !== key[to] || key[at + 1] !== key[to + 1] || key[at + 2] !== key[to + 2]) continue;
      if (dir[at] * dir[to] + dir[at + 1] * dir[to + 1] + dir[at + 2] * dir[to + 2] < limit) continue;
      x += dir[to] * face[j];
      y += dir[to + 1] * face[j];
      z += dir[to + 2] * face[j];
    }
    const l = Math.sqrt(x * x + y * y + z * z) || 1;
    out[at] = x / l;
    out[at + 1] = y / l;
    out[at + 2] = z / l;
  }
  g.setAttribute("normal", new THREE.BufferAttribute(out, 3));
  return g;
}

/** Colour between three tones, by a number from −1 in the shade to 1 in the light. */
export const blend = ([low, mid, top]: readonly RGB[], lit: number): RGB =>
  lit < 0.1 ? mix(low, mid, Math.max(0, Math.min(1, (lit + 0.6) / 0.7))) : mix(mid, top, Math.min(1, (lit - 0.1) / 0.7));

/** @param guess  whether the colour tells what a part is made of */
function shape({ geo, color, shade, at = [0, 0, 0], turn = [0, 0, 0], scale = 1, matrix, finish, lay }: Part, guess: boolean): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const s = typeof scale === "number" ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
  const m = matrix ?? new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), s);
  const e = m.elements;
  const size = matrix ? new THREE.Vector3().setFromMatrixScale(m) : s;
  const form = formOf(geo);
  const uv = typeof form === "object" ? g.getAttribute("uv").array : undefined;
  const surface = surfaceOf(g, form, size, finish ?? (guess ? stuffOf(color) : "plain"), lay, e[12] * 3.1 + e[13] * 7.7 + e[14] * 5.3 + e[0], uv);
  for (const name of Object.keys(g.attributes)) if (name !== "position" && !(geo.userData.ready && name === "normal")) g.deleteAttribute(name);
  g.setAttribute("lay", new THREE.BufferAttribute(surface.lay, 3));
  g.setAttribute("worn", new THREE.BufferAttribute(surface.worn, 1));
  g.applyMatrix4(m);
  // Mirrored parts would show their inside.
  if (m.determinant() < 0) flip(g);
  if (!geo.userData.ready) soften(g);
  const n = g.getAttribute("normal");
  const p = g.getAttribute("position");
  const out = new Float32Array(n.count * 3);
  if (shade) {
    for (let i = 0; i < n.count; i++) out.set(shade([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)]), i * 3);
  } else if (typeof color === "function") {
    const a = p.array;
    for (let i = 0; i < n.count; i += 3) {
      const middle = [0, 1, 2].map((k) => (a[i * 3 + k] + a[i * 3 + 3 + k] + a[i * 3 + 6 + k]) / 3) as XYZ;
      const c = rgb(color(middle, [n.getX(i), n.getY(i), n.getZ(i)]));
      for (let k = 0; k < 3; k++) out.set(c, (i + k) * 3);
    }
  } else {
    const tones: RGB[] = typeof color === "string" ? [rgb(color)] : color.map(rgb);
    if (tones.length === 1) for (let i = 0; i < out.length; i++) out[i] = tones[0][i % 3];
    else for (let i = 0; i < n.count; i++) out.set(blend(tones, n.getY(i)), i * 3);
  }
  const worn = g.getAttribute("worn").array;
  for (let i = 0; i < worn.length; i++) if (worn[i] !== 1) for (let k = 0; k < 3; k++) out[i * 3 + k] *= worn[i];
  g.deleteAttribute("worn");
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g;
}

function flip(g: THREE.BufferGeometry): void {
  for (const { array, itemSize, count } of Object.values(g.attributes) as THREE.BufferAttribute[])
    for (let i = 0; i < count; i += 3)
      for (let k = 0; k < itemSize; k++) {
        const [a, b] = [i * itemSize + k, (i + 2) * itemSize + k];
        [array[a], array[b]] = [array[b], array[a]];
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

/** Puts finished geometries together, those parts first again that count in a shadow. Far quicker than building all of it anew. */
export function gather(pieces: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(pieces[0].attributes)) {
    const all = pieces.map((g) => g.getAttribute(name) as THREE.BufferAttribute);
    const { itemSize, normalized, array } = all[0];
    const joined = new (array.constructor as Float32ArrayConstructor)(all.reduce((s, a) => s + a.array.length, 0));
    all.reduce((at, a) => (joined.set(a.array, at), at + a.array.length), 0);
    out.setAttribute(name, new THREE.BufferAttribute(joined, itemSize, normalized));
  }
  const total = pieces.reduce((s, g) => s + g.index!.count, 0);
  const index = out.getAttribute("position").count < 65536 ? new Uint16Array(total) : new Uint32Array(total);
  let n = 0;
  for (const small of [false, true]) {
    let first = 0;
    for (const g of pieces) {
      const from = g.index!.array;
      const large: number = g.userData.large;
      for (let i = small ? large : 0; i < (small ? from.length : large); i++) index[n++] = from[i] + first;
      first += g.getAttribute("position").count;
    }
    if (!small) out.userData.large = n;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

/** Keeps the last geometry made under each name for as long as its `version` stays the same. */
export function keeper(): (name: string, version: unknown, make: () => THREE.BufferGeometry) => THREE.BufferGeometry {
  const kept = new Map<string, { version: string; g: THREE.BufferGeometry }>();
  return (name, version, make) => {
    const now = JSON.stringify(version);
    const old = kept.get(name);
    if (old?.version === now) return old.g;
    const g = make();
    kept.set(name, { version: now, g });
    return g;
  };
}

/** The same data in a geometry of its own. Two canvases must not share one: whoever threw it away would take it from the other as well. */
export function ownCopy(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const own = (a: THREE.BufferAttribute) => new THREE.BufferAttribute(a.array, a.itemSize, a.normalized);
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, own(a as THREE.BufferAttribute));
  if (g.index) out.setIndex(own(g.index));
  out.boundingSphere = g.boundingSphere;
  out.userData.large = g.userData.large;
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
    const f = (0.74 + 0.26 * up * (2 - up)) * (1 - 0.16 * Math.max(0, Math.min(1, (-n.getY(i) - 0.1) / 0.6)));
    c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
  }
  return g;
}

/** Merges the parts into one geometry with vertex colours. `reach` turns on the shade of the ground, see `occlude`. */
export const build = (parts: Part[], reach = 0): THREE.BufferGeometry => join(parts.map((p) => (reach > 0 ? occlude(shape(p, true), reach) : shape(p, true))));

/** Same, with every part tied to one bone. Clothes come in all colours, so a part has to say what it is made of unless it may be guessed. */
export function buildRig(parts: Part[], guess = false): THREE.BufferGeometry {
  return join(
    parts.map((p) => {
      const g = shape(p, guess);
      const n = g.getAttribute("position").count;
      const index = new Uint8Array(n * 4);
      const weight = new Float32Array(n * 4);
      const at = g.getAttribute("position");
      for (let i = 0; i < n; i++) {
        const shares = p.bones?.([at.getX(i), at.getY(i), at.getZ(i)]) ?? [[p.bone ?? 0, 1]];
        shares.forEach(([bone, share], k) => {
          index[i * 4 + k] = bone;
          weight[i * 4 + k] = share;
        });
      }
      g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
      g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
      return g;
    }),
  );
}

/** Same, for soft things: every corner knows how far it swings when the thing is moved. */
export function buildLoose(parts: Part[]): THREE.BufferGeometry {
  return join(
    parts.map((p) => {
      const g = shape(p, false);
      const at = g.getAttribute("position");
      const own: ArrayLike<number> | undefined = p.geo.userData.loose;
      g.setAttribute("loose", new THREE.BufferAttribute(Float32Array.from({ length: at.count }, (_, i) => p.loose?.([at.getX(i), at.getY(i), at.getZ(i)]) ?? own?.[i] ?? 0), 1));
      return g;
    }),
  );
}

/** Gives a ball a few broad bulges, so that it stops looking like a ball. The same seed gives the same shape at every level of detail. */
export function lumpy(geo: THREE.BufferGeometry, amount: number, seed: number): THREE.BufferGeometry {
  const p = geo.getAttribute("position");
  const [a, b, c] = [seed * 1.7, seed * 2.9 + 1, seed * 4.3 + 2];
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const f = 1 + amount * (Math.sin(x * 3.6 + a) * Math.cos(z * 3.1 + b) + 0.6 * Math.sin(y * 4.2 + c + x * 1.7));
    p.setXYZ(i, x * f, y * f, z * f);
  }
  return ready(soften(geo.index ? geo.toNonIndexed() : geo, 3), "round");
}

const flatMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true });

/**
 * Flat colour that keeps a little light of its own, so that shaded sides stay cheerful. At night the lamps shine on it.
 * @param snow  whether snow stays lying on it, as on anything that nobody moves
 * @param finishes  what the things are made of that wear it, see finish.ts
 */
export function brightMaterial(own = 0.2, snow = false, finishes: readonly Finish[] = []): THREE.MeshLambertMaterial {
  const mat = flatMaterial();
  mat.onBeforeCompile = (shader) => {
    litByLamps(shader);
    // A number of its own, so that materials with more and with less of it get along with one program.
    shader.uniforms.uShare = { value: own };
    if (snow) snowedIn(shader, "smoothstep(0.55, 0.9, objectNormal.y) * 0.85");
    finished(shader, finishes);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uShare;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * (uOwn * uShare + vLamp);");
  };
  mat.customProgramCacheKey = () => `bright${snow}${finishes}`;
  return mat;
}

const ranges = new WeakMap<THREE.BufferAttribute, { start: number; count: number }>();
/** Sends the first `count` places of a list to the graphics chip. three.js would make a new note of it each time, this one is used again and again. */
export function send(data: THREE.BufferAttribute, count: number): void {
  let range = ranges.get(data);
  if (!range) ranges.set(data, (range = { start: 0, count: 0 }));
  range.start = 0;
  range.count = count * data.itemSize;
  data.updateRanges.length = 0;
  data.updateRanges.push(range);
  data.needsUpdate = true;
}

/**
 * For meshes that are never left out of the picture. Without a sphere of their own three.js would measure every single
 * copy of the model when it draws them for the first time.
 */
export function drawAlways(mesh: THREE.InstancedMesh | THREE.SkinnedMesh): void {
  mesh.frustumCulled = false;
  mesh.boundingSphere = new THREE.Sphere();
}
/** The same for those that never get out of a ball around a place, given in their own frame. They are drawn only while a part of it is in the picture. */
export function drawWithin(mesh: THREE.InstancedMesh | THREE.SkinnedMesh, middle: readonly [number, number, number], reach: number): THREE.Sphere {
  mesh.frustumCulled = true;
  return (mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(...middle), reach));
}

/** Copies of one model that are spread all around the camera. */
export type Crowd<T extends THREE.InstancedMesh = THREE.InstancedMesh> = {
  mesh: T;
  /** Where all of them are, in the frame of the mesh. */
  places: THREE.Matrix4[];
  /** To be called after some of them have moved. */
  moved(): void;
};
const REACHED = new THREE.Sphere();
/** Hands only those over to the graphics chip that are in the picture. */
export function crowd<T extends THREE.InstancedMesh>(mesh: T): Crowd<T> {
  const places: THREE.Matrix4[] = [];
  /** Those that the graphics chip knows, in its order. */
  const sent: THREE.Matrix4[] = [];
  mesh.geometry.computeBoundingSphere();
  mesh.frustumCulled = true;
  mesh.intersectsFrustum = (edges) => {
    let n = 0;
    for (const place of places) {
      if (!edges.intersectsSphere(REACHED.copy(mesh.geometry.boundingSphere!).applyMatrix4(place).applyMatrix4(mesh.matrixWorld))) continue;
      if (sent[n] !== place) {
        sent[n] = place;
        mesh.setMatrixAt(n, place);
        mesh.instanceMatrix.needsUpdate = true;
      }
      n++;
    }
    mesh.count = n;
    return n > 0;
  };
  return { mesh, places, moved: () => void (sent.length = 0) };
}

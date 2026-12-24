/**
 * Headcovers: soft toys that sit on the heads of the long clubs. The shaft comes from −y and ends at the origin, the
 * animal looks to +z. Its fur is not drawn hair by hair: a rounded body carries a few dozen tufts that break up its
 * outline, the rest is noise in the shader, see `plush` in finish.ts. Each ends in a knitted cuff around the neck of the club.
 */
import * as THREE from "three";
import { COATS, type Cap, type Coat, type CoverId } from "@/game/outfit";
import { C, mix, rgb, type RGB } from "@/game/palette";
import { fromShelf } from "./packed";
import * as full from "./shapes";
import { buildLoose, dice, moulded, soften, type Part, type XYZ } from "./shapes";

const HALF = Math.PI / 2;
const TURN = Math.PI * 2;
const both = (f: (s: number) => Part[]): Part[] => [1, -1].flatMap(f);
const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
/** From 0 below `a` to 1 above `b`. */
const ramp = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Soft bumps between −1 and 1, so that no edge between two colours is straight. */
const wavy = ([x, y, z]: XYZ, fine = 60) => 0.6 * Math.sin(x * fine + 1.3 * Math.sin(y * fine * 0.8)) * Math.cos(z * fine * 0.9 + y * fine * 0.5) + 0.4 * Math.sin((x - y + z) * fine * 1.7);

/** From a few metres away nobody sees single locks any more. For there the same animals are made of a third of the triangles. */
let near = true;
const few = (n: number, least = 6) => (near ? n : Math.max(least, Math.round(n * 0.56)));
const blob = (detail: number) => full.blob(near ? detail : Math.max(1, detail - 1));
const pillow = (x: number, y: number, z: number, side: number, top: number, across: number, up: number) => full.pillow(x, y, z, side, top, few(across), few(up, 4));
const turned = (points: [number, number][], sides: number) => full.turned(points, few(sides, 8));
const tube = (top: number, bottom: number, h: number, sides: number) => full.tube(top, bottom, h, few(sides));
const pipe = (points: XYZ[], r: number, along: number, around: number) => full.pipe(points, r, few(along, 4), few(around, 4));

// ---- fur ---------------------------------------------------------------------

/** Colour of the fur at a place, the same one for the body and for the tufts that stand there. */
type Fur = (at: XYZ, normal: XYZ) => RGB;
type Soft = THREE.BufferGeometry;

const pelt = (geo: Soft, shade: Fur, more: Partial<Part> = {}): Part => ({ geo, color: C.white, shade, finish: "plush", ...more });
/** One colour with a little life in it. */
const plain = (color: string): Fur => {
  const c = rgb(color);
  return (at) => {
    const f = 1 + 0.05 * wavy(at, 34);
    return [c[0] * f, c[1] * f, c[2] * f];
  };
};
/** The second fur wherever `share` says so. */
const mixed = (a: Fur, b: Fur, share: (at: XYZ, normal: XYZ) => number): Fur => (at, normal) => mix(a(at, normal), b(at, normal), clamp(share(at, normal)));

/** Puts a shape in its place for good, so that tufts can be planted on it. */
function put(geo: THREE.BufferGeometry, at: XYZ = [0, 0, 0], turn: XYZ = [0, 0, 0], scale: XYZ | number = 1): Soft {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
  if (!geo.userData.ready) soften(g);
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), typeof scale === "number" ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale),
  ));
  g.userData = { ready: true, form: "box" };
  return g;
}
const egg = (size: XYZ, at: XYZ, turn: XYZ = [0, 0, 0], across = 16, up = 10): Soft => put(pillow(size[0], size[1], size[2], 0.95, 0.92, across, up), at, turn);

type Tufts = {
  many: number;
  /** Length and width of a tuft in metres. */
  long: number; wide: number;
  /** 0 stands up like a brush, 1 lies flat. */
  lie?: number;
  /** Which way the fur is combed, usually down to the cuff. */
  comb?: (at: XYZ) => XYZ;
  /** Places without any. */
  bare?: (at: XYZ, normal: XYZ) => boolean;
  /** How far the tips swing. What a whole ear does comes on top of it as `rest`. */
  loose?: number; rest?: (at: XYZ) => number;
  /** How much the tips give way to the comb. */
  bend?: number;
};
/** Tufts spread evenly over a surface, each a lock with a round belly and a soft tip, twelve triangles, or six of the plain kind. Their light is that of the body below. */
function tufts(on: Soft, seed: number, { many, long, wide, lie = 0.7, comb = () => [0, -1, 0], bare, loose = 0.35, rest, bend = 0.3 }: Tufts): Soft {
  if (!near) [many, wide] = [Math.ceil(many * 0.45), wide * 1.5];
  const [p, n] = [on.getAttribute("position"), on.getAttribute("normal")];
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const sums: number[] = [];
  let area = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    area += b.fromBufferAttribute(p, i + 1).sub(a).cross(c.fromBufferAttribute(p, i + 2).sub(a)).length();
    sums.push(area);
  }
  const [pos, nor, hang]: number[][] = [[], [], []];
  const [root, up, way, side, out, spot] = Array.from({ length: 6 }, () => new THREE.Vector3());
  let face = 0;
  for (let k = 0; k < many; k++) {
    // One tuft for every equal share of the surface.
    const goal = ((k + dice(seed + k * 0.71)) / many) * area;
    while (face < sums.length - 1 && sums[face] < goal) face++;
    let [u, v] = [dice(seed * 1.3 + k * 1.37), dice(seed * 2.1 + k * 2.23)];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const sum = (to: THREE.Vector3, from: typeof p) => to.fromBufferAttribute(from, face * 3).multiplyScalar(1 - u - v).addScaledVector(b.fromBufferAttribute(from, face * 3 + 1), u).addScaledVector(c.fromBufferAttribute(from, face * 3 + 2), v);
    sum(root, p);
    sum(up, n).normalize();
    const at: XYZ = [root.x, root.y, root.z];
    if (bare?.(at, [up.x, up.y, up.z])) continue;
    way.set(...comb(at)).normalize();
    const fall = way.clone();
    way.addScaledVector(up, -way.dot(up)).multiplyScalar(lie).addScaledVector(up, 1 - lie + 0.12);
    way.x += (dice(seed + k * 3.1) - 0.5) * 0.4;
    way.z += (dice(seed + k * 4.7) - 0.5) * 0.4;
    way.normalize();
    side.crossVectors(way, up).normalize();
    out.crossVectors(side, way).normalize();
    const size = 0.75 + 0.5 * dice(seed + k * 5.3);
    const [l, w] = [long * size, wide * (0.8 + 0.4 * dice(seed + k * 6.1))];
    /** Corner of the tuft: `t` along it, on its left, right or upper edge. */
    const corner = (t: number, edge: number): [THREE.Vector3, THREE.Vector3, number] => {
      const f = t >= 1 || t < 0 ? 0 : t > 0.6 ? 0.62 : 1;
      spot.copy(root).addScaledVector(way, l * t).addScaledVector(fall, bend * l * Math.max(0, t) ** 2);
      const [x, y] = [[-0.5, -0.12], [0.5, -0.12], [0, 0.3]][edge];
      spot.addScaledVector(side, x * w * f).addScaledVector(out, y * w * f);
      return [spot.clone(), up.clone().addScaledVector(side, x * 1.1).normalize(), (rest?.(at) ?? 0) + loose * Math.max(0, t) ** 1.5];
    };
    const rings = (near ? [-0.18, 0.32, 0.74, 1] : [-0.18, 0.4, 1]).map((t) => [0, 1, 2].map((e) => corner(t, e)));
    const tri = (...list: [THREE.Vector3, THREE.Vector3, number][]) => {
      for (const [q, m, h] of list) {
        pos.push(q.x, q.y, q.z);
        nor.push(m.x, m.y, m.z);
        hang.push(h);
      }
    };
    for (let e = 0; e < 3; e++) {
      const f = (e + 1) % 3;
      tri(rings[0][e], rings[1][f], rings[1][e]);
      if (near) {
        tri(rings[1][e], rings[1][f], rings[2][f]);
        tri(rings[1][e], rings[2][f], rings[2][e]);
      }
      tri(rings[rings.length - 2][e], rings[rings.length - 2][f], rings[rings.length - 1][e]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.userData = { ready: true, form: "box", loose: hang };
  return g;
}
/** A soft body together with its tufts. */
const furry = (geo: Soft, shade: Fur, seed: number, hair: Tufts): Part[] => [pelt(geo, shade, hair.rest && { loose: hair.rest }), pelt(tufts(geo, seed, hair), shade)];

// ---- patches sewn on ----------------------------------------------------------

/** A line of stitches around the animal: angles from the front and from the horizon, or heights on the neck, and half its width there. */
type Stroke = { from: [number, number]; to: [number, number]; wide: number; sag?: number };
/** Place on a surface that is seen from its middle, in the direction of two angles. On the neck the second one is a height. */
function seen(on: Soft, middle: number | null): (a: number, e: number) => [THREE.Vector3, THREE.Vector3] {
  const p = on.getAttribute("position");
  const corners = Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  return (a, e) => {
    ray.origin.set(0, middle ?? e, 0);
    const flat = middle === null ? 0 : e;
    ray.direction.set(Math.sin(a) * Math.cos(flat), Math.sin(flat), Math.cos(a) * Math.cos(flat));
    const best = new THREE.Vector3();
    let far = 0;
    for (let i = 0; i < corners.length; i += 3) {
      if (!ray.intersectTriangle(corners[i], corners[i + 1], corners[i + 2], false, hit)) continue;
      const d = hit.distanceToSquared(ray.origin);
      if (d > far) (far = d), best.copy(hit);
    }
    return [best, ray.direction.clone()];
  };
}
/** Triangles between rows of places, all of them a little above the surface they are sewn to. */
function sheet(rows: THREE.Vector3[][], middle: number | null): Soft {
  const pos: number[] = [];
  const [u, v] = [new THREE.Vector3(), new THREE.Vector3()];
  const add = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    // The right side is the one that looks away from the middle.
    const out = u.subVectors(b, a).cross(v.subVectors(c, a)).dot(v.set(a.x, middle === null ? 0 : a.y - middle, a.z)) > 0;
    for (const q of out ? [a, b, c] : [a, c, b]) pos.push(q.x, q.y, q.z);
  };
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let j = 0; j + 1 < rows[i].length; j++) {
      const [a, b, c, d] = [rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]];
      if (a.distanceTo(b) > 1e-6) add(a, b, c);
      if (c.distanceTo(d) > 1e-6) add(a, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return put(g);
}
/** Stripes that end in points. */
const stripes = (on: Soft, middle: number | null, strokes: readonly Stroke[], steps = few(9)): Soft[] => {
  const at = seen(on, middle);
  return strokes.map(({ from, to, wide, sag = 0 }) => {
    const across = middle === null ? 0.055 : 1;
    const row = (t: number) => {
      const [a, e] = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t + sag * Math.sin(t * Math.PI)];
      const w = wide * Math.sin(Math.PI * Math.min(1, 0.04 + t * 0.92)) ** 0.7;
      const [da, de] = [(to[0] - from[0]) * across, to[1] - from[1] + sag * Math.PI * Math.cos(t * Math.PI)];
      const l = Math.hypot(da, de);
      return [-1, 0, 1].map((k) => {
        const [q, out] = at(a + ((-de / l) * w * k) / across, e + (da / l) * w * k);
        return q.addScaledVector(out, k ? -0.001 : 0.004);
      });
    };
    return sheet(Array.from({ length: steps + 1 }, (_, i) => row(i / steps)), middle);
  });
};
/** Round patches with an uneven edge. */
const patches = (on: Soft, spots: readonly [a: number, y: number, size: number][], seed: number): Soft[] => {
  const at = seen(on, null);
  return spots.map(([a, y, size], i) => {
    const sides = few(12);
    const edge = (k: number, r: number) => {
      const turn = (k / sides) * TURN;
      const f = r * size * (1 + 0.07 * Math.cos(turn * 4 + dice(seed + i) * TURN) + 0.14 * Math.sin(turn * 2 + dice(seed + i * 3) * TURN));
      const [q, out] = at(a + (Math.cos(turn) * f) / 0.055, y + Math.sin(turn) * f);
      return q.addScaledVector(out, r === 1 ? -0.001 : 0.0032);
    };
    return sheet([1, 0.78, 0].map((r) => Array.from({ length: sides + 1 }, (_, k) => edge(k, r))), null);
  });
};

// ---- what they all have ------------------------------------------------------

/** Neck of the animal, down to the cuff. */
const neck = (top = 0.066, low = 0.052, from = -0.15, to = 0.02, sides = 20): Soft =>
  put(turned([[0.02, from - 0.004], [low, from], [low + 0.005, from + 0.03], [(low + top) / 2 + 0.004, (from + to) / 2], [top, to]], sides));
/** Knitted cuff with two stripes. */
const cuffParts = ({ cuff, trim }: Coat, r = 0.05): Part[] => [
  { geo: turned([[0.012, -0.226], [r - 0.004, -0.228], [r + 0.002, -0.218], [r + 0.003, -0.16], [r, -0.142], [r - 0.01, -0.138]], 20), color: cuff, finish: "knit" },
  { geo: turned([[r, -0.211], [r + 0.0065, -0.207], [r + 0.0065, -0.196], [r, -0.192]], 20), color: trim, finish: "knit" },
  { geo: turned([[r, -0.181], [r + 0.0065, -0.177], [r + 0.0065, -0.166], [r, -0.162]], 20), color: trim, finish: "knit" },
];
/** Large shiny eyes with a gleam in each, with a coloured ring around the pupil if there is an `iris`. */
const eyes = (x: number, y: number, z: number, r: number, out = 0.35, iris?: string): Part[] => both((s) => {
  const turn: XYZ = [0, s * out, 0];
  const front = (dx: number, dy: number, dz: number): XYZ => [s * x + dx * Math.cos(s * out) + dz * Math.sin(s * out), y + dy, z + dz * Math.cos(s * out) - dx * Math.sin(s * out)];
  return [
    { geo: blob(3), color: iris ?? C.ink, finish: "lacquer", at: [s * x, y, z], scale: [r, r * 1.08, r * 0.62], turn },
    ...(iris ? [{ geo: blob(3), color: C.ink, finish: "lacquer", at: front(0, 0, r * 0.2), scale: [r * 0.7, r * 0.77, r * 0.54], turn } as Part] : []),
    { geo: blob(2), color: C.white, finish: "plastic", at: front(r * 0.26, r * 0.36, r * (iris ? 0.6 : 0.5)), scale: [r * 0.25, r * 0.29, r * 0.14], turn },
    { geo: blob(1), color: C.white, finish: "plastic", at: front(-r * 0.28, -r * 0.34, r * (iris ? 0.6 : 0.49)), scale: [r * 0.12, r * 0.13, r * 0.1], turn },
  ];
});
const nose = (at: XYZ, size: XYZ, color: string = C.ink): Part[] => [
  { geo: pillow(...size, 0.8, 0.8, 16, 10), color, finish: "lacquer", at },
  { geo: blob(1), color: C.white, finish: "plastic", at: [at[0] - size[0] * 0.16, at[1] + size[1] * 0.33, at[2] + size[2] * 0.33], scale: [size[0] * 0.13, size[1] * 0.08, size[2] * 0.08] },
];
/** Thin line of a mouth: down from the nose and out to both sides. */
const mouth = (y: number, z: number, wide = 0.026, color: string = C.shoe): Part[] => [
  { geo: pipe([[-wide, y + 0.003, z - 0.012], [-wide * 0.5, y - 0.006, z - 0.002], [0, y + 0.004, z], [wide * 0.5, y - 0.006, z - 0.002], [wide, y + 0.003, z - 0.012]], 0.0022, 12, 5), color, finish: "plastic" },
];

// ---- the animals ---------------------------------------------------------------

const flop = (from: number, long: number) => ([, y]: XYZ) => 0.9 * ramp(0, long, from - y) ** 1.3;

/** White with a patch over each eye and long silky ears. */
function dog(c: Coat): Part[] {
  const [light, dark] = [plain(c.base), plain(c.second)];
  const coat = mixed(light, dark, (at) => ramp(0.018, 0.036, Math.abs(at[0]) + 0.006 * wavy(at)) * ramp(0.03, 0.055, at[1] + 0.2 * Math.abs(at[0]) + 0.005 * wavy(at)) * ramp(0.112, 0.092, at[2]));
  const skull = egg([0.196, 0.178, 0.186], [0, 0.066, 0.008], [0, 0, 0], 26, 16);
  const muzzle = egg([0.106, 0.078, 0.098], [0, 0.034, 0.1], [0.08, 0, 0], 18, 12);
  const hang = flop(0.1, 0.17);
  return [
    ...furry(skull, coat, 11, { many: 70, long: 0.026, wide: 0.02, comb: ([x, y]) => [x * 5, y > 0.1 ? 0.2 : -1, -0.6], bare: ([, , z]) => z > 0.07 }),
    // A quiff between the ears.
    pelt(tufts(egg([0.05, 0.03, 0.06], [0, 0.142, 0.03]), 5, { many: 12, long: 0.05, wide: 0.02, lie: 0.45, comb: () => [0, 0.2, 1], loose: 0.5 }), light),
    ...furry(muzzle, light, 13, { many: 26, long: 0.017, wide: 0.016, comb: ([x]) => [x * 12, -0.6, -0.8], bare: ([, , z]) => z > 0.128 }),
    ...nose([0, 0.054, 0.146], [0.04, 0.027, 0.026], c.mark), ...mouth(0.024, 0.146), ...eyes(0.045, 0.076, 0.091, 0.0205),
    ...both((s) => furry(
      moulded(put(pillow(0.058, 0.19, 0.112, 0.9, 0.86, 16, 14), [s * 0.104, 0.045, 0.0], [0.08, 0, s * 0.2]), (x, y, z) => [x + s * 0.012 * ramp(0.02, -0.05, y), y, z * (1 + 0.22 * ramp(0.05, -0.03, y))]), dark, 17 + s,
      { many: 44, long: 0.05, wide: 0.024, lie: 0.86, loose: 0.5, rest: hang })),
    ...furry(neck(), light, 23, { many: 60, long: 0.036, wide: 0.022, bare: ([, y]) => y < -0.14, loose: 0.3 }),
    ...cuffParts(c),
  ];
}

/** Nothing but long hair, with two eyes somewhere behind it. */
function shaggy(c: Coat): Part[] {
  const coat = mixed(plain(c.base), plain(c.second), (at) => 0.42 + 0.5 * wavy(at, 38) - 0.3 * ramp(0.02, 0.12, at[1]));
  const deep = mixed(plain(c.second), plain(c.base), () => 0.3);
  const skull = egg([0.18, 0.17, 0.17], [0, 0.066, 0.004], [0, 0, 0], 20, 12);
  const muzzle = egg([0.092, 0.068, 0.084], [0, 0.036, 0.088], [0.1, 0, 0], 16, 10);
  // Parted in the middle, from there it falls to all sides.
  const parting = ([x, y, z]: XYZ): XYZ => [x * 7 + (x > 0 ? 0.25 : -0.25), y > 0.13 ? -0.35 : -1, z > 0.05 ? 0.3 : z * 3];
  const face = ([x, y, z]: XYZ) => z > 0.055 && Math.abs(x) < 0.062 && y < 0.1;
  return [
    pelt(skull, deep), pelt(tufts(skull, 31, { many: 118, long: 0.08, wide: 0.03, lie: 0.9, comb: parting, bare: face, loose: 0.7, bend: 0.35 }), coat),
    // The fringe hangs over the eyes, a small tuft on top stands up on its own.
    pelt(tufts(egg([0.12, 0.03, 0.03], [0, 0.128, 0.07]), 33, { many: 16, long: 0.05, wide: 0.024, lie: 0.6, comb: ([x]) => [x * 14, -0.7, 0.75], loose: 0.6, bend: 0.5 }), coat),
    pelt(tufts(egg([0.04, 0.03, 0.04], [0, 0.146, 0.004]), 37, { many: 11, long: 0.05, wide: 0.022, lie: 0.45, comb: ([x, , z]) => [x * 24, 0.6, z * 24], loose: 0.9, bend: 0.1 }), coat),
    ...furry(muzzle, coat, 41, { many: 50, long: 0.044, wide: 0.022, lie: 0.86, comb: ([x]) => [x * 16, -1, 0.1], bare: ([x, y, z]) => y > 0.052 || (z > 0.118 && y > 0.03 && Math.abs(x) < 0.03), loose: 0.5 }),
    ...nose([0, 0.056, 0.126], [0.038, 0.028, 0.026]), ...eyes(0.041, 0.08, 0.083, 0.0195),
    ...both((s) => furry(egg([0.05, 0.13, 0.08], [s * 0.092, 0.05, -0.004], [0, 0, s * 0.16], 12, 8), coat, 43 + s, { many: 34, long: 0.085, wide: 0.03, lie: 0.92, loose: 0.7, rest: flop(0.1, 0.2) })),
    pelt(neck(0.066, 0.05), deep), pelt(tufts(neck(0.066, 0.05), 47, { many: 74, long: 0.072, wide: 0.031, lie: 0.9, bare: ([, y]) => y < -0.115, loose: 0.6 }), coat),
    ...cuffParts(c),
  ];
}

/** Pointed ears, white cheeks and a bushy tail around the neck of the club. */
function fox(c: Coat): Part[] {
  const [red, white, dark] = [plain(c.base), plain(c.second), plain(c.mark)];
  const bib = (at: XYZ) => ramp(0.004, 0.03, at[2] - Math.abs(at[0]) * 0.75 + 0.006 * wavy(at));
  const coat = mixed(red, white, (at) => ramp(0.062, 0.036, at[1] - Math.abs(at[0]) * 0.34 + 0.006 * wavy(at)) * ramp(0.0, 0.03, at[2]));
  const skull = moulded(egg([0.212, 0.164, 0.172], [0, 0.064, 0], [0, 0, 0], 26, 16), (x, y, z) => [x * (1 + 0.1 * ramp(0.09, 0.02, y)), y, z]);
  const snout = moulded(egg([0.1, 0.078, 0.15], [0, 0.036, 0.098], [0.07, 0, 0], 18, 14), (x, y, z) => {
    const k = 1 - 0.52 * ramp(0.07, 0.17, z);
    return [x * k, 0.036 + (y - 0.036) * k, z];
  });
  const snoutCoat = mixed(white, red, (at) => ramp(0.038, 0.05, at[1] - Math.abs(at[0]) * 0.2 + 0.003 * wavy(at)));
  const ear = (s: number, size: number, off: number) => put(turned([[0.02 * size, -0.054 * size], [0.046 * size, -0.05 * size], [0.038 * size, -0.01 * size], [0.02 * size, 0.034 * size], [0.009 * size, 0.05 * size], [0, 0.054 * size]], 14), [s * 0.066, 0.165, -0.012 + off], [-0.05, s * 0.25, -s * 0.2], [1, 1, 0.5]);
  // The tail starts at the back and comes to the front on one side.
  const tail = put(pipe([[0.0, -0.13, -0.058], [0.062, -0.122, -0.046], [0.088, -0.088, 0.002], [0.076, -0.052, 0.05], [0.036, -0.03, 0.078]], 0.03, 20, 12));
  const tip = mixed(red, white, (at) => ramp(0.034, 0.056, at[2] + 0.004 * wavy(at)));
  const swing = ([, , z]: XYZ) => 0.4 * ramp(-0.04, 0.08, z);
  return [
    ...furry(skull, coat, 53, { many: 64, long: 0.024, wide: 0.02, comb: ([x, y]) => [x * 6, y > 0.1 ? 0 : -0.7, -0.9], bare: ([, , z]) => z > 0.062 }),
    // Whiskers of the cheeks.
    ...both((s) => [pelt(tufts(egg([0.05, 0.076, 0.07], [s * 0.094, 0.036, 0.026]), 59 + s, { many: 26, long: 0.038, wide: 0.026, lie: 0.74, comb: () => [s, -0.6, -0.3], loose: 0.4 }), white)]),
    pelt(snout, snoutCoat), ...nose([0, 0.05, 0.17], [0.03, 0.024, 0.024], C.ink), ...eyes(0.048, 0.08, 0.075, 0.0195, 0.42),
    ...both((s) => [
      pelt(ear(s, 1, 0), mixed(red, dark, (at) => ramp(0.158, 0.186, at[1] + 0.004 * wavy(at))), { loose: ([, y]) => 0.35 * ramp(0.12, 0.22, y) }),
      pelt(ear(s, 0.68, 0.0155), white, { loose: ([, y]) => 0.35 * ramp(0.12, 0.22, y) }),
      pelt(tufts(egg([0.03, 0.03, 0.012], [s * 0.056, 0.134, 0.016]), 61 + s, { many: 8, long: 0.036, wide: 0.014, lie: 0.7, comb: () => [s * 0.3, 1, 0.2], loose: 0.4 }), white),
    ]),
    ...furry(neck(), mixed(red, white, bib), 67, { many: 64, long: 0.034, wide: 0.022, bare: ([, y]) => y < -0.14 }),
    ...furry(tail, tip, 71, { many: 58, long: 0.038, wide: 0.027, lie: 0.8, comb: ([x, , z]) => [z * 9 + 0.1, 0.5, -x * 9 + 0.5], loose: 0.35, rest: swing }),
    ...cuffParts(c),
  ];
}

/** Stripes sewn on all over, white cheeks and round ears. */
function tiger(c: Coat): Part[] {
  const [fur, white, dark] = [plain(c.base), plain(c.second), plain(c.mark)];
  const face = (at: XYZ) => ramp(0.052, 0.036, at[1] - Math.abs(at[0]) * 0.28 + 0.005 * wavy(at)) * ramp(0.02, 0.05, at[2]);
  const brow = (at: XYZ) => ramp(0.019, 0.011, Math.hypot(Math.abs(at[0]) - 0.046, (at[1] - 0.114) * 1.4)) * ramp(0.04, 0.06, at[2]);
  const coat = mixed(fur, white, (at) => Math.max(face(at), brow(at)));
  const skull = egg([0.206, 0.176, 0.182], [0, 0.066, 0.004], [0, 0, 0], 28, 18);
  const chest = put(turned([[0.02, -0.154], [0.052, -0.15], [0.057, -0.135], [0.061, -0.06], [0.066, 0.02]], 26));
  return [
    ...furry(skull, coat, 73, { many: 46, long: 0.02, wide: 0.022, comb: ([x, y]) => [x * 6, y > 0.1 ? 0.1 : -0.8, -0.8], bare: ([, y, z]) => z > 0.062 || y > 0.11 }),
    // Three on the forehead, the others come from the back on both sides.
    ...stripes(skull, 0.066, [
      { from: [-0.42, 1.0], to: [0.42, 1.0], wide: 0.085, sag: 0.05 }, { from: [-0.3, 0.76], to: [0.3, 0.76], wide: 0.07, sag: 0.04 }, { from: [-1.1, 1.26], to: [1.1, 1.26], wide: 0.09, sag: 0.05 },
      ...[1, -1].flatMap((s): Stroke[] => [
        { from: [s * 1.2, 0.2], to: [s * 2.6, 0.34], wide: 0.13, sag: 0.05 }, { from: [s * 1.5, -0.24], to: [s * 2.8, -0.1], wide: 0.13, sag: 0.05 },
        { from: [s * 1.75, 0.66], to: [s * 2.95, 0.78], wide: 0.13, sag: 0.05 },
      ]),
    ]).map((geo) => pelt(geo, dark)),
    ...both((s) => [
      ...furry(egg([0.066, 0.056, 0.064], [s * 0.026, 0.032, 0.094], [0, s * 0.2, 0], 16, 10), white, 79 + s, { many: 12, long: 0.014, wide: 0.016, comb: () => [s, -0.8, -0.4], bare: ([, , z]) => z > 0.11 }),
      pelt(tufts(egg([0.04, 0.08, 0.06], [s * 0.094, 0.03, 0.022]), 83 + s, { many: 20, long: 0.032, wide: 0.026, lie: 0.74, comb: () => [s, -0.8, -0.1], loose: 0.4 }), mixed(white, dark, (at) => ramp(0.55, 0.8, Math.sin(at[1] * 130 + 0.6)))),
      pelt(egg([0.074, 0.072, 0.038], [s * 0.08, 0.146, -0.01], [0, s * 0.3, -s * 0.5], 18, 12), dark, { loose: ([, y]) => 0.3 * ramp(0.12, 0.18, y) }),
      pelt(egg([0.048, 0.046, 0.02], [s * 0.079, 0.144, 0.0065], [0, s * 0.3, -s * 0.5], 14, 10), white, { loose: ([, y]) => 0.3 * ramp(0.12, 0.18, y) }),
    ]),
    pelt(egg([0.05, 0.03, 0.05], [0, 0.012, 0.082], [0, 0, 0], 12, 8), white),
    ...nose([0, 0.056, 0.121], [0.036, 0.022, 0.022], C.petals[2]), ...mouth(0.03, 0.127, 0.022), ...eyes(0.05, 0.078, 0.083, 0.0215, 0.4),
    ...furry(chest, mixed(fur, white, (at) => ramp(0.028, 0.044, at[2] - Math.abs(at[0]) * 0.8)), 97, { many: 26, long: 0.024, wide: 0.024, bare: ([, y, z]) => y < -0.14 || (z < 0.02 && y < -0.03) }),
    ...stripes(chest, null, [1, -1].flatMap((s) => [-0.045, -0.083, -0.121].map((y): Stroke => ({ from: [s * 0.72, y - 0.004], to: [s * 2.7, y + 0.006], wide: 0.0135, sag: 0.006 })))).map((geo) => pelt(geo, dark)),
    ...cuffParts(c),
  ];
}

/** Ears like two powder puffs and a nose as large as a spoon. */
function koala(c: Coat): Part[] {
  const [grey, light] = [plain(c.base), plain(c.second)];
  const skull = egg([0.194, 0.178, 0.176], [0, 0.06, 0], [0, 0, 0], 26, 16);
  const coat = mixed(grey, light, (at) => ramp(0.026, 0.004, at[1] + 0.005 * wavy(at)) * ramp(0.01, 0.05, at[2]));
  const puff = (s: number) => egg([0.126, 0.126, 0.066], [s * 0.118, 0.122, -0.008], [0, s * 0.3, 0], 18, 12);
  return [
    ...furry(skull, coat, 101, { many: 74, long: 0.026, wide: 0.022, comb: ([x, y]) => [x * 6, y > 0.1 ? 0 : -1, -0.5], bare: ([, , z]) => z > 0.068 }),
    ...both((s) => {
      const inner = (at: XYZ) => ramp(0.012, 0.03, at[2]) * ramp(0.054, 0.034, Math.hypot(at[0] - s * 0.118, at[1] - 0.114) + 0.004 * wavy(at));
      return furry(puff(s), mixed(grey, light, inner), 103 + s, {
        many: 84, long: 0.027, wide: 0.027, lie: 0.7, comb: ([x, y]) => [x - s * 0.1, (y - 0.12) * 1.1 - 0.01, 0.004], loose: 0.45, bend: 0.1, rest: ([x]) => 0.35 * ramp(0.07, 0.17, Math.abs(x)),
      });
    }),
    // The nose is leather, high and narrow.
    { geo: moulded(pillow(0.052, 0.082, 0.04, 0.9, 0.86, 18, 14), (x, y, z) => [x * (1 - 0.24 * ramp(0, 0.04, y)), y, z + 0.008 * ramp(0.02, -0.04, y)]), color: C.ink, finish: "lacquer", at: [0, 0.056, 0.092], turn: [-0.12, 0, 0] },
    { geo: blob(2), color: C.white, finish: "plastic", at: [-0.009, 0.082, 0.109], scale: [0.006, 0.009, 0.003], turn: [-0.3, 0, 0] },
    pelt(egg([0.08, 0.036, 0.05], [0, 0.004, 0.072], [0, 0, 0], 14, 8), light), ...mouth(0.007, 0.1, 0.02), ...eyes(0.054, 0.076, 0.079, 0.0185, 0.42),
    ...furry(neck(), mixed(grey, light, (at) => ramp(0.012, 0.034, at[2] - Math.abs(at[0]) * 0.6 + 0.005 * wavy(at))), 107, { many: 66, long: 0.036, wide: 0.023, bare: ([, y]) => y < -0.14 }),
    ...cuffParts(c),
  ];
}

/** Round head, broad bill, a white ring and two small wings. */
function duck(c: Coat): Part[] {
  const drake = c.second === C.shoe;
  const [head, chest] = [plain(c.base), plain(c.second)];
  const skull = egg([0.162, 0.164, 0.17], [0, 0.078, 0], [0, 0, 0], 24, 16);
  const bill = (low: boolean) => moulded(pillow(0.084, low ? 0.016 : 0.026, 0.1, 0.8, 0.7, 20, 10), (x, y, z) => [x * (0.8 + 0.24 * ramp(-0.02, 0.04, z)), y + (low ? 0 : 0.012 * ramp(0.02, 0.05, z) + 0.022 * ramp(0.0, -0.05, z)), z]);
  return [
    ...furry(skull, head, 109, { many: 58, long: 0.02, wide: 0.019, comb: ([, y]) => [0, y > 0.1 ? 0 : -0.8, -1], bare: ([x, y, z]) => z > 0.06 && y < 0.12 && Math.abs(x) < 0.07 }),
    // Two or three feathers that never lie down.
    pelt(tufts(egg([0.02, 0.016, 0.02], [0, 0.155, -0.02]), 113, { many: 7, long: 0.04, wide: 0.02, lie: 0.7, comb: ([x]) => [x * 60, 0.5, -1], loose: 0.9, bend: 0.05 }), head),
    { geo: bill(false), color: c.mark, finish: "plastic", at: [0, 0.062, 0.108], turn: [0.1, 0, 0] },
    { geo: bill(true), color: c.mark, finish: "plastic", at: [0, 0.046, 0.1], turn: [0.2, 0, 0], scale: [0.88, 1, 0.9] },
    ...both((s): Part[] => [{ geo: blob(1), color: C.shoe, finish: "plastic", at: [s * 0.013, 0.083, 0.106], scale: [0.0045, 0.0025, 0.007], turn: [0.35, s * 0.2, 0] }]),
    ...eyes(0.056, 0.1, 0.06, 0.0195, 0.62),
    pelt(put(turned([[0.05, -0.02], [0.066, -0.014], [0.068, 0.0], [0.06, 0.012]], 22)), plain(drake ? C.white : c.base)),
    ...furry(put(turned([[0.02, -0.154], [0.052, -0.15], [0.072, -0.11], [0.076, -0.07], [0.066, -0.03], [0.058, -0.012]], 24)), chest, 127, { many: 56, long: 0.03, wide: 0.024, bare: ([, y]) => y < -0.142 || y > -0.03 }),
    ...both((s) => furry(egg([0.024, 0.09, 0.082], [s * 0.076, -0.078, -0.012], [0.5, 0, s * 0.14], 12, 10), plain(drake ? C.stone[2] : c.base), 131 + s, { many: 18, long: 0.04, wide: 0.026, lie: 0.86, comb: () => [0, -0.7, -1], loose: 0.6, rest: ([, , z]) => 0.4 * ramp(0.02, -0.06, z) })),
    ...cuffParts(c),
  ];
}

/** A stern look under heavy brows, a hooked beak and a collar of feathers. */
function eagle(c: Coat): Part[] {
  const [head, body] = [plain(c.base), plain(c.second)];
  const skull = egg([0.168, 0.168, 0.178], [0, 0.076, 0], [0, 0, 0], 24, 16);
  const beak = moulded(pillow(0.052, 0.062, 0.098, 0.9, 0.9, 18, 14), (x, y, z) => {
    const k = ramp(-0.01, 0.05, z);
    return [x * (1 - 0.55 * k), y * (1 - 0.35 * k) - 0.034 * k * k, z];
  });
  const collar = put(turned([[0.03, -0.075], [0.074, -0.06], [0.082, -0.03], [0.072, 0.01]], 24));
  return [
    ...furry(skull, head, 137, { many: 92, long: 0.034, wide: 0.024, lie: 0.8, comb: ([x, y]) => [x * 3, y > 0.11 ? 0 : -0.9, -1], bare: ([x, y, z]) => z > 0.052 && y < 0.118 && Math.abs(x) < 0.07 }),
    { geo: beak, color: c.mark, finish: "lacquer", at: [0, 0.062, 0.114] },
    { geo: pipe([[-0.021, 0.05, 0.112], [-0.012, 0.045, 0.136], [0, 0.042, 0.146], [0.012, 0.045, 0.136], [0.021, 0.05, 0.112]], 0.0022, 12, 5), color: C.woodDark, finish: "plastic" },
    ...eyes(0.05, 0.086, 0.07, 0.0205, 0.5, c.mark),
    ...both((s): Part[] => [pelt(egg([0.062, 0.02, 0.034], [s * 0.045, 0.109, 0.074], [0.2, s * 0.6, s * 0.36], 14, 8), head)]),
    ...furry(collar, head, 139, { many: 52, long: 0.05, wide: 0.026, lie: 0.82, loose: 0.4 }),
    ...furry(put(turned([[0.02, -0.154], [0.052, -0.15], [0.068, -0.12], [0.07, -0.08], [0.064, -0.05]], 24)), body, 149, { many: 40, long: 0.038, wide: 0.028, lie: 0.84, bare: ([, y]) => y < -0.142 }),
    ...both((s) => furry(egg([0.026, 0.116, 0.09], [s * 0.078, -0.084, -0.014], [0.3, 0, s * 0.1], 12, 10), body, 151 + s, { many: 26, long: 0.046, wide: 0.026, lie: 0.88, comb: () => [0, -1, -0.6], loose: 0.6, rest: ([, y]) => 0.4 * ramp(-0.05, -0.14, y) })),
    ...cuffParts(c),
  ];
}

/** Patches of a giraffe in five rows around the neck, one row between the next. */
const PATCHES = Array.from({ length: 30 }, (_, i): [number, number, number] => {
  const row = Math.floor(i / 6);
  return [((i % 6) / 6 + (row % 2) / 12) * TURN + (dice(i) - 0.5) * 0.16, -0.122 + row * 0.037 + (dice(i + 40) - 0.5) * 0.008, 0.0195 - row * 0.0008 + 0.003 * dice(i + 80)];
});

/** Long neck with patches, a soft long nose, two little horns and a mane. */
function giraffe(c: Coat): Part[] {
  const [ground, patch, dark] = [plain(c.base), plain(c.second), plain(c.mark)];
  const long = put(turned([[0.02, -0.154], [0.052, -0.15], [0.055, -0.138], [0.053, -0.04], [0.05, 0.06]], 26));
  const skull = egg([0.132, 0.12, 0.15], [0, 0.104, 0.006], [0.12, 0, 0], 22, 14);
  const snout = moulded(egg([0.088, 0.074, 0.15], [0, 0.076, 0.096], [0.3, 0, 0], 20, 14), (x, y, z) => [x * (1 + 0.16 * ramp(0.11, 0.15, z)), y, z]);
  const muzzle = mixed(ground, mixed(ground, plain(C.white), () => 0.55), (at) => ramp(0.1, 0.122, at[2] + 0.004 * wavy(at)));
  return [
    ...furry(skull, mixed(ground, patch, (at) => ramp(0.13, 0.144, at[1] + 0.004 * wavy(at))), 157, { many: 40, long: 0.016, wide: 0.02, comb: () => [0, -0.4, -1], bare: ([, , z]) => z > 0.05 }),
    pelt(snout, muzzle),
    ...both((s): Part[] => [
      { geo: blob(1), color: c.mark, finish: "plastic", at: [s * 0.02, 0.078, 0.166], scale: [0.0055, 0.0045, 0.004], turn: [0, s * 0.5, 0] },
      // Horns with a dark brush on top.
      pelt(put(tube(0.0115, 0.014, 0.056, 12), [s * 0.032, 0.178, -0.01], [-0.12, 0, -s * 0.16]), ground), pelt(egg([0.036, 0.034, 0.036], [s * 0.037, 0.21, -0.014], [0, 0, 0], 12, 8), dark),
      pelt(tufts(egg([0.034, 0.032, 0.034], [s * 0.037, 0.211, -0.014], [0, 0, 0], 10, 6), 163 + s, { many: 20, long: 0.015, wide: 0.015, lie: 0.62, comb: () => [0, 1, 0], loose: 0.2 }), dark),
      // Ears to the sides.
      pelt(put(pillow(0.09, 0.044, 0.02, 0.9, 0.8, 16, 10), [s * 0.096, 0.134, -0.012], [0, s * 0.35, s * 0.2]), ground, { loose: ([x]) => 0.7 * ramp(0.06, 0.14, Math.abs(x)) }),
      pelt(put(pillow(0.062, 0.026, 0.012, 0.9, 0.8, 14, 8), [s * 0.098, 0.134, -0.0035], [0, s * 0.35, s * 0.2]), mixed(patch, ground, () => 0.35), { loose: ([x]) => 0.7 * ramp(0.06, 0.14, Math.abs(x)) }),
    ]),
    ...mouth(0.054, 0.158, 0.024, c.mark), ...eyes(0.056, 0.116, 0.054, 0.0205, 0.75),
    pelt(long, ground), ...patches(long, PATCHES, 5).map((geo) => pelt(geo, patch)),
    // The mane runs down the back.
    pelt(tufts(put(pillow(0.022, 0.27, 0.026, 0.9, 0.9, 10, 16), [0, 0.01, -0.054], [-0.06, 0, 0]), 167, { many: 56, long: 0.032, wide: 0.024, lie: 0.55, comb: () => [0, -0.35, -1], loose: 0.7, bare: (_, [, , z]) => z > 0.2 }), dark),
    ...cuffParts(c),
  ];
}

/** A pointed face that looks out of a coat of spikes. */
function hedgehog(c: Coat): Part[] {
  const [face, dark, tips] = [plain(c.base), rgb(c.second), rgb(c.mark)];
  const body = egg([0.19, 0.18, 0.18], [0, 0.066, -0.004], [0, 0, 0], 24, 16);
  const snout = moulded(egg([0.124, 0.1, 0.13], [0, 0.046, 0.076], [0.02, 0, 0], 22, 16), (x, y, z) => {
    const k = 1 - 0.6 * ramp(0.07, 0.145, z);
    return [x * k, 0.05 + (y - 0.05) * k, z];
  });
  /** The edge of the spikes runs around the face like a hood. */
  const open = ([x, y, z]: XYZ) => z > 0.034 + Math.max(0, y - 0.09) * 1.2 && Math.hypot(x, y - 0.046) < 0.084;
  const spikes = tufts(body, 173, { many: 190, long: 0.046, wide: 0.0165, lie: 0.42, comb: ([x, y]) => [x * 5, y > 0.1 ? 0.3 : -0.8, -1.1], bare: open, loose: 0.12, bend: 0 });
  // Dark at the root, light at the tip.
  const hang: number[] = spikes.userData.loose;
  const place = spikes.getAttribute("position");
  const tone = new Map(hang.map((h, i) => [`${place.getX(i).toFixed(5)} ${place.getY(i).toFixed(5)} ${place.getZ(i).toFixed(5)}`, h > 0.1]));
  return [
    pelt(body, mixed(plain(c.second), face, (at) => (open(at) ? 1 : 0))),
    pelt(spikes, ([x, y, z]) => (tone.get(`${x.toFixed(5)} ${y.toFixed(5)} ${z.toFixed(5)}`) ? tips : dark)),
    ...furry(snout, face, 179, { many: 34, long: 0.016, wide: 0.015, comb: ([x, y]) => [x * 9, (y - 0.05) * 9, -1], bare: ([, , z]) => z > 0.09 }),
    { geo: blob(3), color: C.ink, finish: "lacquer", at: [0, 0.056, 0.144], scale: 0.0165 }, { geo: blob(1), color: C.white, finish: "plastic", at: [-0.005, 0.064, 0.157], scale: 0.0036 },
    ...mouth(0.03, 0.123, 0.018), ...eyes(0.04, 0.076, 0.088, 0.0185, 0.4),
    ...both((s): Part[] => [
      pelt(egg([0.044, 0.044, 0.02], [s * 0.072, 0.112, 0.048], [0, s * 0.5, 0], 14, 10), face), { geo: blob(2), color: C.cheek, finish: "plush", at: [s * 0.0735, 0.111, 0.0555], scale: [0.0125, 0.0125, 0.0045], turn: [0, s * 0.5, 0] },
      { geo: blob(2), color: C.cheek, finish: "plush", at: [s * 0.052, 0.046, 0.092], scale: [0.011, 0.008, 0.005], turn: [0, s * 0.8, 0] },
    ]),
    ...furry(neck(0.064, 0.05), face, 181, { many: 46, long: 0.028, wide: 0.021, bare: ([, y]) => y < -0.142 }),
    ...cuffParts(c),
  ];
}

/** Two discs with enormous eyes, tufts like ears and a speckled chest. */
function owl(c: Coat): Part[] {
  const [wing, light, dark] = [plain(c.base), plain(c.second), plain(c.mark)];
  const skull = egg([0.206, 0.176, 0.166], [0, 0.066, 0], [0, 0, 0], 28, 18);
  const disc = (s: number) => put(turned([[0.05, -0.012], [0.054, 0.0], [0.045, 0.008], [0.03, 0.004], [0, 0.002]], 22), [s * 0.0455, 0.07, 0.077], [HALF, 0, -s * 0.24]);
  /** Small dark bows on the chest, one row between the next. */
  const flecks = (at: XYZ) => {
    const a = Math.atan2(at[0], at[2]);
    const row = Math.floor(at[1] / 0.026);
    return ramp(0.5, 0.75, Math.cos(a * 9 + row * Math.PI)) * ramp(0.35, 0.65, Math.sin((at[1] / 0.026 - row) * Math.PI)) * ramp(0.0, 0.02, at[2]);
  };
  const chest = put(turned([[0.02, -0.154], [0.052, -0.15], ...Array.from({ length: 9 }, (_, i): [number, number] => [0.058 + 0.014 * Math.sin((i / 8) * Math.PI), -0.136 + i * 0.016]), [0.062, 0.02]], 40));
  return [
    ...furry(skull, wing, 191, { many: 74, long: 0.028, wide: 0.022, comb: ([x, y]) => [x * 4, y > 0.1 ? 0 : -1, -0.7], bare: ([, , z]) => z > 0.055 }),
    ...both((s) => [
      pelt(disc(s), light),
      // Feathers around the disc.
      pelt(tufts(put(new THREE.TorusGeometry(0.05, 0.007, few(6, 4), few(22)), [s * 0.0455, 0.07, 0.073], [0, s * 0.24, 0]), 193 + s, { many: 44, long: 0.02, wide: 0.021, lie: 0.86, comb: ([x, y]) => [x - s * 0.0455, y - 0.07, -0.022], loose: 0.15, bend: 0 }), mixed(light, dark, () => 0.32)),
      ...furry(put(tube(0.004, 0.026, 0.066, 12), [s * 0.076, 0.156, 0.012], [0.1, 0, -s * 0.5]), mixed(wing, dark, (at) => ramp(0.14, 0.18, at[1])), 197 + s, { many: 16, long: 0.034, wide: 0.017, lie: 0.75, comb: () => [s * 0.6, 1, -0.1], loose: 0.5, rest: ([, y]) => 0.4 * ramp(0.13, 0.19, y) }),
      ...furry(egg([0.028, 0.124, 0.086], [s * 0.078, -0.07, -0.012], [0.24, 0, s * 0.12], 14, 12), wing, 199 + s, { many: 28, long: 0.04, wide: 0.026, lie: 0.88, comb: () => [0, -1, -0.5], loose: 0.55, rest: ([, y]) => 0.45 * ramp(-0.04, -0.13, y) }),
    ]),
    ...eyes(0.0455, 0.07, 0.083, 0.031, 0.24, C.yellow),
    { geo: moulded(pillow(0.026, 0.04, 0.03, 0.9, 0.9, 14, 12), (x, y, z) => [x * (1 - 0.7 * ramp(0.004, -0.02, y)), y, z * (1 - 0.3 * ramp(0, -0.02, y))]), color: C.orange, finish: "lacquer", at: [0, 0.046, 0.102], turn: [0.15, 0, 0] },
    ...furry(chest, mixed(light, dark, flecks), 211, { many: 40, long: 0.024, wide: 0.022, bare: ([, y, z]) => y < -0.142 || z > 0.03 }),
    ...cuffParts(c),
  ];
}

const ANIMALS: Record<Exclude<CoverId, "none">, (coat: Coat) => Part[]> = { dog, shaggy, fox, tiger, koala, duck, eagle, giraffe, hedgehog, owl };

/** The model of a headcover, null for a bare club. `close` is the one for close up. */
export function coverModel({ id, coat }: Cap, close = true): THREE.BufferGeometry | null {
  if (id === "none") return null;
  return fromShelf(`cover ${id} ${coat}${close ? "" : " far"}`, () => {
    near = close;
    return buildLoose(ANIMALS[id](COATS[coat]));
  });
}

/** What is left of any of them in its shadow. */
export const coverShade = (): THREE.BufferGeometry =>
  fromShelf("cover shade", () => {
    near = false;
    return full.build([
      { geo: full.blob(1), color: C.ink, at: [0, 0.066, 0], scale: [0.105, 0.09, 0.095] }, { geo: full.tube(0.066, 0.052, 0.24, 8), color: C.ink, at: [0, -0.1, 0] },
    ]);
  });

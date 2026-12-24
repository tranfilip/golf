/** Where every corner of a part lies on its surface: across the grain, along it, and the finish. The shader in finish.ts draws from that. */
import * as THREE from "three";
import { AROUND, CENTRED, kindOf, type Finish } from "./finish";

type Three = [number, number, number];
/** How a part was made: with flat faces, as a `chunk`, on a lathe around its own y axis, or as a bent pipe with a certain radius and length. */
export type Form = "box" | "chunk" | "round" | { r: number; len: number };
export type FinishOf = Finish | ((middle: Three, normal: Three) => Finish);
/** Own place on the surface for a corner, in place of the usual one. */
export type LayOf = (at: Three) => [across: number, along: number];

const TURN = Math.PI * 2;
/** Finishes that run along the longest side of a box. All others stand upright. */
const LONG: ReadonlySet<Finish> = new Set(["wood", "painted", "metal", "canvas"]);
/** What wears off at the edges, and how much lighter it gets there. */
const WORN: Partial<Record<Finish, number>> = { wood: 0.2, painted: 0.13, stone: 0.12, metal: 0.16, end: 0.1 };

const roll = (n: number) => {
  const h = Math.sin(n * 91.7 + 47.3) * 24634.6345;
  return h - Math.floor(h);
};

/** How long a pattern is that has to meet itself after one turn, in its own units. */
const timesAround = (r: number, { unit, by }: { unit: number; by: number }) => Math.max(1, Math.round((TURN * r) / unit / by)) * by;

/**
 * @param g     loose triangles, before the part is turned and moved
 * @param size  how much it gets larger along its own axes
 * @param uv    of a pipe
 * @returns `lay` for the shader and `worn`, a factor for the colour of each corner
 */
export function surfaceOf(
  g: THREE.BufferGeometry, form: Form, size: THREE.Vector3, finish: FinishOf, own: LayOf | undefined, seed: number, uv?: ArrayLike<number>,
): { lay: Float32Array; worn: Float32Array } {
  const p = g.getAttribute("position").array;
  const n = p.length / 3;
  const lay = new Float32Array(n * 3);
  const worn = new Float32Array(n).fill(1);
  if (finish === "plain") return { lay, worn };
  const q = new Float32Array(n * 3);
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  const scale = [Math.abs(size.x), Math.abs(size.y), Math.abs(size.z)];
  let far = 0;
  for (let i = 0; i < n * 3; i++) {
    const k = i % 3;
    const v = p[i] * scale[k];
    q[i] = v;
    if (v < low[k]) low[k] = v;
    if (v > high[k]) high[k] = v;
    if (k === 2) far = Math.max(far, v * v + q[i - 2] * q[i - 2]);
  }
  const r = Math.sqrt(far);
  const wide = [high[0] - low[0], high[1] - low[1], high[2] - low[2]];
  const middle = [(high[0] + low[0]) / 2, (high[1] + low[1]) / 2, (high[2] + low[2]) / 2];
  const long = wide[0] >= wide[1] && wide[0] >= wide[2] ? 0 : wide[1] >= wide[2] ? 1 : 2;
  const [offX, offY] = [roll(seed) * 9, roll(seed + 0.37) * 9];
  const nor = form === "chunk" || form === "round" ? g.getAttribute("normal")?.array : undefined;
  /** Which way the corner of a chunk looks, −1 where it lies on a round edge. */
  const facing = (i: number) => {
    for (let k = 0; k < 3; k++) if (Math.abs(nor![i * 3 + k]) > 0.985) return k;
    return -1;
  };
  /** How far it is around a chunk that lies along `run`, so that the grain goes on over its round edges. */
  const about = (i: number, run: number) => {
    const a = (run + 1) % 3;
    const b = (run + 2) % 3;
    const ha = wide[a] / 2;
    const hb = wide[b] / 2;
    const u = q[i * 3 + a] - middle[a];
    const v = q[i * 3 + b] - middle[b];
    if (Math.abs(u) * hb >= Math.abs(v) * ha - 1e-7) return u > 0 ? v : 2 * (ha + hb) - v;
    return v > 0 ? hb + ha - u : 3 * (ha + hb) + u;
  };
  // What follows from the finish, looked up again only when another one comes along. There are a great many faces.
  let kind: Finish = "plain";
  let [id, wear, centred, around] = [0, 0, true, undefined as (typeof AROUND)[Finish]];
  const use = (next: Finish) => {
    if (next === kind) return;
    kind = next;
    [id, wear, centred, around] = [kindOf[next], WORN[next] ?? 0, CENTRED.has(next), AROUND[next]];
  };
  const put = (i: number, across: number, along: number) => {
    lay[i * 3] = centred ? across : across + offX;
    lay[i * 3 + 1] = centred ? along : along + offY;
    lay[i * 3 + 2] = id;
  };
  const [face, turn] = [[0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < n; i += 3) {
    const o = i * 3;
    // Two sides of the triangle, one after the other, and what is square to both.
    for (let k = 0; k < 3; k++) {
      const a = (k + 1) % 3;
      const b = (k + 2) % 3;
      face[k] = (q[o + 3 + a] - q[o + a]) * (q[o + 6 + b] - q[o + b]) - (q[o + 3 + b] - q[o + b]) * (q[o + 6 + a] - q[o + a]);
    }
    const l = Math.sqrt(face[0] * face[0] + face[1] * face[1] + face[2] * face[2]) || 1;
    for (let k = 0; k < 3; k++) face[k] /= l;
    const fx = Math.abs(face[0]);
    const fy = Math.abs(face[1]);
    const fz = Math.abs(face[2]);
    use(typeof finish === "string" ? finish : finish([(q[o] + q[o + 3] + q[o + 6]) / 3, (q[o + 1] + q[o + 4] + q[o + 7]) / 3, (q[o + 2] + q[o + 5] + q[o + 8]) / 3], [face[0], face[1], face[2]]));
    if (kind === "plain") continue;

    if (own) {
      for (let j = i; j < i + 3; j++) put(j, ...own([q[j * 3], q[j * 3 + 1], q[j * 3 + 2]]));
    } else if (typeof form === "object") {
      // The seam of a pipe is hidden the same way as that of a post.
      const full = around ? timesAround(form.r, around) : TURN * form.r;
      for (let j = i; j < i + 3; j++) {
        const t = uv![j * 2 + 1];
        put(j, (around ? t : 0.5 - Math.abs(t - 0.5)) * full, uv![j * 2] * form.len);
      }
    } else if (kind === "tiles") {
      // Rows along the eaves, whichever way a roof leans.
      const up = Math.sqrt(Math.max(1e-6, 1 - face[1] * face[1]));
      for (let j = i; j < i + 3; j++) {
        const x = q[j * 3];
        const y = q[j * 3 + 1];
        const z = q[j * 3 + 2];
        put(j, (x * face[2] - z * face[0]) / up, y * up - ((x * face[0] + z * face[2]) * face[1]) / up);
      }
    } else if (form === "round" && (around || fy < 0.78)) {
      // In the middle of a lid there is no angle, it takes the mean of the two others.
      let sum = 0;
      let known = 0;
      for (let k = 0; k < 3; k++) {
        const x = q[o + k * 3];
        const z = q[o + k * 3 + 2];
        turn[k] = x * x + z * z < 1e-10 ? NaN : Math.atan2(x, z);
        if (Number.isNaN(turn[k])) continue;
        const near = known ? sum / known : turn[k];
        if (turn[k] - near > Math.PI) turn[k] -= TURN;
        else if (turn[k] - near < -Math.PI) turn[k] += TURN;
        sum += turn[k];
        known++;
      }
      const full = around ? timesAround(r, around) : 0;
      for (let k = 0; k < 3; k++) {
        const a = Number.isNaN(turn[k]) ? sum / (known || 1) : turn[k];
        const y = q[o + k * 3 + 1];
        // Needles want to know how far it is from the rim of their storey to its tip.
        const along = kind === "leaf" ? y / around!.unit : kind === "needle" ? (y - low[1]) / wide[1] : y;
        // The others are mirrored at the back, so that both ends meet there.
        put(i + k, around ? (a / TURN) * full : (Math.abs(a) > Math.PI ? TURN - Math.abs(a) : Math.abs(a)) * r, along);
        if (!wear || kind === "stone") continue;
        const up = nor ? Math.abs(nor[(i + k) * 3 + 1]) : fy;
        if (up > 0.3 && (up < 0.95 || fy < 0.95)) worn[i + k] = 1 + wear;
      }
    } else if (form === "round") {
      // Tops and bottoms: a sawn trunk shows its rings.
      if (kind === "wood") use("end");
      for (let j = i; j < i + 3; j++) put(j, q[j * 3], q[j * 3 + 2]);
    } else {
      const to = fx >= fy && fx >= fz ? 0 : fy >= fz ? 1 : 2;
      const most = Math.max(fx, fy, fz);
      const run = LONG.has(kind) ? long : to === 1 ? 2 : 1;
      const bound = form === "chunk" && !around && !centred;
      // The round rim of a cut belongs to the sides of a chunk.
      if (bound && (to !== run || most < 0.985)) {
        const all = 2 * (wide[(run + 1) % 3] + wide[(run + 2) % 3]);
        for (let k = 0; k < 3; k++) turn[k] = about(i + k, run);
        const last = Math.max(turn[0], turn[1], turn[2]);
        for (let k = 0; k < 3; k++) put(i + k, last - turn[k] > all / 2 ? turn[k] + all : turn[k], q[o + k * 3 + run]);
        // The same as below, but told by each corner, so that the faces can share it.
        for (let k = 0; k < 3; k++) turn[k] = facing(i + k);
        const bevel = most < 0.985 && turn[0] >= 0 && turn[1] >= 0 && turn[2] >= 0;
        for (let k = 0; k < 3; k++) {
          const way = turn[k];
          if (way < 0 || bevel) worn[i + k] = 1 + wear;
          else if (kind === "wood" && way !== run && wide[3 - way - run] < wide[way] * 0.5) worn[i + k] = 0.8;
        }
        continue;
      }
      const sawn = to === run;
      const a = sawn ? (to + 1) % 3 : 3 - to - run;
      const b = sawn ? (to + 2) % 3 : run;
      // Round edges are where hands and shoes have rubbed. The narrow sides of a board lie in its own shade.
      const shade = most < 0.985 ? 1 + wear : kind === "wood" && !sawn && wide[a] < wide[to] * 0.5 ? 0.8 : 1;
      if (sawn && kind === "wood") use("end");
      const f = around ? 1 / around.unit : 1;
      const x0 = centred ? middle[a] : 0;
      const y0 = centred ? middle[b] : 0;
      for (let j = i; j < i + 3; j++) {
        put(j, (q[j * 3 + a] - x0) * f, (q[j * 3 + b] - y0) * (kind === "leaf" ? f : 1));
        worn[j] = shade;
      }
    }
  }
  return { lay, worn };
}

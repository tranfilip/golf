/** Models of grass, flowers, reeds and lilies. All plants of a patch are one model, so that a patch is a single draw call. */
import * as THREE from "three";
import type { Theme } from "@/game/course/types";
import { TUFT, type Plant } from "@/game/decor";
import { hash2 } from "@/game/geom";
import { tonesOf } from "@/game/look";
import { C, mix, rgb, shade, type RGB } from "@/game/palette";
import type { Terrain } from "@/game/terrain";

const PATCH = 44;
export const TUFT_PATCH = 26;

/** Tones of the long grass and its tips. It has those of the ground it grows on. */
type Blades = { grass: readonly RGB[]; tip: RGB };
const dressed = new Map<Theme | undefined, Blades>();
function bladesOf(theme: Theme | undefined): Blades {
  let b = dressed.get(theme);
  if (!b) {
    // What looks out of the snow is dry.
    const { rough, rough2, rough3 } = theme === "winter" ? { rough: "#c9ad72", rough2: "#d8c08a", rough3: "#a98d5c" } : tonesOf(theme);
    const tip = theme === "winter" ? "#f1e7c8" : theme === "vines" ? "#c0b15c" : theme === "heap" ? "#97ab5c" : theme === "links" ? "#c4b468" : theme === "maquis" ? "#bbae5e" : theme === "cliffs" ? "#9fb85a" : theme === "volcano" ? "#8fcf52" : "#86bf4e";
    dressed.set(theme, (b = { grass: [rgb(rough), rgb(rough2), rgb(rough3)], tip: rgb(tip) }));
  }
  return b;
}
const TIP = rgb("#86bf4e");
const GOLD = rgb("#b8ab50");
const PETALS = C.petals.map(rgb);
const STEM = rgb("#3d8039");
const REED = rgb(tonesOf(undefined).reed);
const HEAD = rgb("#8a5a3c");
const PAD = [rgb("#3f9450"), rgb("#58a94d")];
const FERN = rgb("#357f46");
const CAP = rgb("#e5492f");
const WHITE = rgb(C.white);
const SUN = rgb(C.yellow);

/** Collects triangles of one patch after the other. All plants of a patch end up in a single draw call. */
export class Bed {
  /** Corners in here so far. */
  private n = 0;
  private pos = new Float32Array(3 * 8192);
  private col = new Float32Array(3 * 8192);
  private root = new Float32Array(3 * 8192);
  private bend = new Float32Array(8192);
  private x = 0;
  private y = 0;
  private z = 0;
  private c = 1;
  private s = 0;
  private size = 1;

  at(p: Plant, ground: number): void {
    this.x = p.x;
    this.y = ground;
    this.z = -p.y;
    this.c = Math.cos(p.turn) * p.s;
    this.s = Math.sin(p.turn) * p.s;
    this.size = p.s;
  }

  /** Triangle in the frame of the plant. Height decides how much a corner sways. */
  tri(a: readonly number[], b: readonly number[], c: readonly number[], ca: RGB, cb = ca, cc = ca): void {
    if (this.n + 3 > this.bend.length) this.widen();
    this.corner(a, ca);
    this.corner(b, cb);
    this.corner(c, cc);
  }

  private corner(p: readonly number[], color: RGB): void {
    const { pos, col, root, n } = this;
    const [i, up] = [n * 3, p[1] * this.size];
    pos[i] = this.x + p[0] * this.c - p[2] * this.s;
    pos[i + 1] = this.y + up;
    pos[i + 2] = this.z + p[0] * this.s + p[2] * this.c;
    col[i] = color[0];
    col[i + 1] = color[1];
    col[i + 2] = color[2];
    root[i] = this.x;
    root[i + 1] = this.y;
    root[i + 2] = this.z;
    this.bend[n] = up;
    this.n++;
  }

  private widen(): void {
    const twice = (from: Float32Array) => {
      const to = new Float32Array(from.length * 2);
      to.set(from);
      return to;
    };
    [this.pos, this.col, this.root, this.bend] = [twice(this.pos), twice(this.col), twice(this.root), twice(this.bend)];
  }

  blade(angle: number, lean: number, h: number, w: number, foot: RGB, tip: RGB, r = 0.04): void {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    this.tri([c * r - s * w, 0, s * r + c * w], [c * r + s * w, 0, s * r - c * w], [c * (r + lean), h, s * (r + lean)], shade(foot, 0.76), shade(foot, 0.76), tip);
  }

  /** Hands over what has been collected and starts again. */
  finish(): THREE.BufferGeometry {
    const { n } = this;
    const g = new THREE.BufferGeometry();
    // Four bytes for each corner although the last one is never read: Safari would make a copy of anything else before it is drawn for the first time.
    const up = new Int8Array(n * 4);
    for (let i = 1; i < up.length; i += 4) up[i] = 127;
    g.setAttribute("position", new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(up, 4, true));
    g.setAttribute("color", new THREE.BufferAttribute(this.col.slice(0, n * 3), 3));
    g.setAttribute("root", new THREE.BufferAttribute(this.root.slice(0, n * 3), 3));
    g.setAttribute("bend", new THREE.BufferAttribute(this.bend.slice(0, n), 1));
    g.computeBoundingSphere();
    this.n = 0;
    return g;
  }
}

export function grow(bed: Bed, p: Plant, theme?: Theme): void {
  const { grass, tip } = bladesOf(theme);
  const base = grass[Math.floor(p.tone * 2.99)] ?? grass[0];
  switch (p.kind) {
    case "tuft":
      for (let i = 0; i < 4; i++) bed.blade(i * 1.7 + p.tone * 4, 0.1 + (i % 2) * 0.07, 0.26 + (i % 3) * 0.07, 0.045, base, mix(base, tip, 0.55));
      break;
    case "tall":
      for (let i = 0; i < 5; i++) bed.blade(i * 1.4 + p.tone * 4, 0.16 + (i % 2) * 0.1, 0.5 + (i % 3) * 0.13, 0.04, mix(base, GOLD, 0.35), GOLD, 0.06);
      break;
    case "flower": {
      const petal = PETALS[p.tone] ?? WHITE;
      for (let k = 0; k < 3; k++) {
        const [ox, oz] = [Math.cos(k * 2.1 + p.turn) * 0.24 * (k ? 1 : 0.2), Math.sin(k * 2.1 + p.turn) * 0.24 * (k ? 1 : 0.2)];
        const h = 0.26 + ((k * 7 + p.tone) % 3) * 0.06;
        // The stem comes out of the shade of the grass.
        bed.tri([ox - 0.015, 0, oz], [ox + 0.015, 0, oz], [ox, h, oz], shade(STEM, 0.55), shade(STEM, 0.55), mix(STEM, TIP, 0.45));
        // Five separate petals around a round middle, deep in colour at the heart and light at the tips.
        const r = 0.118;
        const dark = mix(shade(petal, 0.66), HEAD, 0.1);
        const tip = mix(petal, WHITE, 0.07);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * 6.283 + k;
          const on = (turn: number, far: number, up: number) => [ox + Math.cos(a + turn) * r * far, h + up, oz + Math.sin(a + turn) * r * far];
          const heart = on(0, 0.12, 0.008);
          const rim = [on(0.52, 0.66, 0.034), on(0.3, 0.97, 0.036), on(-0.3, 0.97, 0.036), on(-0.52, 0.66, 0.034)];
          for (let n = 0; n < 3; n++) bed.tri(heart, rim[n], rim[n + 1], dark, n ? tip : petal, n < 2 ? tip : petal);
        }
        const q = 0.038;
        const [pollen, rim] = p.tone === 1 ? [mix(HEAD, SUN, 0.15), mix(HEAD, SUN, 0.6)] : [mix(SUN, WHITE, 0.3), mix(SUN, HEAD, 0.55)];
        for (let i = 0; i < 8; i++) {
          const on = (n: number) => [ox + Math.cos(n * 0.785) * q, h + 0.03, oz + Math.sin(n * 0.785) * q];
          bed.tri([ox, h + 0.044, oz], on(i + 1), on(i), pollen, rim, rim);
        }
      }
      bed.blade(p.turn, 0.12, 0.17, 0.04, STEM, TIP);
      bed.blade(p.turn + 2.5, 0.12, 0.16, 0.04, STEM, TIP);
      break;
    }
    case "reed":
      for (let i = 0; i < 6; i++) bed.blade(i * 1.1 + p.turn, 0.12 + (i % 3) * 0.1, 1 + (i % 3) * 0.28, 0.035, shade(REED, 0.8), REED, 0.09);
      for (const [a, h] of [[0.6, 1.25], [3.4, 1.05]] as const) {
        const [x, z] = [Math.cos(a) * 0.1, Math.sin(a) * 0.1];
        bed.tri([x - 0.012, 0, z], [x + 0.012, 0, z], [x, h + 0.26, z], shade(REED, 0.6), shade(REED, 0.6), REED);
        for (const [ux, uz] of [[1, 0], [0, 1]]) {
          // A round cob, seen from the side.
          const rim = Array.from({ length: 10 }, (_, i) => {
            const t = (i / 10) * 6.283;
            const w = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.6 * 0.042;
            return [x + ux * w, h - 0.02 + Math.sin(t) * 0.15, z + uz * w];
          });
          for (let i = 1; i < 9; i++) bed.tri(rim[0], rim[i], rim[i + 1], mix(HEAD, SUN, 0.12), shade(HEAD, i < 5 ? 1.08 : 0.8), shade(HEAD, i < 4 ? 1.08 : 0.8));
        }
      }
      break;
    case "lily": {
      const r = 0.42;
      for (let i = 0; i < 16; i++) {
        const [a, b] = [(i / 18) * 6.283, ((i + 1) / 18) * 6.283];
        const pad = mix(PAD[0], PAD[1], 0.5 + 0.5 * Math.cos(i * 0.8));
        // Veins run from the middle to the rim.
        bed.tri([0, 0.05, 0], [Math.cos(b) * r, 0.05, Math.sin(b) * r], [Math.cos(a) * r, 0.05, Math.sin(a) * r], mix(pad, TIP, 0.5), shade(pad, i % 2 ? 0.8 : 1.04), shade(pad, i % 2 ? 1.04 : 0.8));
      }
      if (p.tone === 1)
        for (let i = 0; i < 6; i++) {
          const a = i * 1.047;
          const on = (turn: number, far: number, up: number) => [Math.cos(a + turn) * far, up, Math.sin(a + turn) * far];
          const rim = [on(-0.5, 0.13, 0.13), on(-0.22, 0.2, 0.21), on(0.22, 0.2, 0.21), on(0.5, 0.13, 0.13)];
          for (let k = 0; k < 3; k++) bed.tri(on(0, 0.03, 0.06), rim[k], rim[k + 1], SUN, i % 2 ? WHITE : PETALS[2], i % 2 ? WHITE : mix(PETALS[2], WHITE, 0.4));
        }
      break;
    }
    case "fern":
      for (let i = 0; i < 6; i++) bed.blade(i * 1.05 + p.turn, 0.42, 0.28 + (i % 2) * 0.1, 0.08, shade(FERN, 0.8), mix(FERN, TIP, 0.35), 0.03);
      break;
    case "shroom":
      for (const [x, z, k] of [[0, 0, 1], [0.16, 0.1, 0.65]] as const) {
        for (const [ux, uz] of [[1, 0], [0, 1]]) {
          const w = 0.035 * k;
          bed.tri([x - ux * w, 0, z - uz * w], [x + ux * w, 0, z + uz * w], [x, 0.24 * k, z], shade(WHITE, 0.7), shade(WHITE, 0.7), WHITE);
        }
        // A round cap, brighter at the top.
        const lit = mix(CAP, SUN, 0.25);
        for (let i = 0; i < 10; i++) {
          const on = (n: number, far: number, up: number) => [x + Math.cos(n * 0.6283) * far * k, up * k, z + Math.sin(n * 0.6283) * far * k];
          const [a, b, c, d] = [on(i, 0.135, 0.135), on(i + 1, 0.135, 0.135), on(i + 1, 0.085, 0.215), on(i, 0.085, 0.215)];
          bed.tri(a, c, b, CAP, lit, CAP);
          bed.tri(a, d, c, CAP, lit, lit);
          bed.tri(d, [x, 0.245 * k, z], c, lit);
        }
      }
      break;
  }
}

/** One clump of grass: broad blades that bend outwards, dark at the foot and light at the tips. */
export function clump(theme?: Theme): THREE.BufferGeometry {
  const { grass, tip: light } = bladesOf(theme);
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const [foot, middle, tip] = [shade(grass[2], 0.62), shade(grass[0], 0.96), mix(grass[1], light, 0.85)];
  const N = 9;
  for (let i = 0; i < N; i++) {
    const [a, b] = [hash2(i, 1, 71), hash2(i, 2, 71)];
    const way = ((i + a * 0.7) / N) * Math.PI * 2;
    const [c, s] = [Math.cos(way), Math.sin(way)];
    const [high, lean, wide, out] = [0.34 + 0.26 * b, 0.12 + 0.22 * a, 0.042, 0.05 + 0.08 * b];
    const at = pos.length / 3;
    // Two corners at the foot, two where the blade begins to bend, one at the tip.
    for (const [r, y, w, tone] of [[out, 0, wide, foot], [out + lean * 0.35, high * 0.6, wide * 0.8, middle], [out + lean, high, 0, tip]] as const)
      for (const side of w ? [1, -1] : [0]) {
        pos.push(c * r - s * w * side, y, s * r + c * w * side);
        col.push(...tone);
      }
    index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3, at + 2, at + 3, at + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

/** Sorts numbers of things into squares of the ground. */
function squares(n: number, side: number, at: (i: number) => readonly [number, number]): number[][] {
  const lists = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i);
    const key = (Math.floor(x / side) + 32768) * 65536 + Math.floor(y / side) + 32768;
    const list = lists.get(key);
    if (list) list.push(i);
    else lists.set(key, [i]);
  }
  return [...lists.values()];
}

/** Puts a list into an order in which every part of it from the start on is spread evenly over the ground. Low levels of detail draw only such a part. */
const shuffled = (list: number[], rank: (i: number) => number): number[] => list.map((i) => ({ i, at: rank(i) })).sort((a, b) => a.at - b.at).map(({ i }) => i);

export function patchesOf(plants: readonly Plant[], terrain: Terrain, theme?: Theme): THREE.BufferGeometry[] {
  const bed = new Bed();
  return squares(plants.length, PATCH, (i) => [plants[i].x, plants[i].y]).map((list) => {
    // Flowers and reeds go before the grass.
    for (const i of shuffled(list, (k) => hash2(k, 1, 77) * (plants[k].kind === "tuft" || plants[k].kind === "tall" ? 1 : 0.8))) {
      const p = plants[i];
      bed.at(p, terrain.heightAt(p.x, p.y) - 0.01);
      grow(bed, p, theme);
    }
    return bed.finish();
  });
}

/** Clumps of one patch: `foot` is place and size of each, `look` its turn and tone. `ball` is the sphere around all of them. */
export type Clumps = { foot: Float32Array; look: Float32Array; ball: [number, number, number, number] };
export function clumpsOf(tufts: Float32Array, terrain: Terrain): Clumps[] {
  return squares(tufts.length / TUFT, TUFT_PATCH, (i) => [tufts[i * TUFT], tufts[i * TUFT + 1]]).map((list) => {
    const foot = new Float32Array(list.length * 4);
    const look = new Float32Array(list.length * 2);
    const box = new THREE.Box3();
    const corner = new THREE.Vector3();
    shuffled(list, (k) => hash2(k, 2, 77)).forEach((i, n) => {
      const [x, y, size, turn, tone] = tufts.subarray(i * TUFT, (i + 1) * TUFT);
      const z = terrain.heightAt(x, y) - 0.02;
      foot.set([x, z, -y, size], n * 4);
      look.set([turn, tone], n * 2);
      box.expandByPoint(corner.set(x, z, -y));
    });
    const { center, radius } = box.getBoundingSphere(new THREE.Sphere());
    return { foot, look, ball: [center.x, center.y, center.z, radius + 1] };
  });
}

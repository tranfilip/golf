/** Everything that stands around a hole and does not move, merged into a few models. */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Decor, Spot } from "@/game/decor";
import { signTurn } from "@/game/footprints";
import { hash2, lerp, ringCentroid } from "@/game/geom";
import { C, mix, rgb, shade, type RGB } from "@/game/palette";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { kindOf } from "./finish";
import { cluster, foamOf, oval, type Swimmer } from "./foam";
import { at, houseAt } from "./lamps";
import { landmarkModel } from "./landmarkmodels";
import * as M from "./models";
import { build } from "./shapes";

/** Place on the outline of a house with the way it looks, and how far around the house the colour of the wall has changed. */
type Rim = { x: number; y: number; nx: number; ny: number; tone: number };

/** Houses are drawn up to this many metres from the hole, the closest ones first. */
const SEEN = { reach: 330, most: 160 };

/** Houses around the course: footprints from the map, simple walls and tiled roofs, all corners and edges round. */
export function houses(world: HoleWorld, terrain: Terrain): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const walls: number[] = [];
  const lay: number[] = [];
  /** `w` is the place on a wall with its length and height, `s` the one on its surface, see finish.ts. */
  type Corner = { p: readonly number[]; n: readonly number[]; c: RGB; w?: readonly number[]; s?: readonly number[] };
  const none = [0, 0, 0, 0];
  const bare = [0, 0, 0];
  const tri = (...corners: [Corner, Corner, Corner]) => {
    for (const { p, n, c, w, s } of corners) {
      pos.push(...p);
      nor.push(...n);
      col.push(...c);
      walls.push(...(w ?? none));
      lay.push(...(s ?? (w ? [w[0], w[1], kindOf.plaster] : bare)));
    }
  };
  const quad = (a: Corner, b: Corner, c: Corner, d: Corner) => {
    tri(a, b, c);
    tri(a, c, d);
  };
  const list = world.course.buildings
    .map((b) => ({ ...b, c: ringCentroid(b.r) }))
    .map((b) => ({ ...b, d: world.lineDistance(b.c[0], b.c[1]) }))
    .filter((b) => b.d < SEEN.reach)
    .sort((a, b) => a.d - b.d)
    .slice(0, SEEN.most);
  for (const [rank, { r, h, c, d }] of list.entries()) {
    const n = r.length / 2;
    // On a slope the floor lies as high as the ground in the middle of the walls, below it they go on to the lowest corner.
    let [base, floor] = [Infinity, 0];
    for (let i = 0; i < n; i++) {
      const z = terrain.heightAt(r[2 * i], r[2 * i + 1]);
      base = Math.min(base, z);
      floor += z / n;
    }
    if (!world.land) floor = base;
    base -= 0.3;
    const top = floor + h;
    const pick = hash2(Math.round(c[0]), Math.round(c[1]), 11);
    const wall = rgb(C.walls[Math.floor(pick * C.walls.length)]);
    const roof = rgb(C.roofs[Math.floor(((pick * 7) % 1) * C.roofs.length)]);
    let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += r[2 * j] * r[2 * i + 1] - r[2 * i] * r[2 * j + 1];
    const contour = Array.from({ length: n }, (_, i) => new THREE.Vector2(r[2 * i], r[2 * i + 1]));
    if (area < 0) contour.reverse();
    // Neighbours often share a wall. Each is a little slimmer than the last, so that the two do not flicker through each other.
    const middle = new THREE.Vector2(c[0], c[1]);
    for (const p of contour) p.add(middle.clone().sub(p).normalize().multiplyScalar((rank % 6) * 0.035));
    const pointed = n <= 6 && Math.abs(area) < 900;
    const trim = rgb(pointed ? C.white : C.walls[0]);

    // Every corner is a small bend. `rim[i]` runs around corner `i`, the wall after it goes on straight to the next one.
    const bends = d < 110 ? 3 : d < 210 ? 2 : 1;
    const edges = contour.map((p, i) => {
      const q = contour[(i + 1) % n];
      const len = Math.max(1e-6, p.distanceTo(q));
      return { len, nx: (q.y - p.y) / len, ny: (p.x - q.x) / len, tone: 0.94 + (i % 2) * 0.08 };
    });
    // One wall has a door, the longest of them.
    const front = edges.reduce((best, e, i) => (e.len > edges[best].len ? i : best), 0);
    const cuts = edges.map((e) => Math.min(0.85, e.len * 0.32));
    const rims = contour.map((p, i): Rim[] => {
      const [before, after] = [edges[(i + n - 1) % n], edges[i]];
      const cut = Math.min(cuts[(i + n - 1) % n], cuts[i]);
      // Along a wall runs its normal turned by a quarter.
      const [ax, ay, bx, by] = [p.x + before.ny * cut, p.y - before.nx * cut, p.x - after.ny * cut, p.y + after.nx * cut];
      return Array.from({ length: bends + 1 }, (_, k): Rim => {
        const t = k / bends;
        const [u, v, w] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
        const [nx, ny] = [lerp(before.nx, after.nx, t), lerp(before.ny, after.ny, t)];
        const l = Math.hypot(nx, ny) || 1;
        return { x: ax * u + p.x * v + bx * w, y: ay * u + p.y * v + by * w, nx: nx / l, ny: ny / l, tone: lerp(before.tone, after.tone, t) };
      });
    });
    const thick = pointed ? 0.3 : 0.5;
    const over = pointed ? 0.55 : 0.28;
    const peak = [c[0], top + thick + Math.min(3.8, Math.sqrt(Math.abs(area)) * 0.16), -c[1]];
    /** Corner `out` metres in front of the wall at a height, looking `up` and `level` out. */
    const at = (q: Rim, out: number, y: number, level: number, up: number, color: RGB, w?: number[]): Corner =>
      ({ p: [q.x + q.nx * out, y, -(q.y + q.ny * out)], n: [q.nx * level, up, -q.ny * level], c: color, w });
    const strip = (p: Rim, q: Rim, wp: [number, number], wq: [number, number], straight = false, door = false) => {
      const tall = h + (door ? 100 : 0);
      const [a, b] = [shade(wall, p.tone), shade(wall, q.tone)];
      quad(
        at(p, 0, base, 1, 0, a, [wp[0], base - floor, wp[1], tall]), at(q, 0, base, 1, 0, b, [wq[0], base - floor, wq[1], tall]),
        at(q, 0, top, 1, 0, b, [wq[0], h, wq[1], tall]), at(p, 0, top, 1, 0, a, [wp[0], h, wp[1], tall]),
      );
      // Underside, front and round upper edge of the roof.
      const under = shade(trim, 0.7);
      quad(at(p, 0, top, 0, -1, under), at(q, 0, top, 0, -1, under), at(q, over, top, 0, -1, under), at(p, over, top, 0, -1, under));
      const [high, lip] = [top + thick - 0.16, top + thick];
      quad(at(p, over, top, 1, 0, trim), at(q, over, top, 1, 0, trim), at(q, over, high, 1, 0, trim), at(p, over, high, 1, 0, trim));
      quad(at(p, over, high, 1, 0, trim), at(q, over, high, 1, 0, trim), at(q, over - 0.16, lip, 0.5, 0.87, trim), at(p, over - 0.16, lip, 0.5, 0.87, trim));
      if (!pointed) return;
      const slope = (g: Rim) => {
        const rise = peak[1] - lip;
        const run = Math.max(1, (g.x - c[0]) * g.nx + (g.y - c[1]) * g.ny);
        const l = Math.hypot(rise, run);
        return [rise / l, run / l] as const;
      };
      const [sp, sq] = [slope(p), slope(q)];
      // Tiles on the slopes, smooth ridges between them.
      const [cp, cq] = [shade(roof, p.tone * (straight ? 1 : 1.1)), shade(roof, q.tone * (straight ? 1 : 1.1))];
      const tiled = (o: Corner): Corner => {
        if (!straight) return o;
        const [x, y, z] = [o.p[0] - c[0], o.p[1] - lip, -o.p[2] - c[1]];
        const out = (p.x - c[0]) * p.nx + (p.y - c[1]) * p.ny + over - 0.16 - (x * p.nx + z * p.ny);
        return { ...o, s: [(z * p.nx - x * p.ny) * 0.78, Math.hypot(out, y) * 0.78, kindOf.tiles] };
      };
      // The tip of the roof is a small dome.
      const near = (g: Rim, s: readonly [number, number], color: RGB): Corner => {
        const o = at(g, over - 0.16, lip, s[0], s[1], color);
        return { ...o, p: [lerp(peak[0], o.p[0], 0.08), lerp(peak[1], lip, 0.12), lerp(peak[2], o.p[2], 0.08)] };
      };
      const [np, nq] = [near(p, sp, cp), near(q, sq, cq)];
      quad(tiled(at(p, over - 0.16, lip, ...sp, cp)), tiled(at(q, over - 0.16, lip, ...sq, cq)), tiled(nq), tiled(np));
      tri(np, nq, { p: [peak[0], lerp(peak[1], lip, 0.07), peak[2]], n: [0, 1, 0], c: mix(cp, cq, 0.5) });
    };
    rims.forEach((rim, i) => {
      for (let k = 0; k < bends; k++) strip(rim[k], rim[k + 1], [0, 1], [1, 1]);
      const [from, to, { len }] = [rim[bends], rims[(i + 1) % n][0], edges[i]];
      const [s, e] = [Math.min(cuts[(i + n - 1) % n], cuts[i]), Math.min(cuts[i], cuts[(i + 1) % n])];
      strip(from, to, [s, len], [len - e, len], true, i === front && len > 3);
    });
    if (!pointed) {
      const lid = rims.flat().map((q) => new THREE.Vector2(q.x + q.nx * (over - 0.16), q.y + q.ny * (over - 0.16)));
      for (const face of THREE.ShapeUtils.triangulateShape(lid, [])) {
        const [u, v, w] = face.map((q): Corner => ({ p: [lid[q].x, top + thick, -lid[q].y], n: [0, 1, 0], c: roof, s: [lid[q].x, lid[q].y, kindOf.plaster] }));
        if ((v.p[0] - u.p[0]) * (w.p[2] - u.p[2]) - (v.p[2] - u.p[2]) * (w.p[0] - u.p[0]) < 0) tri(u, v, w);
        else tri(u, w, v);
      }
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("wall", new THREE.Float32BufferAttribute(walls, 4));
  g.setAttribute("lay", new THREE.Float32BufferAttribute(lay, 3));
  return g;
}

/** Merges things by place, in squares of 150 metres, so that whatever is out of the picture is not drawn. */
const SQUARE = 150;
function byPlace(pieces: readonly THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  const squares = new Map<string, THREE.BufferGeometry[]>();
  for (const g of pieces) {
    g.computeBoundingSphere();
    const { x, z } = g.boundingSphere!.center;
    const key = `${Math.floor(x / SQUARE)}:${Math.floor(z / SQUARE)}`;
    const list = squares.get(key);
    if (list) list.push(g);
    else squares.set(key, [g]);
  }
  return [...squares.values()].map((list) => mergeGeometries(list)!);
}

/** Models that look the same on every hole are built only once. They are never drawn themselves, only copies of them. */
const shelf = new Map<string, THREE.BufferGeometry>();
function model(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let geo = shelf.get(key);
  if (!geo) shelf.set(key, (geo = make()));
  return geo;
}

/** Rocks, walls and vines of a course that the game has made up. The further away from the hole, the simpler. */
function landmarks(world: HoleWorld, terrain: Terrain): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const lean = new THREE.Matrix4();
  for (const { at: m } of world.marks) {
    // Clouds and water belong to the sea of clouds, see CloudSea.tsx.
    if (m.k === "puff" || m.k === "spill") continue;
    const off = world.lineDistance(m.x, m.y);
    const vine = m.k === "vines";
    // There are hundreds of vines and dozens of walls, so only those next to the ball show every leaf and every stone.
    const [near, middle, far] = vine ? [35, 56, 190] : m.k === "wall" || m.k === "tower" ? [32, 150, 900] : [90, 230, 900];
    if (off > far) continue;
    const { geo, scale } = landmarkModel(m, off < near ? 2 : off < middle ? 1 : 0);
    const place = at(m.x, m.y, terrain.heightAt(m.x, m.y), m.turn);
    if (vine || m.k === "wall") {
      // Rows and walls run up and down with the ground.
      const [f, s] = [(Math.cos(m.turn) * m.l) / 2, (Math.sin(m.turn) * m.l) / 2];
      const [a, b] = [terrain.heightAt(m.x - f, m.y - s), terrain.heightAt(m.x + f, m.y + s)];
      const e = lean.identity().elements;
      e[1] = (b - a) / m.l;
      place.multiply(lean).elements[13] = (a + b) / 2;
    }
    out.push(geo.clone().applyMatrix4(place.scale(new THREE.Vector3(...scale))));
  }
  return out;
}

/** The rock that islands in the air hang on, in pieces as large as those of everything else. It is made together with the ground it hangs from, see terrain.ts. */
function undersides({ under }: Terrain): THREE.BufferGeometry[] {
  const squares = new Map<string, number[]>();
  const p = under?.position ?? [];
  for (let i = 0; i < p.length; i += 9) {
    const key = `${Math.floor(p[i] / SQUARE)}:${Math.floor(p[i + 2] / SQUARE)}`;
    const list = squares.get(key);
    if (list) list.push(i);
    else squares.set(key, [i]);
  }
  return [...squares.values()].map((list) => {
    const pick = (from: Float32Array) => Float32Array.from({ length: list.length * 9 }, (_, k) => from[list[Math.floor(k / 9)] + (k % 9)]);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pick(under!.position), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(pick(under!.normal), 3));
    g.userData.ready = true;
    const tones = pick(under!.color);
    // Asked for one corner after the other, in the order in which they are.
    let n = -3;
    return build([{ geo: g, color: C.stone[1], finish: "stone", shade: () => ((n += 3), [tones[n], tones[n + 1], tones[n + 2]]) }]);
  });
}

/** Fences, walls and hedges of a real course, those further away from the hole much simpler. */
function fencing(world: HoleWorld, terrain: Terrain): THREE.BufferGeometry[] {
  const lean = new THREE.Matrix4();
  return world.fences.flatMap((f) => {
    const off = world.lineDistance(f.x, f.y);
    if (off > 260) return [];
    const near = off < 70;
    const [dx, dy] = [(Math.cos(f.yaw) * f.len) / 2, (Math.sin(f.yaw) * f.len) / 2];
    const [a, b] = [terrain.heightAt(f.x - dx, f.y - dy), terrain.heightAt(f.x + dx, f.y + dy)];
    lean.identity().elements[1] = (b - a) / f.len;
    const look = f.k === "fence" ? 0 : Math.floor(hash2(Math.round(f.x), Math.round(f.y), 47) * 3);
    const geo = model(`${f.k}${look}${near}`, () => M.fencing(f.k, look, near));
    return [geo.clone().applyMatrix4(at(f.x, f.y, (a + b) / 2, f.yaw).multiply(lean).scale(new THREE.Vector3(f.len / M.FENCE_PIECE, 1, 1)))];
  });
}

/** Outlines of what stands in the water, where the surface touches it. */
const [SLAB, POST, BOAT] = [cluster([0, 0, 1.12], [1.15, -0.62, 0.74], [-0.98, -0.7, 0.42]), oval(0.15), oval(0.62, 2.3)];

const LAVA_ROCK = ["#37343a", "#4b464a", "#625b5c"] as const;
/** `small` things get a shadow of their own, `deep` ones lie under water, `foam` surrounds whatever stands in it. */
export type Furniture = Record<"large" | "small" | "deep" | "foam" | "bright" | "houses" | "marks", THREE.BufferGeometry[]>;

export function furnitureOf(world: HoleWorld, terrain: Terrain, decor: Decor): Furniture {
  const pieces: THREE.BufferGeometry[] = [];
  /** Puts copies of one model on its places. */
  const put = (key: string, make: () => THREE.BufferGeometry, spots: readonly Spot[], sink = 0) => {
    for (const p of spots) pieces.push(model(key, make).clone().applyMatrix4(at(p.x, p.y, terrain.heightAt(p.x, p.y) - sink, p.turn, p.s)));
  };
  put("marker", M.teeMarker, decor.teeMarkers);
  put("bench", M.bench, decor.benches);
  put("bin", M.bin, decor.bins);
  if (decor.sign) put("sign", M.holeSign, [signTurn(decor.sign)]);
  for (const p of decor.posts) put(`post${p.metres}`, () => M.distancePost(p.metres), [p]);
  put("rake", M.rake, decor.rakes);
  put("out", () => M.stake(C.white), decor.stakes.out);
  put("wet", () => M.stake(C.red), decor.stakes.wet);
  const small = pieces.splice(0);
  for (const kind of [0, 1] as const) put(`stone${kind}${world.molten}`, () => M.stone(kind, world.molten ? LAVA_ROCK : undefined), decor.rocks.filter((r) => r.kind === kind), 0.06);
  for (const kind of [0, 1, 2] as const) put(`crate${kind}`, () => M.crate(kind), decor.crates.filter((c) => c.kind === kind), 0.03);
  put("lantern", M.lantern, decor.lanterns, 0.03);
  const swimmers: Swimmer[] = [];
  const level = (x: number, y: number) => terrain.heightAt(x, y);
  const slab = model("slab", M.bankSlab);
  for (const p of decor.slabs) {
    const z = level(p.x, p.y);
    pieces.push(slab.clone().applyMatrix4(at(p.x, p.y, z, p.turn, p.s)));
    swimmers.push({ x: p.x, y: p.y, z, turn: p.turn, s: p.s, edge: SLAB, seed: p.turn });
  }
  for (const p of decor.piers) {
    const water = level(p.x + Math.cos(p.yaw) * (p.len - 1), p.y + Math.sin(p.yaw) * (p.len - 1));
    pieces.push(M.pier(p.len, p.w, p.z - water).applyMatrix4(at(p.x, p.y, p.z, p.yaw)));
    const posts = Math.max(2, Math.round(p.len / 2.7) + 1);
    for (const side of [-1, 1])
      for (let i = 1; i < posts; i++) {
        const [f, w] = [0.3 + (i / (posts - 1)) * (p.len - 0.5), side * (p.w / 2 + 0.04)];
        swimmers.push({ x: p.x + Math.cos(p.yaw) * f - Math.sin(p.yaw) * w, y: p.y + Math.sin(p.yaw) * f + Math.cos(p.yaw) * w, z: water, turn: i, s: 1, edge: POST, seed: i + side });
      }
  }
  for (const v of decor.viaducts) pieces.push(M.viaduct(v.len, v.w).applyMatrix4(at(v.x, v.y, v.z, v.yaw)));
  for (const b of decor.boats) {
    const z = level(b.x, b.y);
    pieces.push(model("boat", M.boat).clone().applyMatrix4(at(b.x, b.y, z + 0.05, b.turn)));
    swimmers.push({ x: b.x, y: b.y, z, turn: b.turn, s: 1, edge: BOAT, seed: b.x });
  }
  for (const b of world.bridges) {
    if (b.flat || b.road) continue;
    const posts = Math.max(2, Math.round(b.len / 2.2) + 1);
    for (const side of [-1, 1])
      for (let i = 1; i < posts - 1; i++) {
        const [f, w] = [(i / (posts - 1) - 0.5) * (b.len - 0.24), side * ((b.w + 1.1) / 2 - 0.06)];
        const [x, y] = [b.x + Math.cos(b.yaw) * f - Math.sin(b.yaw) * w, b.y + Math.sin(b.yaw) * f + Math.cos(b.yaw) * w];
        if (world.waterAreaDistance(x, y) < -0.4) swimmers.push({ x, y, z: level(x, y), turn: i, s: 1, edge: POST, seed: i + side });
      }
  }
  for (const b of world.bridges) pieces.push((b.hung ? M.hangingBridge(b.len, b.w, b.hung, world.lineDistance(b.x, b.y) < 110) : M.bridge(b.len, b.w, b.road, b.flat)).applyMatrix4(at(b.x, b.y, b.z + 0.03, b.yaw)));
  // Nothing foams around what is frozen in, nor in lava.
  const foam = world.frozen || world.molten ? null : foamOf(swimmers, (x, y) => world.waterDistance(x, y));
  const deep: THREE.BufferGeometry[] = [];
  for (const kind of [0, 1, 2, 3] as const) {
    const geo = model(`sunken${kind}`, () => M.sunken(kind));
    for (const p of decor.sunken) {
      if (p.kind !== kind) continue;
      // Nothing may stick out of the water.
      const floor = terrain.bedAt(p.x, p.y);
      const s = Math.min(p.s, (level(p.x, p.y) - floor - 0.12) / M.SUNKEN_HEIGHT[kind]);
      if (s > 0.2) deep.push(geo.clone().applyMatrix4(at(p.x, p.y, floor - 0.03, p.turn, s)));
    }
  }
  const town = houses(world, terrain);
  const house = houseAt(world, terrain);
  return {
    large: byPlace(pieces), small: byPlace(small), deep: byPlace(deep),
    foam: foam ? [foam] : [], bright: house ? [model("clubhouse", M.clubhouse).clone().applyMatrix4(house)] : [],
    houses: town ? [town] : [], marks: byPlace([...landmarks(world, terrain), ...fencing(world, terrain), ...undersides(terrain)]),
  };
}

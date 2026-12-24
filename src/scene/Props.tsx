"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Decor, Spot } from "@/game/decor";
import { hash2, lerp, ringCentroid } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { C, mix, rgb, shade, type RGB } from "@/game/palette";
import { CUP_DEPTH, CUP_RADIUS } from "@/game/physics";
import { CUP_CORNERS, type Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import * as M from "./models";
import { blob, brightMaterial, build, flatMaterial } from "./shapes";
import { laidShadow, shadowMaterial } from "./shadow";
import { signFace } from "./signface";

/** Rows of windows, drawn on walls by the shader. A wall knows its own length and height. */
function houseMaterial(): THREE.MeshLambertMaterial {
  const mat = brightMaterial(0.12);
  // Without a name of its own it would share the program of the plain material and lose its windows.
  mat.customProgramCacheKey = () => "house";
  const glow = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, gl) => {
    glow(s, gl);
    s.uniforms.uFoot = { value: new THREE.Color(C.stone[1]) };
    s.uniforms.uGlass = { value: new THREE.Color("#63b7c6") };
    s.uniforms.uFrame = { value: new THREE.Color(C.white) };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 wall;\nvarying vec4 vWall;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWall = wall;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uGlass;
        uniform vec3 uFrame;
        uniform vec3 uFoot;
        varying vec4 vWall;
        // Inside of a rectangle whose corners are round by r.
        float pane(vec2 p, vec2 half_, float r, float soft) {
          vec2 q = abs(p) - half_ + r;
          return 1.0 - smoothstep(-soft, soft, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (vWall.z > 0.0) diffuseColor.rgb = mix(uFoot, diffuseColor.rgb, smoothstep(-0.01, 0.01, vWall.y - 0.45));
        if (vWall.z > 3.0) {
          float columns = max(1.0, floor((vWall.z - 0.8) / 3.1));
          float rows = max(1.0, floor((vWall.w - 0.4) / 3.0));
          vec2 pitch = vec2(vWall.z / columns, (vWall.w - 0.3) / rows);
          vec2 q = vWall.xy / pitch;
          vec2 p = (fract(q) - vec2(0.5, 0.54)) * pitch;
          vec2 pixel = fwidth(vWall.xy);
          float soft = max(0.01, max(pixel.x, pixel.y) * 0.6);
          float inside = step(0.0, vWall.y) * step(q.y, rows);
          diffuseColor.rgb = mix(diffuseColor.rgb, uFrame, pane(p, vec2(0.74, 0.82), 0.26, soft) * inside);
          float glass = pane(p, vec2(0.6, 0.68), 0.17, soft) * (1.0 - pane(p, vec2(0.04, 1.0), 0.0, soft));
          diffuseColor.rgb = mix(diffuseColor.rgb, uGlass * (p.y > p.x * 0.7 ? 1.12 : 1.0), glass * inside);
        }`,
      );
  };
  return mat;
}

/** Place on the outline of a house with the way it looks, and how far around the house the colour of the wall has changed. */
type Rim = { x: number; y: number; nx: number; ny: number; tone: number };

/** Houses around the course: footprints from the map, simple walls and roofs, all corners and edges round. */
function houses(world: HoleWorld, terrain: Terrain): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const walls: number[] = [];
  type Corner = { p: readonly number[]; n: readonly number[]; c: RGB; w?: readonly number[] };
  const none = [0, 0, 0, 0];
  const tri = (...corners: [Corner, Corner, Corner]) => {
    for (const { p, n, c, w } of corners) {
      pos.push(...p);
      nor.push(...n);
      col.push(...c);
      walls.push(...(w ?? none));
    }
  };
  const quad = (a: Corner, b: Corner, c: Corner, d: Corner) => {
    tri(a, b, c);
    tri(a, c, d);
  };
  const list = world.course.buildings
    .map((b) => ({ ...b, c: ringCentroid(b.r) }))
    .map((b) => ({ ...b, d: world.lineDistance(b.c[0], b.c[1]) }))
    .filter((b) => b.d < 210)
    .sort((a, b) => a.d - b.d)
    .slice(0, 70);
  for (const [rank, { r, h, c, d }] of list.entries()) {
    const n = r.length / 2;
    let base = Infinity;
    for (let i = 0; i < n; i++) base = Math.min(base, terrain.heightAt(r[2 * i], r[2 * i + 1]));
    base -= 0.3;
    const top = base + h + 0.3;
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
    const bends = d < 110 ? 3 : 2;
    const edges = contour.map((p, i) => {
      const q = contour[(i + 1) % n];
      const len = Math.max(1e-6, p.distanceTo(q));
      return { len, nx: (q.y - p.y) / len, ny: (p.x - q.x) / len, tone: 0.94 + (i % 2) * 0.08 };
    });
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
    const strip = (p: Rim, q: Rim, wp: [number, number], wq: [number, number]) => {
      const [a, b] = [shade(wall, p.tone), shade(wall, q.tone)];
      quad(
        at(p, 0, base, 1, 0, a, [wp[0], -0.3, wp[1], h]), at(q, 0, base, 1, 0, b, [wq[0], -0.3, wq[1], h]),
        at(q, 0, top, 1, 0, b, [wq[0], h, wq[1], h]), at(p, 0, top, 1, 0, a, [wp[0], h, wp[1], h]),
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
      const [cp, cq] = [shade(roof, p.tone), shade(roof, q.tone)];
      // The tip of the roof is a small dome.
      const near = (g: Rim, s: readonly [number, number], color: RGB): Corner => {
        const o = at(g, over - 0.16, lip, s[0], s[1], color);
        return { ...o, p: [lerp(peak[0], o.p[0], 0.08), lerp(peak[1], lip, 0.12), lerp(peak[2], o.p[2], 0.08)] };
      };
      const [np, nq] = [near(p, sp, cp), near(q, sq, cq)];
      quad(at(p, over - 0.16, lip, ...sp, cp), at(q, over - 0.16, lip, ...sq, cq), nq, np);
      tri(np, nq, { p: [peak[0], lerp(peak[1], lip, 0.07), peak[2]], n: [0, 1, 0], c: mix(cp, cq, 0.5) });
    };
    rims.forEach((rim, i) => {
      for (let k = 0; k < bends; k++) strip(rim[k], rim[k + 1], [0, 1], [1, 1]);
      const [from, to, { len }] = [rim[bends], rims[(i + 1) % n][0], edges[i]];
      const [s, e] = [Math.min(cuts[(i + n - 1) % n], cuts[i]), Math.min(cuts[i], cuts[(i + 1) % n])];
      strip(from, to, [s, len], [len - e, len]);
    });
    if (!pointed) {
      const lid = rims.flat().map((q) => new THREE.Vector2(q.x + q.nx * (over - 0.16), q.y + q.ny * (over - 0.16)));
      for (const face of THREE.ShapeUtils.triangulateShape(lid, [])) {
        const [u, v, w] = face.map((q): Corner => ({ p: [lid[q].x, top + thick, -lid[q].y], n: [0, 1, 0], c: roof }));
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
  return g;
}

const at = (x: number, y: number, z: number, turn: number, s = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, z, -y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(s, s, s));

/** Merges things by place, in squares of 90 metres, so that whatever is out of the picture is not drawn. */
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

/** Small things further from the camera than this are not worth drawing, those under water even less. */
const SMALL_REACH = 190;
const DEEP_REACH = 110;

/** Everything that stands around the hole and does not move, merged into a few draw calls. */
export function Props({ world, terrain, decor }: { world: HoleWorld; terrain: Terrain; decor: Decor }) {
  const mats = useMemo(() => ({ mat: brightMaterial(0.08), bright: brightMaterial(0.2), brick: houseMaterial(), shadow: shadowMaterial() }), []);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const objects = useMemo(() => {
    const { mat, bright, brick, shadow } = mats;
    const pieces: THREE.BufferGeometry[] = [];
    /** Puts copies of one model on its places. */
    const put = (key: string, make: () => THREE.BufferGeometry, spots: readonly Spot[], sink = 0) => {
      for (const p of spots) pieces.push(model(key, make).clone().applyMatrix4(at(p.x, p.y, terrain.heightAt(p.x, p.y) - sink, p.turn, p.s)));
    };
    put("marker", M.teeMarker, decor.teeMarkers);
    put("bench", M.bench, decor.benches);
    put("bin", M.bin, decor.bins);
    if (decor.washer) put("washer", M.washer, [decor.washer]);
    const board = decor.sign && { ...decor.sign, turn: decor.sign.turn + Math.PI / 2 };
    if (board) put("sign", M.holeSign, [board]);
    for (const p of decor.posts) put(`post${p.metres}`, () => M.distancePost(p.metres), [p]);
    put("rake", M.rake, decor.rakes);
    put("out", () => M.stake(C.white), decor.stakes.out);
    put("wet", () => M.stake(C.red), decor.stakes.wet);
    const small = pieces.splice(0);
    for (const kind of [0, 1] as const) put(`stone${kind}`, () => M.stone(kind), decor.rocks.filter((r) => r.kind === kind), 0.06);
    for (const kind of [0, 1, 2] as const) put(`crate${kind}`, () => M.crate(kind), decor.crates.filter((c) => c.kind === kind), 0.03);
    put("lantern", M.lantern, decor.lanterns, 0.03);
    const foam: THREE.BufferGeometry[] = [];
    const level = (x: number, y: number) => terrain.heightAt(x, y);
    const slab = model("slab", M.bankSlab);
    for (const p of decor.slabs) {
      const z = level(p.x, p.y);
      pieces.push(slab.clone().applyMatrix4(at(p.x, p.y, z, p.turn, p.s)));
      foam.push(M.foam(1.5, p.turn, 1.2).applyMatrix4(at(p.x, p.y, z + 0.075, p.turn, p.s)));
    }
    for (const p of decor.piers) {
      const water = level(p.x + Math.cos(p.yaw) * (p.len - 1), p.y + Math.sin(p.yaw) * (p.len - 1));
      pieces.push(M.pier(p.len, p.w, p.z - water).applyMatrix4(at(p.x, p.y, p.z, p.yaw)));
      const posts = Math.max(2, Math.round(p.len / 2.7) + 1);
      for (const side of [-1, 1])
        for (let i = 1; i < posts; i++) {
          const [f, w] = [0.3 + (i / (posts - 1)) * (p.len - 0.5), side * (p.w / 2 + 0.04)];
          foam.push(M.foam(0.32, i + side).applyMatrix4(at(p.x + Math.cos(p.yaw) * f - Math.sin(p.yaw) * w, p.y + Math.sin(p.yaw) * f + Math.cos(p.yaw) * w, water + 0.08, i)));
        }
    }
    for (const v of decor.viaducts) pieces.push(M.viaduct(v.len, v.w).applyMatrix4(at(v.x, v.y, v.z, v.yaw)));
    for (const b of decor.boats) {
      const z = level(b.x, b.y);
      pieces.push(model("boat", M.boat).clone().applyMatrix4(at(b.x, b.y, z + 0.05, b.turn)));
      foam.push(M.foam(0.72, b.x, 2.15).applyMatrix4(at(b.x, b.y, z + 0.075, b.turn)));
    }
    for (const b of world.bridges) {
      if (b.flat || b.road) continue;
      const posts = Math.max(2, Math.round(b.len / 2.2) + 1);
      for (const side of [-1, 1])
        for (let i = 1; i < posts - 1; i++) {
          const [f, w] = [(i / (posts - 1) - 0.5) * (b.len - 0.24), side * ((b.w + 1.1) / 2 - 0.06)];
          const [x, y] = [b.x + Math.cos(b.yaw) * f - Math.sin(b.yaw) * w, b.y + Math.sin(b.yaw) * f + Math.cos(b.yaw) * w];
          if (world.waterAreaDistance(x, y) < -0.4) foam.push(M.foam(0.3, i + side).applyMatrix4(at(x, y, level(x, y) + 0.08, i)));
        }
    }
    for (const b of world.bridges) pieces.push(M.bridge(b.len, b.w, b.road, b.flat).applyMatrix4(at(b.x, b.y, b.z + 0.03, b.yaw)));
    const list: THREE.Mesh[] = [];
    /** Things that are left out when the camera is far away, with the distance from which on. */
    const faint: { mesh: THREE.Mesh; at: THREE.Sphere; reach: number }[] = [];
    const fade = (mesh: THREE.Mesh, reach: number) => {
      mesh.geometry.computeBoundingSphere();
      faint.push({ mesh, at: mesh.geometry.boundingSphere!, reach });
      return mesh;
    };
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, cast = true) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      list.push(mesh);
      return mesh;
    };
    for (const g of byPlace(pieces)) add(g, mat);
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
    for (const g of byPlace(deep)) fade(add(g, mat, false), DEEP_REACH);
    if (foam.length) add(mergeGeometries(foam)!, bright, false);
    for (const g of byPlace(small)) {
      fade(add(g, mat, false), SMALL_REACH);
      const flat = laidShadow(g, terrain, shadow);
      list.push(flat);
      fade(flat, SMALL_REACH);
    }
    for (const g of [...pieces, ...small, ...deep, ...foam]) g.dispose();

    const town = houses(world, terrain);
    if (town) add(town, brick);
    const h = world.house;
    if (h && h.x > world.view[0] && h.x < world.view[2] && h.y > world.view[1] && h.y < world.view[3]) {
      let low = Infinity;
      for (const [dx, dy] of [[0, 0], [9, 7], [-9, 7], [9, -7], [-9, -7]]) low = Math.min(low, terrain.heightAt(h.x + dx, h.y + dy));
      // The terrace of the model looks towards +z.
      add(model("clubhouse", M.clubhouse).clone().applyMatrix4(at(h.x, h.y, low + 0.05, h.yaw + Math.PI / 2)), bright);
    }
    const face = board && signFace(world);
    if (face) {
      face.mesh.geometry.applyMatrix4(at(board.x, board.y, terrain.heightAt(board.x, board.y), board.turn, board.s));
      list.push(face.mesh);
    }
    return { list, face, faint };
  }, [world, terrain, decor, mats]);

  useEffect(
    () => () => {
      objects.face?.dispose();
      for (const o of objects.list) o.geometry.dispose();
    },
    [objects],
  );
  useFrame(({ camera }) => {
    for (const { mesh, at, reach } of objects.faint) mesh.visible = at.center.distanceToSquared(camera.position) < (reach + at.radius) ** 2;
  });

  return (
    <group>
      {objects.list.map((o) => (
        <primitive key={o.uuid} object={o} />
      ))}
    </group>
  );
}

const FLAG_SEGMENTS = 22;
/** Half the height of the cloth along its length: a pennant with a round tip. */
const clothAt = (t: number) => 0.52 * (1 - 0.86 * t) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.88) / 0.12) ** 2));
const CLOTH = rgb(C.red);

/** Pin with a cloth that moves in the breeze and shivers when the ball drops, and a cup that is really hollow. */
export function Flag({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const [x, y] = world.hole.pin;
  const h = terrain.heightAt(x, y);
  const cloth = useRef<THREE.Mesh>(null);
  const pole = useRef<THREE.Group>(null);
  const kit = useMemo(() => {
    const bands = Array.from({ length: 8 }, (_, i) => ({
      geo: new THREE.CylinderGeometry(0.035, 0.035, 0.6, 18, 1, true), color: i % 2 ? C.white : C.red,
      at: [0, -0.18 + i * 0.6, 0] as [number, number, number],
    }));
    const knob = { geo: new THREE.SphereGeometry(0.062, 20, 14), color: C.yellow, at: [0, 4.36, 0] as [number, number, number] };
    const flag = new THREE.BufferGeometry();
    const p: number[] = [];
    const c: number[] = [];
    const faces: number[] = [];
    for (let i = 0; i <= FLAG_SEGMENTS; i++) {
      // Closer together towards the round tip.
      const t = 1 - (1 - i / FLAG_SEGMENTS) ** 1.6;
      p.push(t, clothAt(t), 0, t, -clothAt(t), 0);
      c.push(...CLOTH, ...CLOTH);
      if (i) faces.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
    }
    flag.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    flag.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    flag.setIndex(faces);
    const wall = (top: number, deep: number) =>
      new THREE.CylinderGeometry(CUP_RADIUS, CUP_RADIUS, deep, CUP_CORNERS, 1, true).translate(0, top - deep / 2, 0);
    return {
      pole: build([...bands, knob]), flag, mat: flatMaterial(),
      clothMat: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      shade: new THREE.PlaneGeometry(3.9, 0.06).rotateX(-Math.PI / 2).translate(2.2, 0, 0),
      shadeMat: new THREE.MeshBasicMaterial({
        color: C.ink, transparent: true, opacity: 0.22, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
      }),
      // Soil first, then the white liner, as on a real green.
      soil: wall(0.01, 0.05),
      liner: wall(-0.04, CUP_DEPTH - 0.04),
      floor: new THREE.CircleGeometry(CUP_RADIUS, CUP_CORNERS).rotateX(-Math.PI / 2).translate(0, -CUP_DEPTH, 0),
      soilMat: new THREE.MeshBasicMaterial({ color: "#5d8a3a", side: THREE.BackSide }),
      linerMat: new THREE.MeshLambertMaterial({ color: "#e9efea", side: THREE.BackSide, emissive: "#8fa39b", emissiveIntensity: 0.35 }),
      floorMat: new THREE.MeshBasicMaterial({ color: "#5f7570" }),
      rim: new THREE.RingGeometry(CUP_RADIUS * 0.985, CUP_RADIUS * 1.1, CUP_CORNERS).rotateX(-Math.PI / 2),
      rimMat: new THREE.MeshBasicMaterial({ color: C.white, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      // From far away the hole would be a single pixel, a dark disc helps to find it.
      dot: new THREE.CircleGeometry(CUP_RADIUS, CUP_CORNERS).rotateX(-Math.PI / 2),
      dotMat: new THREE.MeshBasicMaterial({ color: C.ink, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    };
  }, []);
  const dot = useRef<THREE.Mesh>(null);
  const inside = useRef<THREE.Group>(null);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);

  useFrame(({ clock }, dt) => {
    if (!cloth.current || !pole.current) return;
    const t = clock.elapsedTime;
    const age = nowSeconds() - live.knock.at;
    const shiver = age < 2.2 ? live.knock.power * Math.exp(-2.6 * age) : 0;
    const { speed, to } = world.wind;
    const p = cloth.current.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i);
      p.setZ(i, (Math.sin(u * 4.2 - t * (3 + speed * 0.9)) * 0.12 + Math.sin(u * 7 - age * 34) * shiver * 0.9) * u);
    }
    // A fold that turns away from the sun is a little darker.
    const c = cloth.current.geometry.getAttribute("color") as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 2) {
      const [a, b] = [Math.max(0, i - 2), Math.min(p.count - 2, i + 2)];
      const slope = (p.getZ(b) - p.getZ(a)) / (p.getX(b) - p.getX(a));
      const k = 0.93 + Math.max(-0.11, Math.min(0.07, slope * 0.16));
      for (let j = i; j < i + 2; j++) c.setXYZ(j, CLOTH[0] * k, CLOTH[1] * k, CLOTH[2] * k);
    }
    p.needsUpdate = c.needsUpdate = true;
    // The cloth streams with the wind, in a calm it only swings lazily.
    cloth.current.rotation.y = to + Math.sin(t * (0.5 + speed * 0.12)) * (0.1 + 0.3 / (1 + speed));
    pole.current.rotation.set(Math.sin(age * 41) * shiver * 0.16, 0, Math.cos(age * 37) * shiver * 0.13);
    // Seen from far away the flag grows, otherwise nobody would find it on a phone.
    const d = Math.hypot(live.camera.x - x, live.camera.y - y, live.camera.z - h);
    const { sim } = live;
    const size = d < 15 ? Math.max(0.5, d / 15) : Math.min(3.2, Math.max(1, d / 62));
    // Up close it is kept short, but never while a ball could seem to fly through the missing part.
    const now = pole.current.scale.x;
    pole.current.scale.setScalar(now + (Math.max(size, sim && !sim.rolling ? 1 : 0) - now) * (1 - Math.exp(-9 * Math.min(dt, 0.1))));
    // The disc covers the hole, so nobody misses its walls.
    if (dot.current) dot.current.visible = d > 26;
    if (inside.current) inside.current.visible = d <= 26;
  });

  return (
    <group position={[x, h, -y]}>
      <mesh geometry={kit.rim} material={kit.rimMat} position-y={0.014} />
      <group ref={inside}>
        <mesh geometry={kit.soil} material={kit.soilMat} />
        <mesh geometry={kit.liner} material={kit.linerMat} />
        <mesh geometry={kit.floor} material={kit.floorMat} />
      </group>
      <mesh ref={dot} geometry={kit.dot} material={kit.dotMat} position-y={0.026} />
      <mesh geometry={kit.shade} material={kit.shadeMat} position-y={0.03} rotation-y={0.724} />
      <group ref={pole}>
        <mesh geometry={kit.pole} material={kit.mat} />
        <mesh ref={cloth} geometry={kit.flag} material={kit.clothMat} frustumCulled={false} position-y={3.68} scale={[1.45, 1.2, 1]} />
      </group>
    </group>
  );
}

const CLOUDS = 9;
/** A few clouds that drift slowly above the horizon. */
export function Clouds({ world }: { world: HoleWorld }) {
  const ref = useRef<THREE.Group>(null);
  const mesh = useMemo(() => {
    const puff = (r: number, at: [number, number, number]) => ({ geo: blob(3), color: C.cloud, at, scale: [1.3 * r, 0.62 * r, r] as [number, number, number] });
    const geo = build([puff(12, [0, 0, 0]), puff(9, [13, -1, 3]), puff(8, [-12, -1.5, -2]), puff(6.5, [4, 4, -3])]);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color("#e4f4fa"), emissiveIntensity: 0.5, color: "#d6dde0" });
    const mesh = new THREE.InstancedMesh(geo, mat, CLOUDS);
    const o = new THREE.Object3D();
    for (let i = 0; i < CLOUDS; i++) {
      const a = (i / CLOUDS) * Math.PI * 2 + hash2(i, 3) * 0.5;
      const r = 520 + hash2(i, 5) * 220;
      o.position.set(Math.cos(a) * r, 150 + hash2(i, 9) * 70, Math.sin(a) * r);
      o.rotation.y = a * 2;
      o.scale.setScalar(1.6 + hash2(i, 7) * 1.6);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    }
    mesh.frustumCulled = false;
    return mesh;
  }, []);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.0025;
  });
  const [x0, y0, x1, y1] = world.view;
  return (
    <group ref={ref} position={[(x0 + x1) / 2, 0, -(y0 + y1) / 2]}>
      <primitive object={mesh} />
    </group>
  );
}

"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Decor, Spot } from "@/game/decor";
import { hash2, ringCentroid } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { C, rgb, shade, type RGB } from "@/game/palette";
import { CUP_DEPTH, CUP_RADIUS } from "@/game/physics";
import { finish, type Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import * as M from "./models";
import { brightMaterial, build, flatMaterial } from "./shapes";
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
        float pane(vec2 p, vec2 half_, vec2 soft) {
          vec2 k = 1.0 - smoothstep(half_ - soft, half_ + soft, abs(p));
          return k.x * k.y;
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
          vec2 soft = max(vec2(0.01), fwidth(vWall.xy) * 0.6);
          float inside = step(0.0, vWall.y) * step(q.y, rows);
          diffuseColor.rgb = mix(diffuseColor.rgb, uFrame, pane(p, vec2(0.72, 0.8), soft) * inside);
          float glass = pane(p, vec2(0.6, 0.68), soft) * (1.0 - pane(p, vec2(0.04, 1.0), soft));
          diffuseColor.rgb = mix(diffuseColor.rgb, uGlass * (p.y > p.x * 0.7 ? 1.12 : 1.0), glass * inside);
        }`,
      );
  };
  return mat;
}

/** Houses around the course: footprints from the map, simple walls and roofs. */
function houses(world: HoleWorld, terrain: Terrain): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const col: number[] = [];
  const walls: number[] = [];
  const none = [0, 0, 0, 0];
  const tri = (a: number[], b: number[], c: number[], color: RGB, on: number[][] = [none, none, none]) => {
    pos.push(...a, ...b, ...c);
    col.push(...color, ...color, ...color);
    walls.push(...on[0], ...on[1], ...on[2]);
  };
  const list = world.course.buildings
    .map((b) => ({ ...b, c: ringCentroid(b.r) }))
    .map((b) => ({ ...b, d: world.lineDistance(b.c[0], b.c[1]) }))
    .filter((b) => b.d < 210)
    .sort((a, b) => a.d - b.d)
    .slice(0, 70);
  for (const [rank, { r, h, c }] of list.entries()) {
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
    // The roof reaches over the walls, its corners lie on the lines halfway between two walls.
    const over = pointed ? 0.6 : 0.3;
    const eaves = contour.map((p, i) => {
      const [a, b] = [contour[(i + n - 1) % n].clone().sub(p).normalize(), contour[(i + 1) % n].clone().sub(p).normalize()];
      const out = new THREE.Vector2(b.y - a.y, a.x - b.x);
      const sharp = out.length() / 2;
      return sharp < 0.2 ? p : p.clone().add(out.normalize().multiplyScalar(over / Math.max(0.5, sharp)));
    });
    const trim = rgb(pointed ? C.white : C.walls[0]);
    const thick = pointed ? 0.28 : 0.5;
    const peak = [c[0], top + thick + Math.min(3.8, Math.sqrt(Math.abs(area)) * 0.16), -c[1]];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [p, q, u, v] = [contour[i], contour[j], eaves[i], eaves[j]];
      const [a, b, d, e] = [[p.x, base, -p.y], [q.x, base, -q.y], [q.x, top, -q.y], [p.x, top, -p.y]];
      const f = 0.94 + (i % 2) * 0.08;
      const len = p.distanceTo(q);
      const [wa, wb, wd, we] = [[0, -0.3, len, h], [len, -0.3, len, h], [len, h, len, h], [0, h, len, h]];
      tri(a, b, d, shade(wall, f), [wa, wb, wd]);
      tri(a, d, e, shade(wall, f), [wa, wd, we]);
      const [low1, low2, high1, high2] = [[u.x, top, -u.y], [v.x, top, -v.y], [u.x, top + thick, -u.y], [v.x, top + thick, -v.y]];
      tri(low1, low2, high2, trim);
      tri(low1, high2, high1, trim);
      tri(e, d, low2, shade(trim, 0.7));
      tri(e, low2, low1, shade(trim, 0.7));
      if (pointed) tri(high1, high2, peak, shade(roof, f));
    }
    if (!pointed)
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(eaves, [])) {
        const v = [i, j, k].map((q) => [eaves[q].x, top + thick, -eaves[q].y]);
        const up = (v[1][0] - v[0][0]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][0] - v[0][0]);
        if (up < 0) tri(v[0], v[1], v[2], roof);
        else tri(v[0], v[2], v[1], roof);
      }
  }
  if (!pos.length) return null;
  const m = finish(pos, col);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(m.color, 3));
  g.setAttribute("wall", new THREE.Float32BufferAttribute(walls, 4));
  return g;
}

const at = (x: number, y: number, z: number, turn: number, s = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, z, -y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(s, s, s));

/** Merges things by place, in squares of 90 metres, so that whatever is out of the picture is not drawn. */
function byPlace(pieces: readonly THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  const squares = new Map<string, THREE.BufferGeometry[]>();
  for (const g of pieces) {
    g.computeBoundingSphere();
    const { x, z } = g.boundingSphere!.center;
    const key = `${Math.floor(x / 90)}:${Math.floor(z / 90)}`;
    const list = squares.get(key);
    if (list) list.push(g);
    else squares.set(key, [g]);
  }
  return [...squares.values()].map((list) => mergeGeometries(list)!);
}

/** Everything that stands around the hole and does not move, merged into a few draw calls. */
export function Props({ world, terrain, decor }: { world: HoleWorld; terrain: Terrain; decor: Decor }) {
  const objects = useMemo(() => {
    const mat = brightMaterial(0.08);
    const bright = brightMaterial(0.2);
    const brick = houseMaterial();
    const pieces: THREE.BufferGeometry[] = [];
    /** Puts copies of one model on its places. */
    const put = (geo: THREE.BufferGeometry, spots: readonly Spot[], sink = 0) => {
      for (const p of spots) pieces.push(geo.clone().applyMatrix4(at(p.x, p.y, terrain.heightAt(p.x, p.y) - sink, p.turn, p.s)));
      geo.dispose();
    };
    put(M.teeMarker(), decor.teeMarkers);
    put(M.bench(), decor.benches);
    put(M.bin(), decor.bins);
    if (decor.washer) put(M.washer(), [decor.washer]);
    const board = decor.sign && { ...decor.sign, turn: decor.sign.turn + Math.PI / 2 };
    if (board) put(M.holeSign(), [board]);
    for (const p of decor.posts) put(M.distancePost(p.metres), [p]);
    put(M.rake(), decor.rakes);
    put(M.stake(C.white), decor.stakes.out);
    put(M.stake(C.red), decor.stakes.wet);
    const small = pieces.splice(0);
    for (const kind of [0, 1] as const) put(M.stone(kind), decor.rocks.filter((r) => r.kind === kind), 0.06);
    for (const kind of [0, 1, 2] as const) put(M.crate(kind), decor.crates.filter((c) => c.kind === kind), 0.03);
    put(M.lantern(), decor.lanterns, 0.03);
    const foam: THREE.BufferGeometry[] = [];
    const level = (x: number, y: number) => terrain.heightAt(x, y);
    const slab = M.bankSlab();
    for (const p of decor.slabs) {
      const z = level(p.x, p.y);
      pieces.push(slab.clone().applyMatrix4(at(p.x, p.y, z, p.turn, p.s)));
      foam.push(M.foam(1.5, p.turn, 1.2).applyMatrix4(at(p.x, p.y, z + 0.075, p.turn, p.s)));
    }
    slab.dispose();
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
      pieces.push(M.boat().applyMatrix4(at(b.x, b.y, z + 0.05, b.turn)));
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
      const geo = M.sunken(kind);
      for (const p of decor.sunken) {
        if (p.kind !== kind) continue;
        // Nothing may stick out of the water.
        const floor = terrain.bedAt(p.x, p.y);
        const s = Math.min(p.s, (level(p.x, p.y) - floor - 0.12) / M.SUNKEN_HEIGHT[kind]);
        if (s > 0.2) deep.push(geo.clone().applyMatrix4(at(p.x, p.y, floor - 0.03, p.turn, s)));
      }
      geo.dispose();
    }
    for (const g of byPlace(deep)) add(g, mat, false);
    if (foam.length) add(mergeGeometries(foam)!, bright, false);
    const shadow = shadowMaterial();
    for (const g of byPlace(small)) list.push(laidShadow(add(g, mat, false).geometry, terrain.floorAt, shadow));
    for (const g of [...pieces, ...small, ...deep, ...foam]) g.dispose();

    const town = houses(world, terrain);
    if (town) add(town, brick);
    const h = world.house;
    if (h && h.x > world.view[0] && h.x < world.view[2] && h.y > world.view[1] && h.y < world.view[3]) {
      let low = Infinity;
      for (const [dx, dy] of [[0, 0], [9, 7], [-9, 7], [9, -7], [-9, -7]]) low = Math.min(low, terrain.heightAt(h.x + dx, h.y + dy));
      // The terrace of the model looks towards +z.
      add(M.clubhouse().applyMatrix4(at(h.x, h.y, low + 0.05, h.yaw + Math.PI / 2)), bright);
    }
    const face = board && signFace(world);
    if (face) {
      face.mesh.geometry.applyMatrix4(at(board.x, board.y, terrain.heightAt(board.x, board.y), board.turn, board.s));
      list.push(face.mesh);
    }
    return { list, mat, bright, brick, face, shadow };
  }, [world, terrain, decor]);

  useEffect(
    () => () => {
      objects.mat.dispose();
      objects.bright.dispose();
      objects.brick.dispose();
      objects.face?.dispose();
      objects.shadow.dispose();
      for (const o of objects.list) o.geometry.dispose();
    },
    [objects],
  );

  return (
    <group>
      {objects.list.map((o) => (
        <primitive key={o.uuid} object={o} />
      ))}
    </group>
  );
}

const FLAG_SEGMENTS = 14;
const CLOTH = rgb(C.red);

/** Pin with a cloth that moves in the breeze and shivers when the ball drops, and a cup that is really hollow. */
export function Flag({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const [x, y] = world.hole.pin;
  const h = terrain.heightAt(x, y);
  const cloth = useRef<THREE.Mesh>(null);
  const pole = useRef<THREE.Group>(null);
  const kit = useMemo(() => {
    const bands = Array.from({ length: 8 }, (_, i) => ({
      geo: new THREE.CylinderGeometry(0.035, 0.035, 0.6, 12, 1, true), color: i % 2 ? C.white : C.red,
      at: [0, -0.18 + i * 0.6, 0] as [number, number, number], soft: true,
    }));
    const knob = { geo: new THREE.SphereGeometry(0.062, 12, 8), color: C.yellow, at: [0, 4.36, 0] as [number, number, number], soft: true };
    const flag = new THREE.BufferGeometry();
    const p: number[] = [];
    const c: number[] = [];
    for (let i = 0; i < FLAG_SEGMENTS; i++) {
      const [a, b] = [i / FLAG_SEGMENTS, (i + 1) / FLAG_SEGMENTS];
      const w = (t: number) => 0.52 * (1 - t);
      p.push(a, w(a), 0, a, -w(a), 0, b, -w(b), 0, a, w(a), 0, b, -w(b), 0, b, w(b), 0);
      for (let k = 0; k < 6; k++) c.push(...CLOTH);
    }
    flag.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    flag.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    const wall = (top: number, deep: number) =>
      new THREE.CylinderGeometry(CUP_RADIUS, CUP_RADIUS, deep, 20, 1, true).translate(0, top - deep / 2, 0);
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
      floor: new THREE.CircleGeometry(CUP_RADIUS, 20).rotateX(-Math.PI / 2).translate(0, -CUP_DEPTH, 0),
      soilMat: new THREE.MeshBasicMaterial({ color: "#5d8a3a", side: THREE.BackSide }),
      linerMat: new THREE.MeshLambertMaterial({ color: "#e9efea", side: THREE.BackSide, emissive: "#8fa39b", emissiveIntensity: 0.35, flatShading: true }),
      floorMat: new THREE.MeshBasicMaterial({ color: "#5f7570" }),
      rim: new THREE.RingGeometry(CUP_RADIUS * 0.985, CUP_RADIUS * 1.1, 20).rotateX(-Math.PI / 2),
      rimMat: new THREE.MeshBasicMaterial({ color: C.white, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      // From far away the hole would be a single pixel, a dark disc helps to find it.
      dot: new THREE.CircleGeometry(CUP_RADIUS, 16).rotateX(-Math.PI / 2),
      dotMat: new THREE.MeshBasicMaterial({ color: C.ink, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    };
  }, []);
  const dot = useRef<THREE.Mesh>(null);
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
    for (let i = 0; i < p.count; i += 6) {
      const slope = (p.getZ(i + 2) - p.getZ(i)) * FLAG_SEGMENTS;
      const k = 0.93 + Math.max(-0.11, Math.min(0.07, slope * 0.16));
      for (let j = i; j < i + 6; j++) c.setXYZ(j, CLOTH[0] * k, CLOTH[1] * k, CLOTH[2] * k);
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
    if (dot.current) dot.current.visible = d > 26;
  });

  return (
    <group position={[x, h, -y]}>
      <mesh geometry={kit.rim} material={kit.rimMat} position-y={0.014} />
      <mesh geometry={kit.soil} material={kit.soilMat} />
      <mesh geometry={kit.liner} material={kit.linerMat} />
      <mesh geometry={kit.floor} material={kit.floorMat} />
      <mesh ref={dot} geometry={kit.dot} material={kit.dotMat} position-y={0.026} />
      <mesh geometry={kit.shade} material={kit.shadeMat} position-y={0.03} rotation-y={0.724} />
      <group ref={pole}>
        <mesh geometry={kit.pole} material={kit.mat} />
        <mesh ref={cloth} geometry={kit.flag} material={kit.clothMat} position-y={3.68} scale={[1.45, 1.2, 1]} />
      </group>
    </group>
  );
}

/** A few clouds that drift slowly above the horizon. */
export function Clouds({ world }: { world: HoleWorld }) {
  const ref = useRef<THREE.Group>(null);
  const kit = useMemo(() => {
    const puff = (r: number, at: [number, number, number]) => ({
      geo: new THREE.IcosahedronGeometry(r, 1), color: C.cloud, at, scale: [1.3, 0.62, 1] as [number, number, number],
    });
    return {
      geo: build([puff(12, [0, 0, 0]), puff(9, [13, -1, 3]), puff(8, [-12, -1.5, -2]), puff(6.5, [4, 4, -3])]),
      mat: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color("#e4f4fa"), emissiveIntensity: 0.5, color: "#d6dde0" }),
    };
  }, []);
  useEffect(
    () => () => {
      kit.geo.dispose();
      kit.mat.dispose();
    },
    [kit],
  );
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.0025;
  });
  const [x0, y0, x1, y1] = world.view;
  return (
    <group ref={ref} position={[(x0 + x1) / 2, 0, -(y0 + y1) / 2]}>
      {Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * Math.PI * 2 + hash2(i, 3) * 0.5;
        const r = 520 + hash2(i, 5) * 220;
        const s = 1.6 + hash2(i, 7) * 1.6;
        return (
          <mesh key={i} geometry={kit.geo} material={kit.mat} scale={s}
            position={[Math.cos(a) * r, 150 + hash2(i, 9) * 70, Math.sin(a) * r]} rotation-y={a * 2} />
        );
      })}
    </group>
  );
}

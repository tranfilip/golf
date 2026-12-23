"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { hash2, inArea, resample, ringCentroid, type Vec2 } from "@/game/geom";
import { live } from "@/game/live";
import { C, rgb, shade, type RGB } from "@/game/palette";
import { CUP_RADIUS } from "@/game/physics";
import { Surf } from "@/game/surface";
import { finish, type Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { build, flatMaterial } from "./shapes";

const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

const bench = () =>
  build([
    { geo: box(2, 0.1, 0.2), color: C.wood, at: [0, 0.55, 0.14] },
    { geo: box(2, 0.1, 0.2), color: C.wood, at: [0, 0.55, -0.12] },
    { geo: box(2, 0.22, 0.08), color: C.wood, at: [0, 0.98, -0.3], turn: [-0.2, 0, 0] },
    { geo: box(0.12, 0.55, 0.5), color: C.woodDark, at: [-0.8, 0.26, 0] },
    { geo: box(0.12, 0.55, 0.5), color: C.woodDark, at: [0.8, 0.26, 0] },
    { geo: box(0.1, 0.6, 0.08), color: C.woodDark, at: [-0.8, 0.8, -0.28], turn: [-0.2, 0, 0] },
    { geo: box(0.1, 0.6, 0.08), color: C.woodDark, at: [0.8, 0.8, -0.28], turn: [-0.2, 0, 0] },
  ]);

const sign = () =>
  build([
    { geo: box(0.14, 1.5, 0.14), color: C.woodDark, at: [-0.6, 0.7, 0] },
    { geo: box(0.14, 1.5, 0.14), color: C.woodDark, at: [0.6, 0.7, 0] },
    { geo: box(1.7, 1, 0.12), color: C.wood, at: [0, 1.35, 0.02] },
    { geo: box(1.46, 0.78, 0.06), color: C.fairway, at: [0, 1.35, 0.09] },
    { geo: new THREE.CylinderGeometry(0.15, 0.15, 0.05, 8), color: C.green, at: [0.42, 1.52, 0.12], turn: [Math.PI / 2, 0, 0] },
    { geo: box(0.16, 0.62, 0.05), color: C.fairway2, at: [0.08, 1.32, 0.12], turn: [0, 0, -0.7] },
    { geo: new THREE.CylinderGeometry(0.09, 0.09, 0.05, 6), color: C.sand, at: [-0.4, 1.4, 0.12], turn: [Math.PI / 2, 0, 0] },
  ]);

const cart = () => {
  const wheel = (x: number, z: number) => ({
    geo: new THREE.CylinderGeometry(0.3, 0.3, 0.2, 9), color: C.ink,
    at: [x, 0.3, z] as [number, number, number], turn: [Math.PI / 2, 0, 0] as [number, number, number],
  });
  const post = (x: number, z: number) => ({
    geo: box(0.07, 1.25, 0.07), color: C.ink, at: [x, 1.45, z] as [number, number, number],
  });
  return build([
    { geo: box(2.5, 0.4, 1.25), color: C.white, at: [0, 0.6, 0] },
    { geo: box(0.7, 0.45, 1.2), color: C.white, at: [0.85, 0.85, 0], turn: [0, 0, -0.25] },
    { geo: box(0.62, 0.28, 1.12), color: C.wood, at: [-0.15, 0.95, 0] },
    { geo: box(0.16, 0.62, 1.12), color: C.wood, at: [-0.5, 1.2, 0], turn: [0, 0, 0.15] },
    { geo: box(0.5, 0.75, 0.9), color: C.red, at: [-1.0, 1.1, 0] },
    { geo: box(2.05, 0.09, 1.35), color: C.yellow, at: [-0.05, 2.1, 0] },
    post(0.75, 0.55), post(0.75, -0.55), post(-0.75, 0.55), post(-0.75, -0.55),
    wheel(0.8, 0.6), wheel(0.8, -0.6), wheel(-0.8, 0.6), wheel(-0.8, -0.6),
  ]);
};

const marker = () =>
  build([
    { geo: new THREE.IcosahedronGeometry(0.24, 1), color: C.yellow, at: [0, 0.22, 0] },
    { geo: new THREE.CylinderGeometry(0.05, 0.05, 0.2, 5), color: C.ink, at: [0, 0, 0] },
  ]);

const rake = () =>
  build([
    { geo: box(2, 0.07, 0.07), color: C.wood, at: [0, 0.1, 0] },
    { geo: box(0.1, 0.12, 0.7), color: C.red, at: [1, 0.1, 0] },
  ]);

/** Houses around the course: footprints from the map, simple walls and roofs. */
function houses(world: HoleWorld, terrain: Terrain): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const col: number[] = [];
  const tri = (a: number[], b: number[], c: number[], color: RGB) => {
    pos.push(...a, ...b, ...c);
    col.push(...color, ...color, ...color);
  };
  const list = world.course.buildings
    .map((b) => ({ ...b, c: ringCentroid(b.r) }))
    .map((b) => ({ ...b, d: world.lineDistance(b.c[0], b.c[1]) }))
    .filter((b) => b.d < 210)
    .sort((a, b) => a.d - b.d)
    .slice(0, 70);
  for (const { r, h, c } of list) {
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
    const dir = area > 0 ? 1 : -1;
    const contour = Array.from({ length: n }, (_, i) => new THREE.Vector2(r[2 * i], r[2 * i + 1]));
    for (let i = 0; i < n; i++) {
      const p = contour[dir > 0 ? i : n - 1 - i];
      const q = contour[dir > 0 ? (i + 1) % n : (2 * n - 2 - i) % n];
      const [a, b, d, e] = [[p.x, base, -p.y], [q.x, base, -q.y], [q.x, top, -q.y], [p.x, top, -p.y]];
      const f = 0.94 + (i % 2) * 0.08;
      tri(a, b, d, shade(wall, f));
      tri(a, d, e, shade(wall, f));
      if (n <= 6 && Math.abs(area) < 900) {
        const peak = [c[0], top + Math.min(3.4, Math.sqrt(Math.abs(area)) * 0.13), -c[1]];
        tri(e, d, peak, shade(roof, f));
      }
    }
    if (!(n <= 6 && Math.abs(area) < 900))
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
        const v = [i, j, k].map((q) => [contour[q].x, top, -contour[q].y]);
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
  return g;
}

function stakes(world: HoleWorld, terrain: Terrain): { out: Vec2[]; wet: Vec2[] } {
  const out: Vec2[] = [];
  const wet: Vec2[] = [];
  for (const r of world.outline)
    for (const p of resample(r, 15, true)) {
      if (!world.inside(p[0], p[1]) || world.lineDistance(p[0], p[1]) > 78) continue;
      const k = world.surfaceAt(p[0], p[1]);
      if (k !== Surf.Water && k !== Surf.Path && !out.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 9)) out.push(p);
    }
  for (const s of world.shapes) {
    if (s.area.k !== "water") continue;
    for (const p of resample(s.area.r[0], 17, true)) {
      if (!world.inside(p[0], p[1]) || world.lineDistance(p[0], p[1]) > 70) continue;
      const dx = p[0] - s.cx;
      const dy = p[1] - s.cy;
      const l = Math.hypot(dx, dy) || 1;
      const q: Vec2 = [p[0] + (dx / l) * 1.8, p[1] + (dy / l) * 1.8];
      const k = world.surfaceAt(q[0], q[1]);
      if (k === Surf.Water || k === Surf.Green || k === Surf.Path || k === Surf.Bunker) continue;
      if (!wet.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 10)) wet.push(q);
    }
  }
  void terrain;
  return { out: out.slice(0, 70), wet: wet.slice(0, 40) };
}

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, at: Vec2[], terrain: Terrain): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, at.length));
  mesh.count = at.length;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  const o = new THREE.Object3D();
  at.forEach((p, i) => {
    o.position.set(p[0], terrain.heightAt(p[0], p[1]), -p[1]);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  return mesh;
}

/** Everything that stands around the hole and does not move. Merged into a handful of draw calls. */
export function Props({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const objects = useMemo(() => {
    const mat = flatMaterial();
    const bright = flatMaterial();
    bright.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "totalEmissiveRadiance += vColor.rgb * 0.2;",
      );
    };
    const list: THREE.Object3D[] = [];
    const [tee, next] = world.hole.line;
    const len = Math.hypot(next[0] - tee[0], next[1] - tee[1]);
    const u: Vec2 = [(next[0] - tee[0]) / len, (next[1] - tee[1]) / len];
    const yaw = Math.atan2(u[1], u[0]);
    const spot = (f: number, s: number): Vec2 => [tee[0] + u[0] * f - u[1] * s, tee[1] + u[1] * f + u[0] * s];
    const free = (p: Vec2) => {
      const k = world.surfaceAt(p[0], p[1]);
      return k !== Surf.Water && k !== Surf.Bunker && k !== Surf.Green && !world.treesNear(p[0], p[1]).some((t) => Math.hypot(t.x - p[0], t.y - p[1]) < 3);
    };
    const put = (geo: THREE.BufferGeometry, p: Vec2, turn: number, s = 1) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(p[0], terrain.heightAt(p[0], p[1]), -p[1]);
      m.rotation.y = turn;
      m.scale.setScalar(s);
      m.castShadow = true;
      list.push(m);
    };
    const markers = [spot(1.5, 2.6), spot(1.5, -2.6)];
    list.push(instanced(marker(), mat, markers, terrain));
    const side = [1, -1].find((s) => free(spot(-3, 8 * s)) && free(spot(1.5, 8.5 * s))) ?? 0;
    if (side) {
      put(bench(), spot(-3, 8 * side), yaw + (side > 0 ? 0 : Math.PI), 1.25);
      put(sign(), spot(2.5, 7.4 * side), yaw - Math.PI / 2, 1.2);
    }
    const parked = [spot(-8, -9), spot(-8, 9), spot(-4, -12), spot(-4, 12)].find(free);
    if (parked) put(cart(), parked, yaw + 0.5, 1.15);

    for (const s of world.shapes) {
      if (s.area.k !== "bunker" || world.lineDistance(s.cx, s.cy) > 45) continue;
      const r = s.area.r[0];
      const p: Vec2 = [r[0] + (r[0] - s.cx) * 0.16, r[1] + (r[1] - s.cy) * 0.16];
      if (!inArea(p[0], p[1], s.area.r) && free(p)) put(rake(), p, hash2(Math.round(p[0]), Math.round(p[1])) * 6);
    }

    const at = stakes(world, terrain);
    const stake = (color: string) =>
      build([{ geo: box(0.13, 1.1, 0.13), color, at: [0, 0.5, 0] }]);
    list.push(instanced(stake(C.white), mat, at.out, terrain), instanced(stake(C.red), mat, at.wet, terrain));
    const town = houses(world, terrain);
    if (town) {
      // A little light of their own keeps the walls cheerful on the shaded side.
      const m = new THREE.Mesh(town, bright);
      m.castShadow = m.receiveShadow = true;
      list.push(m);
    }
    return { list, mat, bright };
  }, [world, terrain]);

  useEffect(
    () => () => {
      objects.mat.dispose();
      objects.bright.dispose();
      for (const o of objects.list) {
        (o as THREE.Mesh).geometry.dispose();
        if (o instanceof THREE.InstancedMesh) o.dispose();
      }
    },
    [objects],
  );

  return (
    <group>
      {objects.list.map((o, i) => (
        <primitive key={i} object={o} />
      ))}
    </group>
  );
}

const FLAG_SEGMENTS = 6;

/** Pin with a cloth that moves in the breeze, the cup below it. */
export function Flag({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const [x, y] = world.hole.pin;
  const h = terrain.heightAt(x, y);
  const cloth = useRef<THREE.Mesh>(null);
  const kit = useMemo(() => {
    const bands = Array.from({ length: 7 }, (_, i) => ({
      geo: new THREE.CylinderGeometry(0.035, 0.035, 0.6, 6), color: i % 2 ? C.red : C.white,
      at: [0, 0.3 + i * 0.6, 0] as [number, number, number],
    }));
    const flag = new THREE.BufferGeometry();
    const p: number[] = [];
    const c: number[] = [];
    const red = rgb(C.red);
    for (let i = 0; i < FLAG_SEGMENTS; i++) {
      const [a, b] = [i / FLAG_SEGMENTS, (i + 1) / FLAG_SEGMENTS];
      const w = (t: number) => 0.52 * (1 - t);
      const f = shade(red, i % 2 ? 1 : 0.88);
      p.push(a, w(a), 0, a, -w(a), 0, b, -w(b), 0, a, w(a), 0, b, -w(b), 0, b, w(b), 0);
      for (let k = 0; k < 6; k++) c.push(...f);
    }
    flag.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    flag.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    return {
      pole: build(bands), flag, mat: flatMaterial(),
      clothMat: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      shade: new THREE.PlaneGeometry(4.1, 0.07).rotateX(-Math.PI / 2).translate(2.05, 0, 0),
      shadeMat: new THREE.MeshBasicMaterial({
        color: C.ink, transparent: true, opacity: 0.22, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
      }),
      cup: new THREE.CircleGeometry(CUP_RADIUS * 1.02, 18).rotateX(-Math.PI / 2),
      rim: new THREE.RingGeometry(CUP_RADIUS * 1.02, CUP_RADIUS * 1.28, 18).rotateX(-Math.PI / 2),
    };
  }, []);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);

  useFrame(({ clock }) => {
    if (!cloth.current) return;
    const t = clock.elapsedTime;
    const p = cloth.current.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i);
      p.setZ(i, Math.sin(u * 4.2 - t * 4.4) * 0.12 * u);
    }
    p.needsUpdate = true;
    cloth.current.rotation.y = 0.5 + Math.sin(t * 0.5) * 0.25;
    // Seen from far away the flag grows, otherwise nobody would find it on a phone.
    const d = Math.hypot(live.camera.x - x, live.camera.y - y, live.camera.z - h);
    const s = d < 15 ? Math.max(0.6, d / 15) : Math.min(3.2, Math.max(1, d / 62));
    cloth.current.parent!.scale.setScalar(s);
  });

  return (
    <group position={[x, h, -y]}>
      <mesh geometry={kit.rim} position-y={0.022}>
        <meshBasicMaterial color={C.white} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
      </mesh>
      <mesh geometry={kit.cup} position-y={0.026}>
        <meshBasicMaterial color={C.ink} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
      </mesh>
      <group>
        <mesh geometry={kit.pole} material={kit.mat} />
        <mesh geometry={kit.shade} material={kit.shadeMat} position-y={0.03} rotation-y={0.724} />
        <mesh ref={cloth} geometry={kit.flag} material={kit.clothMat} position-y={3.62} scale={[1.45, 1.2, 1]} />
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
      mat: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color(C.haze), emissiveIntensity: 0.25 }),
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

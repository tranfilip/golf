"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Decor } from "@/game/decor";
import { signTurn } from "@/game/footprints";
import { long } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { C, rgb } from "@/game/palette";
import { CUP_DEPTH, CUP_RADIUS } from "@/game/physics";
import { CUP_CORNERS, type Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { newShadows } from "@/game/prepare";
import { at } from "./lamps";
import { modelOut, type Model } from "./packed";
import { shadowsOf, type SceneModels } from "./scenemodels";
import { brightMaterial, build } from "./shapes";
import { fadesWithSun, shadowMaterial, SUN } from "./shadow";
import { signFace } from "./signface";
import { shared, sky } from "./skylight";

/** Rows of windows, drawn on walls by the shader. A wall knows its own length and height. */
function houseMaterial(): THREE.MeshLambertMaterial {
  const mat = brightMaterial(0.12, true);
  // Without a name of its own it would share the program of the plain material and lose its windows.
  mat.customProgramCacheKey = () => "house";
  const glow = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, gl) => {
    glow(s, gl);
    s.uniforms.uFoot = { value: new THREE.Color(C.stone[1]) };
    s.uniforms.uGlass = { value: new THREE.Color("#63b7c6") };
    s.uniforms.uFrame = { value: new THREE.Color(C.white) };
    s.uniforms.uLamps = shared.uLamps;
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
        uniform float uLamps;
        varying vec4 vWall;
        float shining;
        // Inside of a rectangle whose corners are round by r.
        float pane(vec2 p, vec2 half_, float r, float soft) {
          vec2 q = abs(p) - half_ + r;
          return 1.0 - smoothstep(-soft, soft, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        shining = 0.0;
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
          // Somebody is at home behind every other window.
          float home = fract(sin(dot(floor(q) + floor(vWall.zw * 7.0), vec2(12.99, 78.23))) * 43758.55);
          shining = glass * inside * step(0.45, home) * uLamps;
        }`,
      )
      .replace("#include <opaque_fragment>", "outgoingLight = mix(outgoingLight, vec3(1.0, 0.7, 0.32), shining);\n#include <opaque_fragment>");
  };
  return mat;
}

/** Small things further from the camera than this are not worth drawing, those under water even less. */
const SMALL_REACH = 190;
const DEEP_REACH = 110;

/** Everything that stands around the hole and does not move, merged into a few draw calls. The models come from furniture.ts. */
export function Props({ world, terrain, decor, models }: { world: HoleWorld; terrain: Terrain; decor: Decor; models: SceneModels }) {
  const mats = useMemo(() => ({ mat: brightMaterial(0.08, true), bright: brightMaterial(0.2, true), brick: houseMaterial(), shadow: shadowMaterial() }), []);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const objects = useMemo(() => {
    const { mat, bright, brick, shadow } = mats;
    const list: THREE.Mesh[] = [];
    /** Things that are left out when the camera is far away, with the distance from which on. */
    const faint: { mesh: THREE.Mesh; reach: number }[] = [];
    const add = (geo: Model, m: THREE.Material, cast: boolean, reach = 0) => {
      const mesh = new THREE.Mesh(modelOut(geo), m);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      list.push(mesh);
      if (reach) faint.push({ mesh, reach });
      return mesh;
    };
    for (const g of models.large) add(g, mat, true);
    for (const g of models.deep) add(g, mat, false, DEEP_REACH);
    for (const g of models.small) add(g, mat, false, SMALL_REACH);
    for (const g of models.bright) add(g, bright, false);
    for (const g of models.houses) add(g, brick, true);
    /** Shadows that lie on the ground for as long as the sun stays where it is. */
    const laid = models.laid.map((g) => {
      const mesh = add(g, shadow, false, SMALL_REACH);
      mesh.receiveShadow = false;
      mesh.renderOrder = 2;
      return mesh;
    });
    const face = decor.sign && signFace(world);
    if (face) {
      const { x, y, turn, s } = signTurn(decor.sign!);
      face.mesh.geometry.applyMatrix4(at(x, y, terrain.heightAt(x, y), turn, s));
      list.push(face.mesh);
    }
    return { list, face, faint, laid, sun: new THREE.Vector3(...models.sun), asked: false, gone: false };
  }, [world, terrain, decor, models, mats]);

  useEffect(
    () => () => {
      objects.gone = true;
      objects.face?.dispose();
      for (const o of objects.list) o.geometry.dispose();
    },
    [objects],
  );
  useFrame(({ camera }) => {
    // The sun has moved: new shadows are laid in the background and take the place of the old ones.
    if (!objects.asked && sky.still && objects.sun.distanceToSquared(SUN) > 1e-5) {
      objects.asked = true;
      objects.sun.copy(SUN);
      const sun = SUN.toArray();
      void newShadows(world, sun).then((fresh) => {
        objects.asked = false;
        if (objects.gone) return;
        (fresh ?? shadowsOf(models.small, terrain, sun)).forEach((g, i) => {
          objects.laid[i].geometry.dispose();
          objects.laid[i].geometry = modelOut(g);
        });
      });
    }
    for (const { mesh, reach } of objects.faint) {
      const { center, radius } = mesh.geometry.boundingSphere!;
      mesh.visible = center.distanceToSquared(camera.position) < (reach + radius) ** 2;
    }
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
const BRIGHT = new THREE.Color(1, 1, 1);
/** Plain colour that gets darker with the light, although no light ever falls on it. */
const flatColor = (color: string, rest: THREE.MeshBasicMaterialParameters) => {
  const m = new THREE.MeshBasicMaterial({ color, ...rest });
  m.userData.day = m.color.clone();
  return m;
};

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
      pole: build([...bands, knob]), flag, mat: Object.assign(brightMaterial(0), { fog: false }),
      // Fog may hide the green, but never the way to it.
      clothMat: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }),
      shade: new THREE.PlaneGeometry(3.9, 0.06).rotateX(-Math.PI / 2).translate(2.2, 0, 0),
      shadeMat: fadesWithSun(new THREE.MeshBasicMaterial({
        color: C.ink, transparent: true, opacity: 0.22, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
      })),
      // Soil first, then the white liner, as on a real green.
      soil: wall(0.01, 0.05),
      liner: wall(-0.04, CUP_DEPTH - 0.04),
      floor: new THREE.CircleGeometry(CUP_RADIUS, CUP_CORNERS).rotateX(-Math.PI / 2).translate(0, -CUP_DEPTH, 0),
      soilMat: flatColor("#5d8a3a", { side: THREE.BackSide }),
      linerMat: new THREE.MeshLambertMaterial({ color: "#e9efea", side: THREE.BackSide, emissive: "#8fa39b", emissiveIntensity: 0.35 }),
      floorMat: flatColor("#5f7570", {}),
      rim: new THREE.RingGeometry(CUP_RADIUS * 0.985, CUP_RADIUS * 1.1, CUP_CORNERS).rotateX(-Math.PI / 2),
      rimMat: flatColor(C.white, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      // From far away the hole would be a single pixel, a dark disc helps to find it.
      dot: new THREE.CircleGeometry(CUP_RADIUS, CUP_CORNERS).rotateX(-Math.PI / 2),
      dotMat: new THREE.MeshBasicMaterial({ color: C.ink, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    };
  }, []);
  /** These lie in the shade of the hole and get darker with the day. */
  const lit = useMemo(() => [kit.soilMat, kit.floorMat, kit.rimMat], [kit]);
  const shade = useRef<THREE.Mesh>(null);
  const dot = useRef<THREE.Mesh>(null);
  const inside = useRef<THREE.Group>(null);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);

  useFrame(({ clock }, dt) => {
    if (!cloth.current || !pole.current) return;
    // The flag is lit a little better than the rest of the night.
    kit.clothMat.color.copy(sky.flat).lerp(BRIGHT, sky.lamps * 0.55);
    for (const m of lit) m.color.copy(m.userData.day).multiply(sky.flat);
    if (shade.current) {
      const flat = long(SUN.x, SUN.z);
      shade.current.rotation.y = Math.atan2(SUN.z, -SUN.x);
      shade.current.scale.x = Math.min(2.4, flat / SUN.y / 0.964);
    }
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
      const a = Math.max(0, i - 2);
      const b = Math.min(p.count - 2, i + 2);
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
      <mesh ref={shade} geometry={kit.shade} material={kit.shadeMat} position-y={0.03} />
      <group ref={pole}>
        <mesh geometry={kit.pole} material={kit.mat} />
        <mesh ref={cloth} geometry={kit.flag} material={kit.clothMat} frustumCulled={false} position-y={3.68} scale={[1.45, 1.2, 1]} />
      </group>
    </group>
  );
}

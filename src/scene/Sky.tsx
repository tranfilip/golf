"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Decor } from "@/game/decor";
import { clamp, hash2, long, smoothstep, type Vec2 } from "@/game/geom";
import { live } from "@/game/live";
import { C } from "@/game/palette";
import { sound } from "@/game/sound";
import { useGame } from "@/game/store";
import { surroundingsOf } from "@/game/surround";
import type { Terrain } from "@/game/terrain";
import { windVector } from "@/game/weather";
import { FALLING } from "@/game/weatherconfig";
import type { HoleWorld } from "@/game/world";
import { shadowsMoved } from "./baked";
import { forGood } from "./chip";
import { bulbs, CART_LAMPS, halos, haloSpots, lanternGlass, lightMap } from "./lamps";
import { detail, type Detail } from "./quality";
import { blob, build, crowd, type Crowd } from "./shapes";
import { SUN } from "./shadow";
import { advance, moonAt, shared, SHOWER, sightOf, sky } from "./skylight";

/** Things that hang around the camera: they are drawn behind everything else and never get closer. */
const FAR_AWAY = "gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);\ngl_Position.z = gl_Position.w * 0.99999;";

// ---- light -------------------------------------------------------------------

function sunlight(): THREE.DirectionalLight {
  const light = new THREE.DirectionalLight();
  light.shadow.bias = -0.0006;
  light.shadow.normalBias = 0.25;
  light.castShadow = true;
  return light;
}

/** Height in the middle between the lowest and the highest place on the line of a hole. */
function levelOf(world: HoleWorld): number {
  const z = world.hole.line.map(([x, y]) => world.height(x, y));
  return (Math.min(...z) + Math.max(...z)) / 2;
}

/** Turns the light towards the ground from where the sun is. */
function turnLight(light: THREE.DirectionalLight, [x0, y0, x1, y1]: HoleWorld["box"], level: number): void {
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  light.position.set(cx + SUN.x * 500, level + SUN.y * 500, -cy + SUN.z * 500);
  light.target.position.set(cx, level, -cy);
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
}

/** Tight frame for the shadow map: long holes would otherwise waste most of it. */
function frameShadow(light: THREE.DirectionalLight, world: HoleWorld, { size: most, around: pad, soft }: Detail["shadow"], largest: number): void {
  const cam = light.shadow.camera;
  const view = new THREE.Matrix4().lookAt(light.position, light.target.position, new THREE.Vector3(0, 1, 0)).setPosition(light.position).invert();
  const v = new THREE.Vector3();
  let [l, r, b, t] = [Infinity, -Infinity, Infinity, -Infinity];
  // Shadows of rocks and walls are longer than those of trees.
  const tall = world.marks.some((m) => m.at.k === "rock" || m.at.k === "tower") ? 24 : 14;
  for (const [x, y] of world.hole.line)
    for (const [dx, dy, h] of [[-pad, 0, 0], [pad, 0, 0], [0, -pad, 0], [0, pad, 0], [0, 0, tall]]) {
      v.set(x + dx, world.height(x + dx, y + dy) + h, -(y + dy)).applyMatrix4(view);
      l = Math.min(l, v.x);
      r = Math.max(r, v.x);
      b = Math.min(b, v.y);
      t = Math.max(t, v.y);
    }
  Object.assign(cam, { left: l, right: r, bottom: b, top: t, near: 50, far: 1000 });
  cam.updateProjectionMatrix();
  const long = Math.max(r - l, t - b);
  const px = Math.min(most, largest);
  const size = [r - l, t - b].map((side) => Math.max(512, Math.round((px * side) / long)));
  // A map of another shape has to be made anew.
  if (light.shadow.mapSize.x !== size[0] || light.shadow.mapSize.y !== size[1]) {
    light.shadow.map?.dispose();
    light.shadow.map = null;
  }
  light.shadow.mapSize.set(size[0], size[1]);
  light.shadow.radius = soft;
}

// ---- sky ---------------------------------------------------------------------

const MOON = { up: 0.15, size: 0.05 };

/** The whole sky with the sun or the moon in it. */
function dome(): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const color = () => ({ value: new THREE.Color() });
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uTop: color(), uMiddle: color(), uHorizon: color(), uGlowing: color(),
      uDisc: { value: new THREE.Vector4() }, uMoon: { value: new THREE.Vector4() },
    },
    vertexShader: `varying vec3 vWay;
    void main() {
      vWay = position;
      ${FAR_AWAY}
    }`,
    fragmentShader: `uniform vec3 uTop, uMiddle, uHorizon, uGlowing;
    /** Direction and brightness. */
    uniform vec4 uDisc, uMoon;
    varying vec3 vWay;
    float round_(vec2 p, vec2 mid, float r, float soft) { return 1.0 - smoothstep(r - soft, r + soft, length(p - mid)); }
    void main() {
      vec3 way = normalize(vWay);
      float up = max(0.0, way.y);
      vec3 c = mix(mix(uHorizon, uMiddle, smoothstep(0.0, 0.24, up)), uTop, smoothstep(0.14, 0.7, up));
      if (uDisc.w > 0.0) {
        float near = max(0.0, dot(way, uDisc.xyz));
        c = mix(c, uGlowing, (pow(near, 5.0) * 0.4 + pow(near, 42.0) * 0.45) * uDisc.w);
        c = mix(c, vec3(1.0, 0.9, 0.66), smoothstep(0.99845, 0.99865, near) * uDisc.w);
      }
      if (uMoon.w > 0.0) {
        float near = dot(way, uMoon.xyz);
        c += vec3(0.32, 0.42, 0.62) * (pow(max(0.0, near), 260.0) * 0.4 + pow(max(0.0, near), 30.0) * 0.12) * uMoon.w;
        float soft = max(0.01, (fwidth(way.x) + fwidth(way.y) + fwidth(way.z)) / ${MOON.size.toFixed(4)}) * 0.5;
        if (near > 0.99) {
          vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), uMoon.xyz));
          vec2 p = vec2(dot(way, side), dot(way, cross(uMoon.xyz, side))) / ${MOON.size.toFixed(4)};
          vec3 face = mix(vec3(0.76, 0.76, 0.62), vec3(0.97, 0.95, 0.8), round_(p, vec2(-0.14, 0.12), 0.86, soft));
          float holes = round_(p, vec2(0.3, 0.28), 0.2, soft) + round_(p, vec2(-0.32, -0.2), 0.27, soft) + round_(p, vec2(0.22, -0.44), 0.13, soft) + round_(p, vec2(-0.28, 0.5), 0.12, soft);
          face = mix(face, vec3(0.72, 0.72, 0.6), min(1.0, holes) * 0.7);
          c = mix(c, face, round_(p, vec2(0.0), 1.0, soft) * uMoon.w);
        }
      }
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
      // A dark gradient would otherwise show its steps.
      gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0 * step(0.001, uMoon.w + uDisc.w);
    }`,
    side: THREE.BackSide, depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), m);
  mesh.name = "sky";
  mesh.frustumCulled = false;
  // Last of all solid things, so that only what is left of the picture gets painted.
  mesh.renderOrder = 9;
  return mesh;
}

const STARS = 460;
function stars(): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const way = new Float32Array(STARS * 3);
  const kind = new Float32Array(STARS * 2);
  for (let i = 0; i < STARS; i++) {
    const [a, up] = [hash2(i, 1, 91) * Math.PI * 2, 0.03 + 0.94 * hash2(i, 2, 91) ** 1.5];
    const flat = Math.sqrt(1 - up * up);
    way.set([Math.cos(a) * flat, up, Math.sin(a) * flat], i * 3);
    kind.set([1.3 + 2.1 * hash2(i, 3, 91) ** 4, hash2(i, 4, 91)], i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(way, 3));
  g.setAttribute("kind", new THREE.BufferAttribute(kind, 2));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: SHOWER, uShow: { value: 0 }, uSharp: { value: 1 } },
    vertexShader: `attribute vec2 kind;
    uniform float uTime, uShow, uSharp;
    varying float vShine;
    void main() {
      ${FAR_AWAY}
      gl_PointSize = kind.x * uSharp;
      vShine = uShow * smoothstep(0.03, 0.16, position.y) * (0.72 + 0.28 * sin(uTime * (0.8 + kind.y * 2.0) + kind.y * 40.0));
    }`,
    fragmentShader: `varying float vShine;
    void main() {
      gl_FragColor = vec4(vec3(0.94, 0.96, 1.0), vShine * (1.0 - smoothstep(0.3, 0.5, length(gl_PointCoord - 0.5))));
      #include <colorspace_fragment>
    }`,
    transparent: true, depthWrite: false,
  });
  const points = new THREE.Points(g, m);
  points.name = "stars";
  points.frustumCulled = false;
  points.renderOrder = -3;
  return points;
}

/** Clouds on a clear day, and so many more until the sky is closed. */
const CLOUDS = { few: 9, all: 34 };
/** Over real land they are so many times larger and farther away: they look the same, but the hills stay in front of them. */
const OVER_LAND = 8;
function clouds(): THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> {
  const puff = (r: number, at: [number, number, number]) => ({ geo: blob(3), color: C.cloud, at, scale: [1.3 * r, 0.62 * r, r] as [number, number, number] });
  const geo = build([puff(12, [0, 0, 0]), puff(9, [13, -1, 3]), puff(8, [-12, -1.5, -2]), puff(6.5, [4, 4, -3])]);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#e4f4fa", emissiveIntensity: 0.5, color: "#d6dde0", fog: false });
  return Object.assign(new THREE.InstancedMesh(geo, mat, CLOUDS.all), { name: "clouds" });
}
const CLOUD = { color: new THREE.Color("#d6dde0"), own: new THREE.Color("#e4f4fa") };
const o = new THREE.Object3D();
/** Lets the later clouds grow or shrink with the cover of the sky. */
function spreadClouds({ places, moved }: Crowd, cover: number): void {
  const many = CLOUDS.few + (CLOUDS.all - CLOUDS.few) * clamp((cover - 0.2) / 0.7, 0, 1);
  places.length = Math.min(CLOUDS.all, Math.ceil(many));
  for (let i = 0; i < places.length; i++) {
    const a = i < CLOUDS.few ? (i / CLOUDS.few) * Math.PI * 2 + hash2(i, 3) * 0.5 : i * 2.4 + hash2(i, 3) * 0.6;
    const r = 520 + hash2(i, 5) * 220;
    o.position.set(Math.cos(a) * r, i < CLOUDS.few ? 150 + hash2(i, 9) * 70 : 70 + hash2(i, 9) * 110, Math.sin(a) * r);
    o.rotation.y = a * 2;
    o.scale.setScalar((1.6 + hash2(i, 7) * 1.6) * (i < CLOUDS.few ? 1 : 1.35) * smoothstep(many - i));
    o.updateMatrix();
    (places[i] ??= new THREE.Matrix4()).copy(o.matrix);
  }
  moved();
}


// ---- rain and snow ---------------------------------------------------------------

const KINDS = ["rain", "snow"] as const;
/** Room around the camera that is full of drops or flakes. Whatever leaves it on one side comes back on the other. */
const ROOM = { rain: new THREE.Vector3(24, 16, 24), snow: new THREE.Vector3(24, 15, 24) };

/** Drops or flakes in one draw call. The graphics chip moves them all by itself, from here come only the way they have fallen and their number. */
function falling(kind: "rain" | "snow"): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const n = FALLING[kind];
  const seeds = new Float32Array(n * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = hash2(i, 7, kind === "rain" ? 95 : 96);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4));
  const room = ROOM[kind];
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHOWER, uRoom: { value: room }, uMid: { value: new THREE.Vector3() }, uMoved: { value: new THREE.Vector3() },
      uWay: { value: new THREE.Vector3(0, -1, 0) }, uTint: { value: new THREE.Color() }, uShow: { value: 0 },
    },
    vertexShader: `attribute vec4 seed;
    uniform vec3 uRoom, uMid, uMoved, uWay;
    uniform float uTime;
    varying vec2 vAt;
    varying float vShow;
    void main() {
      vAt = position.xy;
      vec3 p = mod(seed.xyz * uRoom + uMoved - uMid, uRoom) - uRoom * 0.5 + uMid;
      ${kind === "snow" ? "p.xz += vec2(sin(uTime * (0.7 + seed.w) + seed.x * 40.0), cos(uTime * (0.6 + seed.w) + seed.z * 40.0)) * 0.45;" : ""}
      vec4 mid = viewMatrix * vec4(p, 1.0);
      float far = max(0.5, -mid.z);
      // Neither right in front of the lens nor suddenly gone at the end of the room.
      vShow = smoothstep(1.2, 3.2, far) * (1.0 - smoothstep(uRoom.x * 0.4, uRoom.x * 0.62, length(mid.xyz)));
      ${
        kind === "rain"
          ? `vec3 way = mat3(viewMatrix) * uWay;
      vec2 side = normalize(vec2(-way.y, way.x) + vec2(1e-5, 0.0));
      mid.xyz += way * position.y * (0.3 + 0.25 * seed.w);
      mid.xy += side * position.x * max(0.009, far * 0.0013);`
          : "mid.xy += position.xy * max(0.026 + 0.034 * seed.w, far * 0.0028);"
      }
      gl_Position = projectionMatrix * mid;
    }`,
    fragmentShader: `uniform vec3 uTint;
    uniform float uShow;
    varying vec2 vAt;
    varying float vShow;
    void main() {
      float shape = ${kind === "rain" ? "(1.0 - abs(vAt.x)) * smoothstep(1.0, 0.2, abs(vAt.y))" : "1.0 - smoothstep(0.55, 1.0, length(vAt))"};
      gl_FragColor = vec4(uTint, shape * vShow * uShow);
      #include <colorspace_fragment>
    }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = kind;
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  mesh.visible = false;
  return mesh;
}

/** Seconds for which a ring of a drop on the ground can be seen. */
const RING_LIFE = 0.42;
/** Seconds between two looks at what can be heard around the camera. */
const LISTEN = 0.3;
/** Rings that drops leave on the ground in front of the camera. */
function rings(): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute("spot", new THREE.InstancedBufferAttribute(new Float32Array(FALLING.rings * 4), 4).setUsage(THREE.DynamicDrawUsage));
  const m = new THREE.ShaderMaterial({
    uniforms: { uNow: { value: 0 }, uTint: { value: new THREE.Color() }, uShow: { value: 0 } },
    vertexShader: `attribute vec4 spot;
    uniform float uNow;
    varying vec2 vAt;
    varying float vAge;
    void main() {
      vAt = position.xz;
      vAge = clamp((uNow - spot.w) / ${RING_LIFE.toFixed(2)}, 0.0, 1.0);
      gl_Position = projectionMatrix * viewMatrix * vec4(spot.xyz + position * (0.05 + 0.13 * vAge), 1.0);
    }`,
    fragmentShader: `uniform vec3 uTint;
    uniform float uShow;
    varying vec2 vAt;
    varying float vAge;
    void main() {
      float r = length(vAt);
      gl_FragColor = vec4(uTint, (1.0 - smoothstep(0.1, 0.3, abs(r - 0.68))) * (1.0 - vAge) * uShow);
      #include <colorspace_fragment>
    }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = "rings";
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.visible = false;
  return mesh;
}

const fall = new THREE.Vector3();
const ahead = new THREE.Vector3();

/** The same thing for another scene. What it is made of is there only once and stays for the whole visit. */
const again = <T extends THREE.Object3D>(name: string, make: () => T): T => forGood(name, make).clone();

/**
 * Sun, moon and sky, what falls from it, the fog and the lamps. It goes first, everything else in the scene is seen in this light.
 *
 * There are always the same two lights, one with shadows and one without, and there always is a fog. The shaders of all
 * materials are made for exactly that. So day and night, rain and fog only turn numbers up and down, and none of them ever
 * adds a light, takes one away or makes it invisible: the browser would have to make every shader anew.
 */
export function Sky({ world, terrain, decor }: { world: HoleWorld; terrain: Terrain; decor: Decor }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const kit = useMemo(
    () => ({
      sun: sunlight(), soft: new THREE.HemisphereLight(), dome: again("dome", dome), stars: again("stars", stars), clouds: crowd(again("clouds", clouds)),
      rain: again("rain", () => falling("rain")), snow: again("snow", () => falling("snow")), rings: again("rings", rings),
      seen: null as HoleWorld | null, drawn: -1, level: 0, cover: -1, drift: 0, next: 0, listen: 0, shadow: null as Detail["shadow"] | null,
    }),
    [],
  );
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    return () => {
      kit.sun.shadow.map?.dispose();
      kit.sun.dispose();
      kit.clouds.mesh.dispose();
      kit.seen = null;
      kit.drawn = -1;
    };
  }, [gl, kit]);

  /** Lamps of this hole. */
  const night = useMemo(() => {
    const spots = haloSpots(decor, terrain);
    const geo = bulbs(world, terrain, decor);
    const mat = forGood("bulbs", () => new THREE.MeshBasicMaterial({ color: "#ffcf73", transparent: true }));
    return { spots, halos: halos(spots), mat, bulbs: geo && Object.assign(new THREE.Mesh(geo, mat), { name: "bulbs" }), glass: lanternGlass(decor, terrain), map: null as THREE.DataTexture | null };
  }, [world, terrain, decor]);
  useEffect(
    () => () => {
      night.halos.geometry.dispose();
      night.bulbs?.geometry.dispose();
      night.glass?.geometry.dispose();
      night.map?.dispose();
      if (shared.uGlow.value === night.map) shared.uGlow.value = null;
      night.map = null;
    },
    [night],
  );

  useFrame(({ camera }, raw) => {
    const dt = Math.min(raw, 0.1);
    const { light, weather, overview } = useGame.getState();
    const now = detail();
    shared.uPattern.value = now.pattern;
    shared.uGloss.value = now.mirror;
    advance(light, weather, world, dt, kit.seen !== world);
    const cold = world.frozen || sky.snow > 0.1;
    sound.weather(Math.sqrt(sky.rain), (1 - 0.92 * sky.light.night) * (1 - 0.8 * Math.max(sky.rain, sky.snow)), world.wind.speed, sky.light.night, cold);
    kit.listen -= dt;
    if (kit.listen <= 0) {
      kit.listen = LISTEN;
      const e = camera.matrixWorld.elements;
      sound.surroundings(surroundingsOf(world, decor, { x: camera.position.x, y: -camera.position.z, z: camera.position.y, yaw: Math.atan2(e[10], -e[8]) }));
    }

    // --- sun, moon and shadows ------------------------------------------------
    if (kit.seen !== world) {
      kit.level = levelOf(world);
      // The light of the lamps on the ground is there from the first picture on, also by day. Nothing has to be made when night falls.
      const { w, h, x, y } = terrain.shore;
      shared.uGlow.value = night.map ??= lightMap(world, terrain, decor);
      shared.uGlowArea.value.set(x - 0.5, y - 0.5, w, h);
    }
    turnLight(kit.sun, world.box, kit.level);
    if (kit.drawn !== sky.drawn || kit.seen !== world || kit.shadow !== now.shadow) {
      kit.drawn = sky.drawn;
      kit.shadow = now.shadow;
      frameShadow(kit.sun, world, now.shadow, gl.capabilities.maxTextureSize);
      gl.shadowMap.needsUpdate = true;
      shadowsMoved(kit.sun);
    }
    kit.seen = world;
    kit.sun.color.copy(sky.sun);
    kit.sun.intensity = sky.strength;
    kit.sun.shadow.intensity = sky.fade;
    kit.soft.color.copy(sky.above);
    kit.soft.groundColor.copy(sky.below);
    kit.soft.intensity = sky.soft;

    // --- sky --------------------------------------------------------------------
    const closed = Math.min(1, Math.max(smoothstep((sky.cover - 0.2) / 0.75), smoothstep(sky.fog * 1.6)) * 1.06);
    const u = kit.dome.material.uniforms;
    u.uTop.value.copy(sky.top);
    u.uMiddle.value.copy(sky.middle);
    u.uHorizon.value.copy(sky.horizon);
    u.uGlowing.value.copy(sky.glow);
    (scene.background as THREE.Color | null)?.copy(sky.horizon);
    // Drawn a little lower than it shines, so that it can be seen above the trees.
    const flat = Math.hypot(SUN.x, SUN.z) || 1;
    const low = sky.facing === "sunrise" || sky.facing === "sunset";
    u.uDisc.value.set((SUN.x / flat) * 0.985, 0.17, (SUN.z / flat) * 0.985, low ? sky.light[sky.facing] * (1 - closed) : 0);
    const moon = moonAt(world);
    u.uMoon.value.set(Math.cos(moon) * Math.cos(MOON.up), Math.sin(MOON.up), -Math.sin(moon) * Math.cos(MOON.up), smoothstep((sky.light.night - 0.3) / 0.7) * (1 - closed));
    const shine = smoothstep((sky.light.night - 0.35) / 0.65) * (1 - closed) ** 1.5;
    kit.stars.visible = shine > 0.01;
    kit.stars.material.uniforms.uShow.value = shine;
    kit.stars.material.uniforms.uSharp.value = gl.getPixelRatio();
    if (kit.cover !== sky.cover) spreadClouds(kit.clouds, (kit.cover = sky.cover));
    kit.drift += dt * (0.0015 + world.wind.speed * 0.0004);
    kit.clouds.mesh.rotation.y = kit.drift;
    kit.clouds.mesh.position.set((world.view[0] + world.view[2]) / 2, world.land ? kit.level : 0, -(world.view[1] + world.view[3]) / 2);
    kit.clouds.mesh.scale.setScalar(world.land ? OVER_LAND : 1);
    kit.clouds.mesh.material.color.copy(CLOUD.color).multiply(sky.cloud);
    kit.clouds.mesh.material.emissive.copy(CLOUD.own).multiply(sky.cloud).multiplyScalar(1 + 0.45 * closed);
    // Under thick fog there is nothing left of them.
    kit.clouds.mesh.visible = sky.fog < 0.35;

    // --- fog --------------------------------------------------------------------
    const { focus, ball } = live;
    const px = world.hole.pin[0];
    const py = world.hole.pin[1];
    const fog = scene.fog as THREE.Fog | null;
    if (fog) {
      fog.color.copy(sky.horizon);
      fog.near = Math.max(away(camera, focus.x, focus.y, focus.z), overview ? Math.max(away(camera, px, py, focus.z), away(camera, ball.x, ball.y, ball.z)) : 0) + 16;
      fog.far = sightOf();
    }

    // --- rain and snow ------------------------------------------------------------
    camera.getWorldDirection(ahead);
    const wind = windVector(world.wind, WIND);
    const wx = wind[0];
    const wy = wind[1];
    for (const kind of KINDS) {
      const mesh = kit[kind];
      const amount = sky[kind];
      mesh.visible = amount > 0.01;
      if (!mesh.visible) continue;
      const { uniforms } = mesh.material;
      // Heavy drops give way to the wind much less than flakes.
      if (kind === "rain") fall.set(wx * 0.55, -13, -wy * 0.55);
      else fall.set(wx * 0.4, -1.5, -wy * 0.4);
      const moved = uniforms.uMoved.value as THREE.Vector3;
      const room = ROOM[kind];
      moved.addScaledVector(fall, dt);
      moved.set(moved.x % room.x, moved.y % room.y, moved.z % room.z);
      uniforms.uWay.value.copy(fall).normalize();
      uniforms.uMid.value.copy(camera.position).addScaledVector(ahead, room.x * 0.3);
      uniforms.uTint.value.copy(sky.flat).lerp(sky.horizon, kind === "rain" ? 0.25 : 0.05);
      uniforms.uShow.value = kind === "rain" ? 0.62 : 0.95;
      mesh.geometry.instanceCount = Math.ceil(FALLING[kind] * now.bits * clamp(amount, 0, 1));
    }
    const wet = kit.rings;
    wet.visible = sky.rain > 0.05;
    if (wet.visible) {
      const { uniforms } = wet.material;
      const spots = wet.geometry.getAttribute("spot") as THREE.InstancedBufferAttribute;
      const count = Math.ceil(FALLING.rings * now.bits * sky.rain);
      wet.geometry.instanceCount = count;
      uniforms.uNow.value = SHOWER.value;
      uniforms.uTint.value.copy(sky.flat);
      uniforms.uShow.value = 0.5;
      // Everybody gets a new place as soon as the old ring is gone. They start one after the other, so there are always some to be seen.
      const yaw = Math.atan2(-ahead.z, ahead.x);
      for (let i = 0; i < count; i++) {
        const age = SHOWER.value - spots.getW(i);
        if (age >= 0 && age < RING_LIFE * (1 + 0.6 * hash2(i, 5)) && spots.getW(i)) continue;
        const a = yaw + (Math.random() - 0.5) * 1.5;
        const r = 3.5 + 15 * Math.random() ** 1.4;
        const x = camera.position.x + Math.cos(a) * r;
        const y = -camera.position.z + Math.sin(a) * r;
        spots.setXYZW(i, x, terrain.floorAt(x, y) + 0.03, -y, SHOWER.value - (spots.getW(i) ? 0 : Math.random() * RING_LIFE) || 1e-3);
      }
      spots.needsUpdate = true;
    }

    // --- lamps --------------------------------------------------------------------
    const on = sky.lamps > 0.005;
    night.halos.visible = on;
    if (night.bulbs) night.bulbs.visible = on;
    if (!on) return;
    night.mat.opacity = sky.lamps;
    const pool = shared.uPool.value;
    pool.set(focus.x, focus.y, 0.13);
    const beam = shared.uBeam.value;
    const spots = night.halos.geometry.getAttribute("spot") as THREE.InstancedBufferAttribute;
    const height = terrain.floorAt(beam.x, beam.y) + 0.7;
    for (let k = 0; k < CART_LAMPS; k++) {
      const side = (k - 0.5) * 0.72;
      const c = Math.cos(beam.z);
      const s = Math.sin(beam.z);
      spots.setXYZW(spots.count - CART_LAMPS + k, beam.x + c * 1.42 - s * side, height, -(beam.y + s * 1.42 + c * side), 1.1 * beam.w);
    }
    spots.needsUpdate = true;
  });

  return (
    <>
      <primitive object={kit.sun} />
      <primitive object={kit.sun.target} />
      <primitive object={kit.soft} />
      <primitive object={kit.dome} />
      <primitive object={kit.stars} />
      <primitive object={kit.clouds.mesh} />
      <primitive object={kit.rain} />
      <primitive object={kit.snow} />
      <primitive object={kit.rings} />
      <primitive object={night.halos} />
      {night.bulbs && <primitive object={night.bulbs} />}
      {night.glass && <primitive object={night.glass} />}
    </>
  );
}
const WIND: Vec2 = [0, 0];
/** Metres from the camera to a place of the course. */
const away = ({ position: p }: THREE.Camera, x: number, y: number, z: number) => long(long(p.x - x, p.y - z), p.z + y);

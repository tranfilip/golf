"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Decor } from "@/game/decor";
import { groundShade } from "@/game/occlusion";
import { C } from "@/game/palette";
import { SHORE_SCALE, TURF_SCALE, type FlatMesh, type Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { SUN } from "./shadow";
import { breeze } from "./wind";

function geometry(m: FlatMesh, extra?: { name: string; data: Float32Array }): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(m.color, 3));
  if (extra) g.setAttribute(extra.name, new THREE.BufferAttribute(extra.data, 2));
  g.computeBoundingSphere();
  return g;
}

/** A map of numbers for the shaders, nothing of it is ever drawn as a picture. */
function dataTexture(data: Uint8Array, w: number, h: number, format: THREE.PixelFormat): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, format);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

type Maps = { shore: THREE.DataTexture; turf: THREE.DataTexture; area: THREE.Vector4 };

function groundMaps(world: HoleWorld, terrain: Terrain, decor: Decor): Maps {
  const { data, w, h, x, y } = terrain.shore;
  const shade = groundShade(world, decor, terrain.shore);
  const both = new Uint8Array(w * h * 2);
  for (let i = 0; i < w * h; i++) {
    both[2 * i] = data[i];
    both[2 * i + 1] = shade[i];
  }
  return {
    shore: dataTexture(both, w, h, THREE.RGFormat),
    turf: dataTexture(terrain.turf, w, h, THREE.RGBAFormat),
    area: new THREE.Vector4(x - 0.5, y - 0.5, w, h),
  };
}

const paint = (hex: string) => ({ value: new THREE.Color(hex) });
const share = (n: number) => n.toFixed(4);

/**
 * Everything on dry land. Fairways, greens, tees and bunkers are painted from the distance to their edges,
 * each with a light rim and its mowing or raking pattern, and a strip of sand runs along the water.
 */
function landMaterial(maps: Maps, along: number): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uAlong: { value: new THREE.Vector2(Math.cos(along), Math.sin(along)) },
      uArea: { value: maps.area }, uShore: { value: maps.shore }, uTurf: { value: maps.turf },
      uSemi: paint(C.semi), uFairway: paint(C.fairway), uFairwayRim: paint(C.fairwayRim), uFringe: paint(C.fringe),
      uGreen: paint(C.green), uGreenRim: paint(C.greenRim), uTee: paint(C.tee), uTeeRim: paint(C.teeRim),
      uSand: paint(C.sand), uSandShade: paint(C.sand2), uSandRim: paint(C.sandRim), uBeach: paint(C.beach), uBeachRim: paint(C.beachRim), uHaze: paint(C.haze),
    });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 tint;\nvarying vec4 vGround;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGround = vec4(position.x, -position.z, tint);");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec2 uAlong;
        uniform vec4 uArea;
        uniform sampler2D uShore, uTurf;
        uniform vec3 uSemi, uFairway, uFairwayRim, uFringe, uGreen, uGreenRim, uTee, uTeeRim, uSand, uSandShade, uSandRim, uBeach, uBeachRim, uHaze;
        varying vec4 vGround;
        // 1 inside of an edge, with one soft pixel.
        float within(float d) {
          float soft = max(0.02, fwidth(d));
          return 1.0 - smoothstep(-0.5 * soft, 0.5 * soft, d);
        }
        // -1 and 1 in turns, fading to 0 where the stripes would be thinner than a pixel.
        float stripe(float at, float wide) {
          float q = at / wide;
          float soft = max(0.001, fwidth(q));
          float tri = abs(fract(q * 0.5) * 2.0 - 1.0) - 0.5;
          return clamp(tri / soft, -1.0, 1.0) * (1.0 - smoothstep(0.35, 0.9, soft));
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 spot = (vGround.xy - uArea.xy) / uArea.zw;
        float known = step(0.0, min(min(spot.x, spot.y), min(1.0 - spot.x, 1.0 - spot.y)));
        vec4 turf = mix(vec4(6.0), (texture2D(uTurf, spot) * 255.0 - 128.0) / ${TURF_SCALE.toFixed(1)}, known);
        vec2 edge = texture2D(uShore, spot).rg;
        float bank = mix(2.0, 2.0 - edge.r * ${share(255 / SHORE_SCALE)}, known);
        float open = mix(1.0, edge.g, known);
        float f = dot(vGround.xy, uAlong);
        float w = dot(vGround.xy, vec2(-uAlong.y, uAlong.x));
        vec3 c = diffuseColor.rgb;
        c = mix(c, uSemi, within(turf.x - 3.0));
        c = mix(c, uFairwayRim, within(turf.x));
        c = mix(c, uFairway * (1.0 + stripe(w, 5.5) * 0.04), within(turf.x + 0.45));
        c = mix(c, uFringe, within(turf.y - 1.6));
        float beach = bank + sin(vGround.x * 1.1) * 0.07 + sin(vGround.y * 1.4 + 1.0) * 0.07;
        c = mix(c, uBeachRim, within(beach - 1.1));
        c = mix(c, uBeach, within(beach - 0.78));
        c = mix(c, uTeeRim, within(turf.w));
        c = mix(c, uTee * (1.0 + stripe(f, 1.3) * 0.035), within(turf.w + 0.3));
        c = mix(c, uSandRim, within(turf.z - 0.42));
        c = mix(c, uSandShade, within(turf.z));
        c = mix(c, uSand * (1.0 + stripe(turf.z, 0.34) * 0.022), within(turf.z + 0.4));
        c = mix(c, uGreenRim, within(turf.y));
        c = mix(c, uGreen * (1.0 + stripe(w, 1.7) * stripe(f, 1.7) * 0.026), within(turf.y + 0.3));
        c *= vGround.z * mix(vec3(0.50, 0.63, 0.62), vec3(1.0), open);
        diffuseColor.rgb = mix(c, uHaze, vGround.w);`,
      );
  };
  return mat;
}

/** The bottom under the water. It gets darker and greener with the depth all by itself, the water above sees to that. */
const bedMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true });

/**
 * Clear water: the deeper, the less of the bottom shows through. A white torn rim of foam along the bank,
 * a second broken line behind it, drifting ripples and glints of the sun. Flat colours only.
 */
function waterMaterial(maps: Maps): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ flatShading: true, transparent: true });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: breeze, uSun: { value: SUN }, uShore: { value: maps.shore }, uArea: { value: maps.area },
      uFoam: paint(C.foam), uShallow: paint(C.waterShallow), uWater: paint(C.water), uDeep: paint(C.waterDeep),
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 wet;\nuniform float uTime;\nvarying vec3 vSpot;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed.y += wet.x * (sin(uTime * 1.1 + position.x * 0.42 + position.z * 0.23) + sin(uTime * 0.83 - position.x * 0.19 + position.z * 0.47)) * 0.05;
        vSpot = vec3(position.x, -position.z, wet.y);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform vec3 uFoam, uShallow, uWater, uDeep, uSun;
        uniform vec4 uArea;
        uniform sampler2D uShore;
        varying vec3 vSpot;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float zig(float x) { return abs(fract(x) * 2.0 - 1.0); }
        // Corners instead of curves, like paper torn by hand.
        float torn(vec2 p) { return zig(p.x * 0.31 + p.y * 0.17) * 0.5 + zig(p.y * 0.43 - p.x * 0.11 + 0.3) * 0.3 + zig(p.x * 0.97 + p.y * 0.71) * 0.2; }
        // Short dashes that swim along the wind, each in a cell of its own.
        float dashes(vec2 p, float size, float speed, float share) {
          vec2 q = p / vec2(size * 2.6, size);
          float row = floor(q.y);
          q.x += uTime * speed + hash(vec2(row, 3.0)) * 7.0;
          vec2 id = floor(q);
          vec2 f = fract(q) - 0.5;
          float h = hash(id);
          float life = 0.5 + 0.5 * sin(uTime * (0.6 + h) + h * 40.0);
          float len = 0.40 * life * step(h, share);
          float bow = f.y - 0.10 * cos(f.x * 5.0) + (h - 0.5) * 0.4;
          vec2 soft = max(vec2(0.002), fwidth(q));
          float body = 1.0 - smoothstep(len - soft.x, len + soft.x, abs(f.x));
          float thin = 1.0 - smoothstep(0.05, 0.05 + soft.y, abs(bow));
          return body * thin * (1.0 - smoothstep(0.25, 0.7, soft.y));
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 spot = (vSpot.xy - uArea.xy) / uArea.zw;
        // Past the map the river simply goes on.
        float known = step(0.0, min(min(spot.x, spot.y), min(1.0 - spot.x, 1.0 - spot.y)));
        float bank = mix(8.0, texture2D(uShore, spot).r * ${share(255 / SHORE_SCALE)} - 2.0, known);
        float soft = max(0.02, fwidth(bank));
        float deep = vSpot.z;
        diffuseColor.rgb = mix(mix(uShallow, uWater, smoothstep(0.2, 1.3, deep)), uDeep, smoothstep(1.2, 3.1, deep));
        diffuseColor.a = mix(0.46, 0.85, 1.0 - exp(-deep * 0.8));
        float open = smoothstep(1.2, 2.2, bank);
        float glide = max(dashes(vSpot.xy, 1.7, 0.05, 0.30), dashes(vSpot.yx * vec2(0.96, 1.0) + 31.0, 3.1, -0.03, 0.2)) * open * 0.6;
        float tear = torn(vSpot.xy + vec2(sin(uTime * 0.31), cos(uTime * 0.27)) * 0.35);
        float rim = 0.24 + 0.62 * tear + 0.07 * sin(uTime * 1.1 + vSpot.x * 0.3);
        float edge = 1.0 - smoothstep(rim - soft * 0.5, rim + soft * 0.5, bank);
        float run = 1.35 + 0.8 * tear + 0.22 * sin(uTime * 0.55 + vSpot.x * 0.05);
        float wide = 0.17 * smoothstep(0.42, 0.7, torn(vSpot.yx * 1.3 + uTime * 0.03));
        float line = (1.0 - smoothstep(wide, wide + soft, abs(bank - run))) * step(0.01, wide) * min(1.0, 0.35 / soft);
        float foam = max(edge, line * 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, uShallow, glide);
        diffuseColor.a = max(diffuseColor.a, glide);
        diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, foam);
        diffuseColor.a = mix(diffuseColor.a, 1.0, foam);`,
      )
      .replace(
        "#include <opaque_fragment>",
        `// Facets that happen to mirror the sun flash up, more of them towards the horizon.
        vec3 eye = normalize(vViewPosition);
        vec3 sun = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
        vec2 cell = floor(vSpot.xy * vec2(0.9, 1.3));
        vec2 inside = fract(vSpot.xy * vec2(0.9, 1.3)) - 0.5;
        float spark = hash(cell);
        vec3 tilt = normalize(normal + (viewMatrix * vec4(spark - 0.5, 0.0, hash(cell + 7.0) - 0.5, 0.0)).xyz * 0.42);
        float glint = step(0.93, dot(reflect(-sun, tilt), eye)) * step(0.35, sin(uTime * (1.4 + spark) + spark * 50.0));
        glint *= step(abs(inside.x) + abs(inside.y) * 2.2, 0.32) * open;
        outgoingLight = mix(outgoingLight, uFoam, max(glint, foam * 0.85));
        diffuseColor.a = max(diffuseColor.a, glint);
        #include <opaque_fragment>`,
      );
  };
  return mat;
}

export function Ground({ world, terrain, decor }: { world: HoleWorld; terrain: Terrain; decor: Decor }) {
  const parts = useMemo(
    () => ({
      land: geometry(terrain.land, { name: "tint", data: terrain.land.tint }),
      bed: geometry(terrain.bed),
      water: geometry(terrain.water, { name: "wet", data: terrain.water.wet }),
      ribbons: geometry(terrain.ribbons),
    }),
    [terrain],
  );
  const mats = useMemo(() => {
    const maps = groundMaps(world, terrain, decor);
    const [a, b] = world.hole.line;
    return {
      shore: maps.shore,
      turf: maps.turf,
      land: landMaterial(maps, Math.atan2(b[1] - a[1], b[0] - a[0])),
      bed: bedMaterial(),
      water: waterMaterial(maps),
      ribbons: new THREE.MeshLambertMaterial({
        vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }),
    };
  }, [world, terrain, decor]);
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  useFrame((_, dt) => void (breeze.value += Math.min(dt, 0.1)));

  const wet = terrain.water.position.length > 0;
  return (
    <group>
      <mesh geometry={parts.land} material={mats.land} receiveShadow />
      {wet && <mesh geometry={parts.bed} material={mats.bed} receiveShadow />}
      {/* Before everything else that can be seen through: shadows and rings lie on the water. */}
      {wet && <mesh geometry={parts.water} material={mats.water} renderOrder={-1} />}
      {terrain.ribbons.position.length > 0 && <mesh geometry={parts.ribbons} material={mats.ribbons} receiveShadow />}
    </group>
  );
}

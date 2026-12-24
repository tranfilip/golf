"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { C } from "@/game/palette";
import { SHORE_SCALE, TURF_SCALE, type SoftMesh, type Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { SUN } from "./shadow";
import { groundWeather, shared, SHOWER } from "./skylight";
import { breeze } from "./wind";

function geometry(m: SoftMesh, extra?: { name: string; data: Float32Array }): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(m.color, 3));
  if (extra) g.setAttribute(extra.name, new THREE.BufferAttribute(extra.data, 2));
  g.setIndex(new THREE.BufferAttribute(m.position.length < 3 * 65536 ? Uint16Array.from(m.index) : m.index, 1));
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

/** What differs from hole to hole. The materials stay, so that nothing has to be compiled again in the middle of a round. */
type Maps = {
  uShore: { value: THREE.DataTexture | null };
  uTurf: { value: THREE.DataTexture | null };
  uArea: { value: THREE.Vector4 };
  /** Way of the first shot, the stripes of the mower follow it. */
  uAlong: { value: THREE.Vector2 };
};

const paint = (hex: string) => ({ value: new THREE.Color(hex) });
const share = (n: number) => n.toFixed(4);

/**
 * Everything on dry land. Fairways, greens, tees and bunkers are painted from the distance to their edges,
 * each with a light rim and its mowing or raking pattern, and a strip of sand runs along the water.
 */
function landMaterial(maps: Maps): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      ...maps,
      uSemi: paint(C.semi), uFairway: paint(C.fairway), uFairwayRim: paint(C.fairwayRim), uFringe: paint(C.fringe),
      uGreen: paint(C.green), uGreenRim: paint(C.greenRim), uTee: paint(C.tee), uTeeRim: paint(C.teeRim),
      uSand: paint(C.sand), uSandShade: paint(C.sand2), uSandRim: paint(C.sandRim), uBeach: paint(C.beach), uBeachRim: paint(C.beachRim), uHaze: paint(C.haze),
    });
    groundWeather(s);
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
        // 1 inside of an edge, d metres away, with one soft pixel. How large a pixel is has to be asked only once for each distance.
        float within(float d, float sharp) { return clamp(0.5 - d * sharp, 0.0, 1.0); }
        // -1 and 1 in turns, fading to 0 where the stripes would be thinner than a pixel.
        float stripe(float at, float wide, float pixel) {
          float soft = max(0.001, pixel / wide);
          float tri = abs(fract(at / wide * 0.5) * 2.0 - 1.0) - 0.5;
          return clamp(tri / soft, -1.0, 1.0) * clamp((0.9 - soft) * 1.8, 0.0, 1.0);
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
        // Along the first shot and across it.
        vec2 lane = vec2(dot(vGround.xy, uAlong), dot(vGround.xy, vec2(-uAlong.y, uAlong.x)));
        float beach = bank + sin(vGround.x * 1.1) * 0.07 + sin(vGround.y * 1.4 + 1.0) * 0.07;
        vec4 sharp = 1.0 / max(vec4(0.02), fwidth(turf));
        vec3 pixel = fwidth(vec3(lane, beach));
        float shore = 1.0 / max(0.02, pixel.z);
        vec3 c = diffuseColor.rgb;
        c = mix(c, uSemi, within(turf.x - 3.0, sharp.x));
        c = mix(c, uFairwayRim, within(turf.x, sharp.x));
        c = mix(c, uFairway * (1.0 + stripe(lane.y, 5.5, pixel.y) * 0.04), within(turf.x + 0.45, sharp.x));
        c = mix(c, uFringe, within(turf.y - 1.6, sharp.y));
        c = mix(c, uBeachRim, within(beach - 1.1, shore));
        c = mix(c, uBeach, within(beach - 0.78, shore));
        c = mix(c, uTeeRim, within(turf.w, sharp.w));
        c = mix(c, uTee * (1.0 + stripe(lane.x, 1.3, pixel.x) * 0.035), within(turf.w + 0.3, sharp.w));
        c = mix(c, uSandRim, within(turf.z - 0.42, sharp.z));
        c = mix(c, uSandShade, within(turf.z, sharp.z));
        c = mix(c, uSand * (1.0 + stripe(turf.z, 0.34, 1.0 / sharp.z) * 0.022), within(turf.z + 0.4, sharp.z));
        c = mix(c, uGreenRim, within(turf.y, sharp.y));
        c = mix(c, uGreen * (1.0 + stripe(lane.y, 1.7, pixel.y) * stripe(lane.x, 1.7, pixel.x) * 0.026), within(turf.y + 0.3, sharp.y));
        // Metres to the closest grass that somebody takes care of. Neither puddles nor snow stay lying there.
        float tended = min(turf.y, turf.w);
        if (uWet > 0.0) c = soaked(c, vGround.xy, smoothstep(0.6, 2.2, min(tended, turf.z)), max(pixel.x, pixel.y));
        if (uSnow > 0.0) c = snowed(c, vGround.xy, smoothstep(0.4, 3.2, min(tended, turf.x)) * smoothstep(0.0, 1.2, beach));
        c *= vGround.z * mix(vec3(0.50, 0.63, 0.62), vec3(1.0), open);
        diffuseColor.rgb = mix(c, mix(uHaze, vec3(0.93, 0.97, 1.0), uSnow * 0.7), vGround.w);`,
      )
      .replace("#include <emissivemap_fragment>", "if (uLamps > 0.0) totalEmissiveRadiance += diffuseColor.rgb * lamplight(vGround.xy);");
  };
  return mat;
}

/** Paths, roads and streams: thin strips on top of the land. */
function ribbonMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (s) => {
    groundWeather(s);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSpot;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSpot = vec2(position.x, -position.z);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSpot;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 pixel = fwidth(vSpot);
        if (uWet > 0.0) diffuseColor.rgb = soaked(diffuseColor.rgb, vSpot, 1.0, max(pixel.x, pixel.y));
        if (uSnow > 0.0) diffuseColor.rgb = snowed(diffuseColor.rgb, vSpot, 0.55);`,
      )
      .replace("#include <emissivemap_fragment>", "if (uLamps > 0.0) totalEmissiveRadiance += diffuseColor.rgb * lamplight(vSpot);");
  };
  return mat;
}

/** The bottom under the water. It gets darker and greener with the depth all by itself, the water above sees to that. */
const bedMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true });

/**
 * Clear water: the deeper, the less of the bottom shows through. A white wavy rim of foam along the bank,
 * a second broken line behind it, drifting ripples and glints of the sun.
 */
function waterMaterial(maps: Maps): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ transparent: true });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: breeze, uSun: { value: SUN }, uShore: maps.uShore, uArea: maps.uArea, uOwn: shared.uOwn, uWet: shared.uWet, uShower: SHOWER,
      uFoam: paint(C.foam), uShallow: paint(C.waterShallow), uWater: paint(C.water), uDeep: paint(C.waterDeep),
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 wet;\nuniform float uTime;\nvarying vec3 vSpot;")
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        // Two waves that cross. They are drawn steeper than they are, so that the light plays on them.
        vec2 swell = uTime * vec2(1.1, 0.83) + position.x * vec2(0.42, -0.19) + position.z * vec2(0.23, 0.47);
        vec2 fall = cos(swell);
        objectNormal = normalize(vec3(-dot(fall, vec2(0.42, -0.19)) * wet.x * 0.13, 1.0, -dot(fall, vec2(0.23, 0.47)) * wet.x * 0.13));`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed.y += wet.x * (sin(swell.x) + sin(swell.y)) * 0.05;
        vSpot = vec3(position.x, -position.z, wet.y);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime, uWet, uShower;
        uniform vec3 uFoam, uShallow, uWater, uDeep, uSun, uOwn;
        uniform vec4 uArea;
        uniform sampler2D uShore;
        varying vec3 vSpot;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        // Three rows of waves on top of each other, between 0 and 1.
        float wavy(vec2 p) { return 0.5 + 0.5 * dot(cos(vec3(p.x * 1.95 + p.y * 1.07, p.y * 2.7 - p.x * 0.69 + 1.9, p.x * 6.1 + p.y * 4.46)), vec3(0.5, 0.3, 0.2)); }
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
        float tear = wavy(vSpot.xy + vec2(sin(uTime * 0.31), cos(uTime * 0.27)) * 0.35);
        float rim = 0.24 + 0.62 * tear + 0.07 * sin(uTime * 1.1 + vSpot.x * 0.3);
        float edge = 1.0 - smoothstep(rim - soft * 0.5, rim + soft * 0.5, bank);
        float run = 1.35 + 0.8 * tear + 0.22 * sin(uTime * 0.55 + vSpot.x * 0.05);
        float wide = 0.17 * smoothstep(0.42, 0.7, wavy(vSpot.yx * 1.3 + uTime * 0.03));
        float line = (1.0 - smoothstep(wide, wide + soft, abs(bank - run))) * step(0.01, wide) * min(1.0, 0.35 / soft);
        float foam = max(edge, line * 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, uShallow, glide);
        diffuseColor.a = max(diffuseColor.a, glide);
        if (uWet > 0.0) {
          // Every drop leaves a ring on the water.
          vec2 cell = vSpot.xy * 1.15;
          float own = hash(floor(cell));
          float age = fract(uShower * 1.25 + own);
          float ring = 1.0 - smoothstep(0.03, 0.09, abs(length(fract(cell) - 0.5 - (vec2(own, hash(floor(cell) + 9.0)) - 0.5) * 0.4) - age * 0.3));
          ring *= (1.0 - age) * uWet * (1.0 - smoothstep(0.08, 0.5, fwidth(cell.x) + fwidth(cell.y)));
          diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, ring * 0.55);
          diffuseColor.a = max(diffuseColor.a, ring * 0.7);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, foam);
        diffuseColor.a = mix(diffuseColor.a, 1.0, foam);`,
      )
      .replace(
        "#include <opaque_fragment>",
        `// Places that happen to mirror the sun flash up, more of them towards the horizon.
        vec3 eye = normalize(vViewPosition);
        vec3 sun = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
        vec2 cell = floor(vSpot.xy * vec2(0.9, 1.3));
        vec2 inside = fract(vSpot.xy * vec2(0.9, 1.3)) - 0.5;
        float spark = hash(cell);
        vec3 tilt = normalize(normal + (viewMatrix * vec4(spark - 0.5, 0.0, hash(cell + 7.0) - 0.5, 0.0)).xyz * 0.42);
        float glint = step(0.93, dot(reflect(-sun, tilt), eye)) * step(0.35, sin(uTime * (1.4 + spark) + spark * 50.0));
        glint *= (1.0 - smoothstep(0.24, 0.3, length(inside * vec2(1.0, 2.1)))) * open;
        glint *= 1.0 - uWet;
        outgoingLight = mix(outgoingLight, uFoam * uOwn, max(glint, foam * 0.85));
        diffuseColor.a = max(diffuseColor.a, glint);
        #include <opaque_fragment>`,
      );
  };
  return mat;
}

export function Ground({ world, terrain, banks }: { world: HoleWorld; terrain: Terrain; banks: Uint8Array }) {
  const parts = useMemo(
    () => ({
      land: geometry(terrain.land, { name: "tint", data: terrain.land.tint }),
      bed: geometry(terrain.bed),
      water: geometry(terrain.water, { name: "wet", data: terrain.water.wet }),
      ribbons: geometry(terrain.ribbons),
    }),
    [terrain],
  );
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  const { maps, mats } = useMemo(() => {
    const maps: Maps = { uShore: { value: null }, uTurf: { value: null }, uArea: { value: new THREE.Vector4() }, uAlong: { value: new THREE.Vector2() } };
    return {
      maps,
      mats: {
        land: landMaterial(maps),
        bed: bedMaterial(),
        water: waterMaterial(maps),
        ribbons: ribbonMaterial(),
      },
    };
  }, []);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  useLayoutEffect(() => {
    const { w, h, x, y } = terrain.shore;
    const [shore, turf] = [dataTexture(banks, w, h, THREE.RGFormat), dataTexture(terrain.turf, w, h, THREE.RGBAFormat)];
    const [a, b] = world.hole.line;
    const along = Math.atan2(b[1] - a[1], b[0] - a[0]);
    maps.uShore.value = shore;
    maps.uTurf.value = turf;
    maps.uArea.value.set(x - 0.5, y - 0.5, w, h);
    maps.uAlong.value.set(Math.cos(along), Math.sin(along));
    return () => {
      shore.dispose();
      turf.dispose();
    };
  }, [world, terrain, banks, maps]);
  useFrame((_, dt) => void (breeze.value += Math.min(dt, 0.1)));

  const wet = terrain.water.position.length > 0;
  return (
    <group>
      {/* After all that stands on it: whatever is hidden behind a tree or a wall does not have to be painted. */}
      <mesh geometry={parts.land} material={mats.land} receiveShadow renderOrder={2} />
      {wet && <mesh geometry={parts.bed} material={mats.bed} receiveShadow renderOrder={2} />}
      {/* Before everything else that can be seen through: shadows and rings lie on the water. */}
      {wet && <mesh geometry={parts.water} material={mats.water} renderOrder={-1} />}
      {terrain.ribbons.position.length > 0 && <mesh geometry={parts.ribbons} material={mats.ribbons} receiveShadow renderOrder={1} />}
    </group>
  );
}

"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { tonesOf, type Tone } from "@/game/look";
import { C } from "@/game/palette";
import { FRAY, SHORE_SCALE, TURF_SCALE, type SoftMesh, type Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { grain } from "./grain";
import { detail } from "./quality";
import { SUN } from "./shadow";
import { groundWeather, shared, SHOWER } from "./skylight";
import { breeze } from "./wind";

function geometry(m: SoftMesh, extra: Record<string, Float32Array> = {}): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(m.color, 3));
  for (const [name, data] of Object.entries(extra)) g.setAttribute(name, new THREE.BufferAttribute(data, data.length / (m.position.length / 3)));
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
  /** Way of the first shot, the stripes of the tee lie across it. */
  uAlong: { value: THREE.Vector2 };
  /** 1 where the ponds are covered with ice. */
  uFrozen: { value: number };
};

/** Tones that the shaders mix themselves, with the names they have there. */
const INKS = {
  uSemi: "semi", uFairway: "fairway", uFairwayRim: "fairwayRim", uFringe: "fringe", uGreen: "green", uGreenRim: "greenRim", uTee: "tee", uTeeRim: "teeRim",
  uSand: "sand", uSandShade: "sandShade", uSandRim: "sandRim", uBeach: "beach", uBeachRim: "beachRim", uHaze: "haze",
  uFoam: "foam", uShallow: "waterShallow", uWater: "water", uDeep: "waterDeep",
} as const satisfies Record<string, Tone>;
type Inks = Record<keyof typeof INKS, { value: THREE.Color }>;
const names = Object.keys(INKS) as (keyof typeof INKS)[];
const newInks = () => Object.fromEntries(names.map((k) => [k, { value: new THREE.Color(C[INKS[k]]) }])) as Inks;
const share = (n: number) => n.toFixed(4);

/** What the shaders of land and paths have in common. */
const PAINT = /* glsl */ `
  // 1 inside of an edge and 0 outside, in between it runs from one to the other over 'wide' metres on both sides.
  float within(float d, float wide, float pixel) {
    wide = max(wide, pixel * 0.6);
    return 1.0 - smoothstep(-wide, wide, d);
  }
  // Noise between about -0.4 and 0.4, 'size' is the side of the square in metres after which it repeats.
  vec4 noise(vec2 p, float size) { return texture2D(uGrain, p / size) - 0.5; }`;

/**
 * Everything on dry land. Fairways, greens, tees and bunkers are painted from the distance to their edges, and none of
 * these edges is a line: one kind of grass grows into the next. On top of the plain colours lie the stripes of the mower,
 * patches, clumps and blades or the waves and grains of the sand. A strip of sand runs along the water.
 */
function landMaterial(maps: Maps, inks: Inks): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, maps, inks);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 tint;\nattribute float lane;\nvarying vec4 vGround;\nvarying vec2 vLay;")
      // The second number tells how level the ground is, water does not stay on a slope.
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGround = vec4(position.x, -position.z, tint);\nvLay = vec2(lane, normal.y);");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec2 uAlong;
        uniform float uFrozen;
        uniform vec4 uArea;
        uniform sampler2D uShore, uTurf;
        uniform vec3 uSemi, uFairway, uFairwayRim, uFringe, uGreen, uGreenRim, uTee, uTeeRim, uSand, uSandShade, uSandRim, uBeach, uBeachRim, uHaze;
        varying vec4 vGround;
        varying vec2 vLay;
        ${PAINT}
        // -1 and 1 in turns, fading to 0 where the stripes would be thinner than a pixel.
        float stripe(float at, float wide, float pixel) {
          float soft = max(0.05, pixel / wide);
          float tri = abs(fract(at / wide * 0.5) * 2.0 - 1.0) - 0.5;
          return clamp(tri / soft, -1.0, 1.0) * clamp((0.9 - soft) * 1.8, 0.0, 1.0);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 at = vGround.xy;
        vec2 spot = (at - uArea.xy) / uArea.zw;
        float known = step(0.0, min(min(spot.x, spot.y), min(1.0 - spot.x, 1.0 - spot.y)));
        // Metres to the edges of the fairway, the green, the sand and the tee.
        vec4 turf = mix(vec4(6.0), (texture2D(uTurf, spot) * 255.0 - 128.0) / ${TURF_SCALE.toFixed(1)}, known);
        vec2 edge = texture2D(uShore, spot).rg;
        float bank = mix(2.0, 2.0 - edge.r * ${share(255 / SHORE_SCALE)}, known);
        float open = mix(1.0, edge.g, known);
        // Along the first shot and across it.
        vec2 way = vec2(dot(at, uAlong), dot(at, vec2(-uAlong.y, uAlong.x)));
        vec4 pixel = fwidth(turf);
        vec4 step_ = fwidth(vec4(at, vLay.x, bank));
        float grid = max(step_.x, step_.y);

        // The same noise three times: patches of a meadow, clumps of grass, single blades and grains.
        vec4 broad = noise(at, 73.0);
        vec4 mid = noise(vec2(at.x * 0.8 - at.y * 0.6, at.x * 0.6 + at.y * 0.8), 9.3);
        vec4 fine = vec4(0.0);
        if (uPattern > 0.25) fine = noise(way.yx, 2.4);
        // Blades reach over every edge, here more of them and there fewer.
        float ruffle = mid.r * 0.7 + mid.g * 0.3 + fine.a * 0.3;

        // Rough: patches of yellow and of deep green, coarse and uneven. Fields of corn, which are not green, have less of them.
        float tone = broad.r * 0.9 + mid.r * 0.6;
        float lush = clamp(0.35 + (diffuseColor.g - diffuseColor.r) * 6.0, 0.35, 1.0);
        lush *= 1.0 - 0.75 * uFrozen;
        vec3 c = diffuseColor.rgb * mix(vec3(1.0), mix(vec3(0.76, 0.92, 0.98), mix(vec3(1.15, 1.06, 0.76), vec3(1.0), uFrozen), clamp(0.5 + tone * 1.15, 0.0, 1.0)), lush);
        c *= 0.95 + (tone * 0.62 + mid.g * 0.3) * lush + mid.a * 0.32 + fine.a * 0.36;
        if (turf.x < 5.5) {
          // Every step closer to the fairway the grass gets shorter and more even.
          c = mix(c, uSemi * (1.0 + tone * 0.2 + mid.g * 0.09 + mid.a * 0.12 + fine.a * 0.22), within(turf.x - 2.7 + ruffle * 1.6, 1.3, pixel.x));
          vec3 lawn = uFairway * mix(vec3(0.84, 0.905, 0.85), vec3(1.05, 1.035, 0.98), 0.5 + 0.5 * stripe(vLay.x + fine.b * 0.1, 5.0, step_.z));
          lawn *= 1.0 + tone * 0.12 + mid.a * 0.05 + fine.a * 0.17;
          c = mix(c, mix(lawn, uFairwayRim, 0.3 * smoothstep(-1.1, -0.1, turf.x)), within(turf.x + ruffle * 0.45, 0.32, pixel.x));
        }
        if (turf.y < 2.6) c = mix(c, uFringe * (1.0 + tone * 0.08 + fine.a * 0.15), within(turf.y - 1.5 + ruffle * 0.5, 0.35, pixel.y));

        float grains = fine.b * 0.24 - 0.13 * smoothstep(0.24, 0.36, fine.b) + mid.r * 0.1;
        // Small waves that the wind has left in the sand.
        float waves = 0.0;
        if (uPattern > 0.25 && (turf.z < 0.5 || bank < 1.4)) {
          float swell = dot(at, vec2(0.83, 0.56)) * 10.5 + mid.r * 7.0 + broad.r * 14.0;
          waves = sin(swell + 0.7 * sin(swell)) * (1.0 - smoothstep(0.1, 0.32, grid));
        }
        float beach = 2.0;
        if (bank < 1.98) {
          // Up a cliff there is rock instead of it.
          beach = bank + 3.0 * (1.0 - smoothstep(0.3, 0.5, vLay.y)) + sin(at.x * 1.1) * 0.07 + sin(at.y * 1.4 + 1.0) * 0.07 + ruffle * 0.16;
          c = mix(c, uBeachRim * (1.0 + fine.a * 0.2), within(beach - 1.15, 0.3, step_.w));
          c = mix(c, uBeach * (1.0 + grains + waves * 0.018), within(beach - 0.78, 0.12, step_.w));
        }

        // Share of ground that is kept short and dry.
        float neat = 0.0;
        if (turf.w < 1.8) {
          c = mix(c, uFringe * (0.96 + fine.a * 0.2), 0.75 * within(turf.w - 0.75 + ruffle * 0.4, 0.4, pixel.w));
          vec3 deck = uTee * mix(vec3(0.875, 0.925, 0.87), vec3(1.04, 1.03, 0.98), 0.5 + 0.5 * stripe(way.x + fine.b * 0.05, 1.3, grid));
          deck *= 1.0 + mid.r * 0.06 + fine.a * 0.13;
          neat = within(turf.w + ruffle * 0.16, 0.13, pixel.w);
          c = mix(c, mix(deck, uTeeRim, 0.4 * smoothstep(-0.7, -0.05, turf.w)), neat);
        }

        // Sand: grains and waves, and a darker rim in the shade of the grass.
        if (turf.z < 1.2) {
          float rim = 1.0 - smoothstep(0.0, 1.25, mid.r * 0.7 - turf.z);
          vec3 sand = mix(uSand * (1.0 + grains + waves * 0.045 * (1.0 - rim * 0.6)), uSandShade * (1.0 + grains * 1.2), rim * 0.9);
          c = mix(c, uSandRim * (1.0 + fine.a * 0.24), 0.7 * within(turf.z - 0.42 + ruffle * 0.3, 0.26, pixel.z));
          c = mix(c, sand, within(turf.z - 0.03 + mid.g * 0.1 + fine.a * 0.1, 0.07, pixel.z));
        }

        // The green is the smoothest place of all: no stripes, only a breath of a second tone.
        if (turf.y < 0.6) {
          vec3 velvet = uGreen * (0.985 + broad.r * 0.08 + mid.r * 0.06 + fine.a * 0.075 + fine.b * 0.05);
          velvet *= mix(vec3(0.985, 1.0, 1.0), vec3(1.015, 1.0, 0.97), 0.5 + broad.r + mid.r * 0.4);
          float putt = within(turf.y + ruffle * 0.14, 0.15, pixel.y);
          c = mix(c, mix(velvet, uGreenRim, 0.45 * smoothstep(-0.75, -0.1, turf.y)), putt);
          neat = max(neat, putt);
        }

        // Metres to the closest grass that somebody takes care of. Neither puddles nor snow stay lying there.
        float tended = min(turf.y, turf.w);
        if (uWet > 0.0) c = soaked(c, at, smoothstep(0.6, 2.2, min(tended, turf.z)) * smoothstep(0.3, 1.4, beach) * smoothstep(0.985, 0.997, vLay.y), mid.r, grid);
        if (uSnow > 0.0) c = snowed(c, at, smoothstep(0.4, 3.2, min(tended, turf.x)) * smoothstep(0.0, 1.2, beach));
        vec3 shaded = vGround.z * mix(vec3(0.50, 0.63, 0.62), vec3(1.0), open);
        c *= shaded;
        bottom *= shaded;
        diffuseColor.rgb = mix(c, mix(uHaze, vec3(0.93, 0.97, 1.0), uSnow * 0.7), vGround.w);`,
      )
      .replace("#include <emissivemap_fragment>", "if (uLamps > 0.0) totalEmissiveRadiance += diffuseColor.rgb * lamplight(at);")
      .replace("#include <opaque_fragment>", "if (uWet > 0.0) outgoingLight = glossy(outgoingLight, at, mix(0.42, 0.3, neat) * (1.0 - vGround.w), fine, normal, normalize(vViewPosition), grid);\n#include <opaque_fragment>");
    // Last, so that it stands before everything that makes use of it.
    groundWeather(s);
  };
  return mat;
}

/** Paths, roads and streams: thin strips on top of the land. Their edges are frayed by the shader, pixel by pixel. */
function ribbonMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    // An edge may cover a part of a pixel. The picture itself has to stay solid, or the page would shine through.
    alphaToCoverage: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 edge;\nvarying vec2 vSpot;\nvarying vec3 vEdge;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSpot = vec2(position.x, -position.z);\nvEdge = vec3(edge, normal.y);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vSpot;\nvarying vec3 vEdge;\n${PAINT}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float grid = max(fwidth(vSpot.x), fwidth(vSpot.y));
        vec4 mid = noise(vSpot, 6.1);
        vec4 fine = vec4(0.0);
        if (uPattern > 0.25) fine = noise(vSpot.yx, 1.7);
        // Grass creeps over the edge in some places, in others gravel has rolled into it.
        float inside = vEdge.x - ${FRAY.toFixed(2)} + (mid.r * 0.34 + fine.r * 0.05 + fine.b * 0.05) * vEdge.y;
        float kept = vEdge.x > 8.0 ? 1.0 : 1.0 - within(inside, 0.07, max(grid, fwidth(vEdge.x)));
        if (kept < 0.02) discard;
        diffuseColor.a = kept;
        diffuseColor.rgb *= 1.0 + (mid.r * 0.2 + fine.g * 0.13 + fine.b * 0.2 - 0.12 * smoothstep(0.24, 0.36, fine.b)) * (0.35 + 0.65 * vEdge.y);
        if (uWet > 0.0) diffuseColor.rgb = soaked(diffuseColor.rgb, vSpot, vEdge.x > 8.0 ? 0.0 : smoothstep(0.985, 0.997, abs(vEdge.z)), mid.r, grid);
        if (uSnow > 0.0) diffuseColor.rgb = snowed(diffuseColor.rgb, vSpot, 0.55);`,
      )
      .replace("#include <emissivemap_fragment>", "if (uLamps > 0.0) totalEmissiveRadiance += diffuseColor.rgb * lamplight(vSpot);")
      .replace("#include <opaque_fragment>", "if (uWet > 0.0) outgoingLight = glossy(outgoingLight, vSpot, 0.6, fine, normal, normalize(vViewPosition), grid);\n#include <opaque_fragment>");
    groundWeather(s);
  };
  return mat;
}

/** The bottom under the water. It gets darker and greener with the depth all by itself, the water above sees to that. */
const bedMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true });

/**
 * Clear water: the deeper, the less of the bottom shows through. A white wavy rim of foam along the bank,
 * a second broken line behind it, drifting ripples and glints of the sun.
 */
function waterMaterial(maps: Maps, inks: Inks): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ transparent: true });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: breeze, uSun: { value: SUN }, uShore: maps.uShore, uArea: maps.uArea, uOwn: shared.uOwn, uWet: shared.uWet, uGloss: shared.uGloss, uShower: SHOWER,
      uFrozen: maps.uFrozen, uGrain: { value: grain() }, uMirror: shared.uMirror, uFoam: inks.uFoam, uShallow: inks.uShallow, uWater: inks.uWater, uDeep: inks.uDeep,
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 wet;\nuniform float uTime, uFrozen;\nvarying vec3 vSpot;")
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        // Two waves that cross. They are drawn steeper than they are, so that the light plays on them.
        vec2 swell = uTime * vec2(1.1, 0.83) + position.x * vec2(0.42, -0.19) + position.z * vec2(0.23, 0.47);
        vec2 fall = cos(swell) * (1.0 - uFrozen);
        objectNormal = normalize(vec3(-dot(fall, vec2(0.42, -0.19)) * wet.x * 0.13, 1.0, -dot(fall, vec2(0.23, 0.47)) * wet.x * 0.13));`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed.y += wet.x * (sin(swell.x) + sin(swell.y)) * 0.05 * (1.0 - uFrozen);
        vSpot = vec3(position.x, -position.z, wet.y);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime, uWet, uShower, uFrozen, uGloss;
        uniform vec3 uFoam, uShallow, uWater, uDeep, uSun, uOwn, uMirror;
        uniform vec4 uArea;
        uniform sampler2D uShore, uGrain;
        varying vec3 vSpot;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        vec4 grained(vec2 p, float size, float pixel) { return textureLod(uGrain, p / size, log2(max(1.0, pixel * 256.0 / size))) - 0.5; }
        /** Cracks run where two kinds of noise are the same, thin and pale. */
        float crack(float n, float wide, float pixel) { return (1.0 - smoothstep(wide * 0.4, wide + pixel * 0.02, abs(n))) * (1.0 - smoothstep(0.12, 0.6, pixel)); }
        /** Ice in place of the water: clear and blue over deep places, milky at the bank, with cracks and drifts of snow on it. */
        vec3 frozen(vec2 p, float deep, float bank, float pixel) {
          vec4 broad = grained(p, 37.0, pixel);
          vec4 mid = grained(vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8), 11.0, pixel);
          vec4 fine = grained(p.yx, 2.3, pixel);
          vec3 c = mix(uShallow, uWater, smoothstep(0.3, 1.3, deep + mid.r));
          c = mix(c, uDeep, smoothstep(1.1, 3.0, deep + broad.r * 1.6) * 0.75);
          c *= 1.0 + mid.g * 0.12 + fine.r * 0.07;
          float lines = max(crack(broad.r - 0.02 + mid.r * 0.16, 0.007, pixel), crack(broad.g + 0.05 + mid.g * 0.2, 0.005, pixel) * 0.7);
          c = mix(c, vec3(0.93, 0.98, 1.0), lines * 0.75);
          // Skates and the wind have left fine scratches.
          c += vec3(0.06, 0.07, 0.08) * smoothstep(0.22, 0.36, fine.a);
          float drift = smoothstep(0.1, 0.24, broad.r * 0.7 + mid.r * 0.5 + fine.r * 0.08) * 0.85;
          drift = max(drift, 1.0 - smoothstep(0.35, 1.3, bank + mid.r * 1.6 + fine.r * 0.3));
          return mix(c, vec3(0.93, 0.97, 1.0), drift);
        }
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
        float pixel = max(fwidth(vSpot.x), fwidth(vSpot.y));
        diffuseColor.rgb = mix(mix(uShallow, uWater, smoothstep(0.2, 1.3, deep)), uDeep, smoothstep(1.2, 3.1, deep));
        diffuseColor.a = mix(0.46, 0.85, 1.0 - exp(-deep * 0.8));
        float open = smoothstep(1.2, 2.2, bank);
        float glide = 0.0;
        if (uGloss > 0.25) glide = max(dashes(vSpot.xy, 1.7, 0.05, 0.30), dashes(vSpot.yx * vec2(0.96, 1.0) + 31.0, 3.1, -0.03, 0.2)) * open * 0.6;
        float tear = wavy(vSpot.xy + vec2(sin(uTime * 0.31), cos(uTime * 0.27)) * 0.35);
        float rim = 0.24 + 0.62 * tear + 0.07 * sin(uTime * 1.1 + vSpot.x * 0.3);
        float edge = 1.0 - smoothstep(rim - soft * 0.5, rim + soft * 0.5, bank);
        float run = 1.35 + 0.8 * tear + 0.22 * sin(uTime * 0.55 + vSpot.x * 0.05);
        float wide = 0.17 * smoothstep(0.42, 0.7, wavy(vSpot.yx * 1.3 + uTime * 0.03));
        float line = (1.0 - smoothstep(wide, wide + soft, abs(bank - run))) * step(0.01, wide) * min(1.0, 0.35 / soft);
        float foam = max(edge, line * 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, uShallow, glide);
        diffuseColor.a = max(diffuseColor.a, glide);
        if (uWet > 0.0 && uGloss > 0.25) {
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
        diffuseColor.a = mix(diffuseColor.a, 1.0, foam);
        if (uFrozen > 0.5) {
          foam = 0.0;
          diffuseColor = vec4(frozen(vSpot.xy, deep, bank, pixel), 1.0);
        }`,
      )
      .replace(
        "#include <opaque_fragment>",
        `// Places that happen to mirror the sun flash up, more of them towards the horizon.
        vec3 eye = normalize(vViewPosition);
        vec3 sun = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
        float glint = 0.0;
        if (uGloss > 0.25) {
          vec2 cell = floor(vSpot.xy * vec2(0.9, 1.3));
          vec2 inside = fract(vSpot.xy * vec2(0.9, 1.3)) - 0.5;
          float spark = hash(cell);
          vec3 tilt = normalize(normal + (viewMatrix * vec4(spark - 0.5, 0.0, hash(cell + 7.0) - 0.5, 0.0)).xyz * 0.42);
          glint = step(0.93, dot(reflect(-sun, tilt), eye)) * step(0.35, sin(uTime * (1.4 + spark) + spark * 50.0));
          glint *= (1.0 - smoothstep(0.24, 0.3, length(inside * vec2(1.0, 2.1)))) * open;
          // On a sea they would only be noise where they get smaller than a pixel.
          glint *= (1.0 - uWet) * (1.0 - uFrozen) * (1.0 - smoothstep(0.7, 1.5, pixel));
        }
        if (uFrozen > 0.5) {
          // It mirrors the sky towards the horizon and shines where the sun stands.
          float low = 1.0 - clamp(dot(normal, eye), 0.0, 1.0);
          outgoingLight = mix(outgoingLight, uMirror, 0.55 * low * low * low);
          outgoingLight += directionalLights[0].color * pow(max(0.0, dot(reflect(-sun, normal), eye)), 60.0) * 0.12;
        }
        outgoingLight = mix(outgoingLight, uFoam * uOwn, max(glint, foam * 0.85));
        diffuseColor.a = max(diffuseColor.a, glint);
        #include <opaque_fragment>`,
      );
  };
  return mat;
}

/** The models of the ground for all levels of detail, one after the other in a single list of faces. */
function allLevels(land: THREE.BufferGeometry, coarse: Uint32Array[]): THREE.BufferGeometry {
  const full = land.index!.array;
  const lists = [full, ...coarse];
  const all = new (full.constructor as typeof Uint16Array)(lists.reduce((n, l) => n + l.length, 0));
  land.userData.levels = lists.map((l, i) => {
    const start = lists.slice(0, i).reduce((n, before) => n + before.length, 0);
    all.set(l, start);
    return { start, count: l.length };
  });
  return land.setIndex(new THREE.BufferAttribute(all, 1));
}

export function Ground({ world, terrain, banks, coarse }: { world: HoleWorld; terrain: Terrain; banks: Uint8Array; coarse: Uint32Array[] }) {
  const parts = useMemo(
    () => ({
      land: allLevels(geometry(terrain.land, { tint: terrain.land.tint, lane: terrain.land.lane }), coarse),
      bed: geometry(terrain.bed),
      water: geometry(terrain.water, { wet: terrain.water.wet }),
      ribbons: geometry(terrain.ribbons, { edge: terrain.ribbons.edge }),
    }),
    [terrain, coarse],
  );
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  const { maps, inks, mats } = useMemo(() => {
    const maps: Maps = { uShore: { value: null }, uTurf: { value: null }, uArea: { value: new THREE.Vector4() }, uAlong: { value: new THREE.Vector2() }, uFrozen: { value: 0 } };
    const inks = newInks();
    return {
      maps, inks,
      mats: {
        land: landMaterial(maps, inks),
        bed: bedMaterial(),
        water: waterMaterial(maps, inks),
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
    maps.uFrozen.value = world.frozen ? 1 : 0;
    const tones = tonesOf(world.course.theme);
    for (const k of names) inks[k].value.set(tones[INKS[k]]);
    return () => {
      shore.dispose();
      turf.dispose();
    };
  }, [world, terrain, banks, maps, inks]);
  useFrame((_, dt) => {
    breeze.value += Math.min(dt, 0.1);
    const { start, count } = parts.land.userData.levels[detail().ground];
    parts.land.setDrawRange(start, count);
  });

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

"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { CREEP, FRAY, NEAR_EDGE, SHORE_SCALE } from "@/game/edges";
import { tonesOf, type Tone } from "@/game/look";
import { C } from "@/game/palette";
import { APRON } from "@/game/surface";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { forgetLaid, layShadows, readsLaid } from "./baked";
import { forGood, takeOff } from "./chip";
import { LIFT, SWELL } from "./foam";
import { grain } from "./grain";
import { groundOf, mapsOf } from "./groundwork";
import { detail } from "./quality";
import { SUN } from "./shadow";
import { groundWeather, shared, SHOWER, sky } from "./skylight";
import { blow, cast, dressGrass, fields, grassInks, NEVER, SHADED, SWARD, wind } from "./sward";
import { breeze } from "./wind";

/** What differs from hole to hole, see sward.ts, and the way of the first shot: the stripes of the tee lie across it. */
type Maps = typeof fields & { uAlong: { value: THREE.Vector2 } };

/** Tones that the shaders mix themselves, with the names they have there. */
const INKS = {
  uFairway: "fairway", uFringe: "fringe", uGreen: "green", uGreenRim: "greenRim", uTee: "tee",
  uSand: "sand", uSandShade: "sandShade", uSandRim: "sandRim", uBeach: "beach", uBeachRim: "beachRim", uBed: "bed",
  uFoam: "foam", uShallow: "waterShallow", uWater: "water", uDeep: "waterDeep",
} as const satisfies Record<string, Tone>;
type Inks = Record<keyof typeof INKS, { value: THREE.Color }>;
const names = Object.keys(INKS) as (keyof typeof INKS)[];
const newInks = () => Object.fromEntries(names.map((k) => [k, { value: new THREE.Color(C[INKS[k]]) }])) as Inks;
const share = (n: number) => n.toFixed(4);
/** The sea around a volcano stays water, every pool and stream above this height is lava. */
const SEA = 0.6;
/** How many layers the grass has right now. */
const layers = { uShells: { value: 4 } };

/** What the shaders of land and paths have in common. */
const PAINT = /* glsl */ `
  // 1 inside of an edge and 0 outside, in between it runs from one to the other over 'wide' metres on both sides.
  float within(float d, float wide, float pixel) {
    wide = max(wide, pixel * 0.6);
    return 1.0 - smoothstep(-wide, wide, d);
  }
  // Noise between about -0.4 and 0.4, 'size' is the side of the square in metres after which it repeats.
  vec4 noise(vec2 p, float size) { return texture2D(uGrain, p / size) - 0.5; }`;

/** What land and bed have in common: both paint the same bank, so nobody can tell where one of them ends and the other begins. */
const STRAND = /* glsl */ `
  uniform vec3 uBeach, uBeachRim;
  // The grass thins out into dry earth, then comes a narrow strip of sand, and next to the water it is dark and wet.
  // 'beach' are uneven metres from the water, 'bank' the true ones, both negative in it.
  vec3 strand(vec3 c, float beach, float bank, float grains, float blades, float pixel) {
    c = mix(c, uBeachRim * (1.0 + blades * 0.2), 0.85 * within(beach - 1.0, 0.5, pixel));
    c = mix(c, uBeach * (1.0 + grains), within(beach - 0.6, 0.38, pixel));
    return c * mix(vec3(1.0), vec3(0.83, 0.8, 0.74), 1.0 - smoothstep(-0.1, 0.45, bank + (beach - bank) * 0.4));
  }
  // Under water the sand gives way to whatever lies further out, 'far' metres from the bank.
  float deepening(float far, float mid, float broad) { return smoothstep(0.3, 2.4, far + mid * 1.2 + broad * 0.8); }
  // Ground in the shade of bushes and trees.
  const vec3 SHADED = vec3(${SHADED});`;

/**
 * Everything on dry land. Fairways, greens, tees and bunkers are painted from the distance to their edges, on top of the
 * plain colours lie the stripes of the mower, patches and clumps or the waves and grains of the sand. A strip of sand runs
 * along the water and goes on below it.
 *
 * Every edge is a clean cut, and there the grass gets higher by a step. First cut, rough and tall grass stand on the ground
 * in layers: for each of them the shader looks where the way to the eye goes through it and whether there is a blade. So
 * they hide what lies behind them, their edge is seen from the side, and it throws a soft shadow onto the lawn.
 */
function landMaterial(maps: Maps, inks: Inks): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, maps, inks, grassInks, wind, cast, layers);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 tint;\nattribute float lane;\nvarying vec4 vGround, vUp;\nvarying vec2 vLay;")
      // The second number tells how level the ground is, water does not stay on a slope.
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGround = vec4(position.x, -position.z, tint);\nvLay = vec2(lane, normal.y);\nvUp = vec4(normal, position.y);");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec2 uAlong;
        uniform vec3 uFairway, uFringe, uGreen, uGreenRim, uTee, uSand, uSandShade, uSandRim, uBed, uCast;
        uniform float uShells;
        varying vec4 vGround, vUp;
        varying vec2 vLay;
        ${SWARD}
        ${PAINT}
        ${STRAND}
        // The map has one point for each metre. A spline through them leaves no corner in an edge, however close one looks.
        vec4 smoothly(vec2 at) {
          vec2 p = at - uArea.xy - 0.5;
          vec2 i = floor(p);
          vec2 f = p - i;
          vec2 b = f * f * (3.0 * f - 6.0) + 4.0;
          vec2 d = f * f * f;
          vec2 c = 1.0 + 3.0 * (f + f * f - d);
          vec2 a = 6.0 - b - c - d;
          vec2 low = (i - 0.5 + b / (a + b)) / uArea.zw;
          vec2 high = (i + 1.5 + d / (c + d)) / uArea.zw;
          vec2 k = (a + b) / 6.0;
          return mix(
            mix(textureLod(uTurf, high, 0.0), textureLod(uTurf, vec2(low.x, high.y), 0.0), k.x),
            mix(textureLod(uTurf, vec2(high.x, low.y), 0.0), textureLod(uTurf, low, 0.0), k.x), k.y);
        }
        // For each kind of edge the middle of the strip in which it matters, and half of its width.
        const vec4[2] NEAR_EDGE = vec4[2](${[0, 1].map((i) => `vec4(${NEAR_EDGE.map((e) => share(e[i])).join(", ")})`).join(", ")});
        // 1 past an edge and 0 before it. Clean, but never sharper than a pixel.
        float past(float d, float pixel) { float wide = max(0.022, pixel * 0.7); return smoothstep(-wide, wide, d); }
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
        // Metres to the edges of the fairway, the green, the sand and the tee. Only near one of them anybody could tell a
        // spline from straight lines, everywhere else a single sample is enough.
        vec4 turf = metres(textureLod(uTurf, spot, 0.0));
        if (any(lessThan(abs(turf - NEAR_EDGE[0]), NEAR_EDGE[1]))) turf = metres(smoothly(at));
        turf = mix(vec4(6.0), turf, known);
        vec4 edge = texture2D(uShore, spot);
        float bank = mix(2.0, bankOf(edge), known);
        float open = mix(1.0, edge.g, known);
        // Along the first shot and across it.
        vec2 way = vec2(dot(at, uAlong), dot(at, vec2(-uAlong.y, uAlong.x)));
        vec4 pixel = fwidth(turf);
        vec4 step_ = fwidth(vec4(at, vLay.x, bank));
        float grid = max(step_.x, step_.y);
        vec2 right = dFdx(at);
        vec2 down = dFdy(at);

        // The same noise three times: patches of a meadow, clumps of grass, single blades and grains.
        vec4 broad = noise(at, 73.0);
        vec4 mid = noise(vec2(at.x * 0.8 - at.y * 0.6, at.x * 0.6 + at.y * 0.8), 9.3);
        vec4 fine = vec4(0.0);
        if (uPattern > 0.0) fine = noise(way.yx, 2.4) * min(1.0, uPattern * 2.0);

        // How much of the long grass there is here. It thins out towards paths, woods and the water, and at the rim of the map.
        vec2 rim = min(spot, 1.0 - spot) * uArea.zw;
        float grows = known * smoothstep(-0.1, 0.7, roomOf(edge)) * smoothstep(0.9, 1.7, bank) * smoothstep(0.0, 40.0, min(rim.x, rim.y));
        float rough = roughOf(turf);
        float cut = cutOf(turf);
        float near = max(max(pixel.x, pixel.y), max(pixel.z, pixel.w));
        float inRough_ = past(rough, near);
        float tone = broad.r * 0.9 + mid.r * 0.6;
        vec3 meadow = roughTone(broad, mid);
        float grains = fine.b * 0.24 - 0.13 * smoothstep(0.24, 0.36, fine.b) + mid.r * 0.1;
        // Small waves that the wind has left in the sand.
        float waves = 0.0;
        if (uPattern > 0.0 && (turf.z < 0.5 || bank < 1.4)) {
          float swell = dot(at, vec2(0.83, 0.56)) * 10.5 + mid.r * 7.0 + broad.r * 14.0;
          waves = sin(swell + 0.7 * sin(swell)) * (1.0 - smoothstep(0.1, 0.32, grid)) * min(1.0, uPattern * 2.0);
        }
        // Share of ground that is kept short and dry.
        float neat = 0.0;

        // From here to the eye the way leads through the layers of the grass. They come first and from the top down: most of the
        // time they hide all that lies below them, and nobody has to work that out. 'left' is the share that still shines through.
        vec3 grass = vec3(0.0);
        float left = 1.0;
        if (grows > 0.0 && cut > -1.4) {
          vec3 eye = cameraPosition - vec3(at.x, vUp.w, -at.y);
          vec3 up = normalize(vUp.xyz);
          float rise = dot(eye, up);
          vec3 flat_ = eye - up * rise;
          float away = length(eye);
          vec2 lean = vec2(flat_.x, -flat_.z) / max(rise, 0.13 * away);
          float wild = smoothstep(-0.25, 0.35, tallOf(edge) + mid.r * 0.8);
          float high = ROUGH_HIGH * (1.0 + 1.4 * wild);
          vec2 reach = lean * high;
          vec4 ahead = mix(vec4(6.0), metres(textureLod(uTurf, (at + reach - uArea.xy) / uArea.zw, 0.0)), known);
          vec3 straw = tallTone(broad, mid);
          // Between real blades it is dark, that is what makes them stand out.
          float dark = depthAt(away);
          float gust = gustAt(at);
          float swaying = 1.0 + (gust - 0.5) * length(uWind) * mix(0.1, 0.34, wild);
          // The edge of a layer reaches up to that of the next one, or all of them would be seen as thin lines.
          float roughAhead = roughOf(ahead);
          float roughStep = max(near, abs(roughAhead - rough) / uShells * 0.75);
          float cutStep = max(near, abs(cutOf(ahead) - cut) / uShells * 0.75);
          // On most of the way there is no edge anywhere near.
          bool amid = min(rough, roughAhead) > max(0.6, roughStep * 0.7);
          // Far away the layers melt into one even tone.
          float blur = smoothstep(0.02, 0.3, grid);
          float size = mix(2.7, 4.6, wild);
          float level = log2(256.0 / size * sqrt(length(right) * length(down))) - 0.4;
          vec2 bend = uWind * (0.3 + 0.7 * gust) * high * mix(0.35, 0.9, wild);
          float thick = smoothstep(0.0, 0.8, grows);
          vec3 semi = uSemi * (0.96 + tone * 0.13);
          for (float i = ceil(uShells) - 1.0; i > -0.5; i--) {
            float t = min(1.0, (i + 1.0) / uShells);
            float inRough = 1.0;
            float stand = thick;
            if (!amid) {
              vec4 there = mix(turf, ahead, t);
              float far = roughOf(there);
              float inCut = cutOf(there);
              inRough = past(far, roughStep);
              // The edge of a thick lawn is round, not square.
              stand *= max(inRough * (1.0 - 0.34 * exp(-max(far, 0.0) / 0.07)), past(inCut, cutStep) * SEMI_SHARE * (1.0 - 0.3 * exp(-max(inCut, 0.0) / 0.05)));
            }
            vec2 q = at + reach * t - bend * t * t;
            vec4 blade = textureLod(uGrain, q / size, level) - 0.5;
            float tip = stand * (0.86 + blade.a * 0.75 + blade.b * 0.45 + mid.g * 0.12);
            float cover = smoothstep(t - 0.5 / uShells - 0.3 * blur, t + 0.16 / uShells + 0.1 * blur, tip) * min(1.0, grows * 2.0);
            if (cover <= 0.0) continue;
            float up_ = t / max(stand, 0.25);
            vec3 tone_ = mix(semi, meadow, inRough);
            // From afar one sees the ears and, in the clumps, the green between the stalks.
            tone_ = mix(tone_, mix(straw * (0.9 + blade.b * 0.5), uTall3, smoothstep(0.6, 1.0, up_) * (0.26 + 0.5 * blade.a)), wild * smoothstep(-0.05, 0.5, up_ + mid.r * 0.5));
            tone_ *= mix(1.0, dark, mix(0.4, 1.0, inRough)) * mix(0.7, 1.13, min(up_, 1.0)) * (1.0 + blade.a * 0.42 * (1.0 - 0.4 * blur)) * swaying;
            grass += tone_ * cover * left;
            left *= 1.0 - cover;
            if (left < 0.004) break;
          }
        }

        vec3 c = vec3(0.0);
        if (left >= 0.004) {
          if (inRough_ > 0.0) {
            // Woods, fields, marshes and the land beyond the map: coarse and uneven. Fields of corn, which are not green, less so.
            float lush = clamp(0.35 + (diffuseColor.g - diffuseColor.r) * 6.0, 0.35, 1.0);
            lush *= 1.0 - 0.75 * uFrozen;
            c = diffuseColor.rgb * mix(vec3(1.0), mix(vec3(0.76, 0.92, 0.98), mix(vec3(1.08, 1.04, 0.84), vec3(1.0), uFrozen), clamp(0.5 + tone * 1.15, 0.0, 1.0)), lush);
            c *= 0.95 + (tone * 0.62 + mid.g * 0.3) * lush + mid.a * 0.32 + fine.a * 0.36;
            // At the foot of the blades it is dark. Farther away one only sees them from above.
            c = mix(c, meadow * mix(0.55, 0.86, smoothstep(0.04, 0.5, grid)), grows);
          }
          // Short grass: every kind has its own even tone and ends in a clean line.
          c = mix(c, uSemi * (0.94 + tone * 0.13 + mid.a * 0.1 + fine.a * 0.2), 1.0 - inRough_);
          if (turf.x < 0.6) {
            vec3 lawn = uFairway * mix(vec3(0.89, 0.93, 0.9), vec3(1.03, 1.02, 0.99), 0.5 + 0.5 * stripe(vLay.x + fine.b * 0.1, 5.0, step_.z));
            lawn *= 1.0 + tone * 0.12 + mid.a * 0.05 + fine.a * 0.17;
            c = mix(c, lawn, 1.0 - past(turf.x, pixel.x));
          }
          if (turf.y < 2.2) c = mix(c, uFringe * (1.0 + tone * 0.08 + fine.a * 0.15), 1.0 - past(turf.y - ${APRON.toFixed(2)}, pixel.y));
          if (turf.w < 0.6) {
            vec3 deck = uTee * mix(vec3(0.91, 0.945, 0.91), vec3(1.03, 1.02, 0.99), 0.5 + 0.5 * stripe(way.x + fine.b * 0.05, 1.3, grid));
            deck *= 1.0 + mid.r * 0.06 + fine.a * 0.13;
            neat = 1.0 - past(turf.w, pixel.w);
            c = mix(c, deck, neat);
          }

          // Sand: grains and waves, and a darker rim in the shade of the grass.
          if (turf.z < 0.6) {
            float shaded_ = 1.0 - smoothstep(0.0, 1.25, mid.r * 0.7 - turf.z);
            vec3 sand = mix(uSand * (1.0 + grains + waves * 0.045 * (1.0 - shaded_ * 0.6)), uSandShade * (1.0 + grains * 1.2), shaded_ * 0.9);
            // The lip of the turf, wherever the grass around it is short.
            c = mix(c, uSandRim * (1.0 + fine.a * 0.24), 0.55 * (1.0 - past(turf.z - 0.16, pixel.z)));
            c = mix(c, sand, 1.0 - past(turf.z, pixel.z));
          }

          // The green is the smoothest place of all: no stripes, only a breath of a second tone.
          if (turf.y < 0.6) {
            vec3 velvet = uGreen * (0.985 + broad.r * 0.08 + mid.r * 0.06 + fine.a * 0.075 + fine.b * 0.05);
            velvet *= mix(vec3(0.985, 1.0, 1.0), vec3(1.015, 1.0, 0.97), 0.5 + broad.r + mid.r * 0.4);
            float putt = 1.0 - past(turf.y, pixel.y);
            c = mix(c, mix(velvet, uGreenRim, 0.3 * smoothstep(-0.3, -0.08, turf.y)), putt);
            neat = max(neat, putt);
          }

          // Nothing of this reaches further than a few steps from the edge of the long grass.
          if (grows > 0.0 && inRough_ < 1.0 && cut > -2.5 - near) {
            // Whatever stands higher takes the sun from the lawn next to it, and right at its foot it is always a little darker.
            vec4 sunward = mix(vec4(6.0), metres(textureLod(uTurf, (at + uCast.xy * ROUGH_HIGH - uArea.xy) / uArea.zw, 0.0)), known);
            float soft = 0.05 + near * 0.5;
            float inCut_ = past(cut, near);
            float dark = max(smoothstep(-soft, soft, roughOf(sunward)) * (1.0 - inRough_), smoothstep(-soft, soft, cutOf(mix(turf, sunward, SEMI_SHARE))) * (1.0 - inCut_) * 0.8) * uCast.z * 0.42;
            float foot = max(exp(min(0.0, rough) / 0.13) * (1.0 - inRough_), 0.6 * exp(min(0.0, cut) / 0.07) * (1.0 - inCut_));
            // The light from the sky does not get everywhere either: along the rough the lawn is a little darker, even from far away.
            float corner = max(0.0, 1.0 + rough * 0.4) * (1.0 - inRough_);
            c *= 1.0 - grows * (max(dark, 0.0) + 0.2 * foot + 0.13 * corner * corner);
          }
        }
        c = c * left + grass;

        // The bank comes last, whatever grows there ends at the water. The strip is wider here and narrower there, and next to a
        // green there is hardly any of it. Up a cliff there is rock instead.
        float beach = 2.0;
        if (bank < 2.4) {
          float steep = 3.0 * (1.0 - smoothstep(0.3, 0.5, vLay.y));
          beach = bank + steep + broad.r * 0.45 + mid.r * 0.5 + mid.g * 0.08 + fine.a * 0.12 + neat * 0.35 * smoothstep(0.0, 0.5, bank);
          c = strand(c, beach, bank + steep, grains + waves * 0.018, fine.a, step_.w);
          if (bank < 0.0) c = mix(c, uBed * (1.0 + mid.r * 0.16 + mid.g * 0.12 + fine.b * 0.1), deepening(-bank, mid.r, broad.r));
        }

        // Metres to the closest grass that somebody takes care of. Neither puddles nor snow stay lying there.
        float tended = min(turf.y, turf.w);
        if (uWet > 0.0) c = soaked(c, at, smoothstep(0.6, 2.2, min(tended, turf.z)) * smoothstep(0.3, 1.4, beach) * smoothstep(0.985, 0.997, vLay.y), mid.r, grid);
        if (uSnow > 0.0) c = snowed(c, at, smoothstep(0.4, 3.2, min(tended, turf.x)) * smoothstep(0.0, 1.2, beach));
        // Crests are dry and light, hollows moist and dark. On a lawn that somebody takes care of there is less of that.
        vec3 shaded = (mix(1.0, vGround.z, smoothstep(0.0, 1.2, bank)) + vGround.w * (1.0 - 0.45 * neat) * vec3(0.34, 0.25, 0.18)) * mix(SHADED, vec3(1.0), open);
        // The shadow map ends beside the hole. Trees and houses further away throw their shade to the side that lies away from the sun.
        #ifdef USE_SHADOWMAP
          vec2 off = abs(vDirectionalShadowCoord[0].xy - 0.5);
          float beyond = clamp(max(off.x, off.y) * 30.0 - 14.0, 0.0, 1.0) * known * uCast.z;
          if (beyond > 0.0) {
            // Two of them in a row make it longer. They hang together even when the sun is low.
            vec2 cast_ = uCast.xy * min(1.8, 3.0 / length(uCast.xy));
            vec2 sunny = vec2(textureLod(uShore, (at + cast_ - uArea.xy) / uArea.zw, 0.0).g, textureLod(uShore, (at + cast_ * 2.0 - uArea.xy) / uArea.zw, 0.0).g);
            shaded *= mix(vec3(1.0), vec3(0.4, 0.47, 0.54), beyond * smoothstep(0.04, 0.46, 1.0 - min(sunny.x, sunny.y)));
          }
        #endif
        c *= shaded;
        bottom *= shaded;
        diffuseColor.rgb = c;`,
      )
      .replace("#include <emissivemap_fragment>", "if (uLamps > 0.0) totalEmissiveRadiance += diffuseColor.rgb * lamplight(at);")
      .replace("#include <opaque_fragment>", "if (uWet > 0.0) outgoingLight = glossy(outgoingLight, at, mix(0.42, 0.3, neat), fine, normal, normalize(vViewPosition), grid);\n#include <opaque_fragment>");
    readsLaid(s, "vLay.y");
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
        if (uPattern > 0.0) fine = noise(vSpot.yx, 1.7) * min(1.0, uPattern * 2.0);
        // Grass creeps over the edge in some places, in others gravel has rolled into it.
        float inside = vEdge.x - ${FRAY.toFixed(2)} + (mid.r * ${CREEP} + fine.r * 0.05 + fine.b * 0.05) * vEdge.y;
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

/**
 * The bottom under the water. Next to the bank it is the same sand as on the land, further out sand, stones and weed. It
 * gets darker and greener with the depth all by itself, the water above sees to that.
 */
function bedMaterial(maps: Maps, inks: Inks): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uShore: maps.uShore, uArea: maps.uArea, uBeach: inks.uBeach, uBeachRim: inks.uBeachRim });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBed;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBed = vec3(position.x, -position.z, normal.y);");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec4 uArea;
        uniform sampler2D uShore;
        varying vec3 vBed;
        ${PAINT}
        ${STRAND}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 at = vBed.xy;
        vec2 spot = (at - uArea.xy) / uArea.zw;
        float known = step(0.0, min(min(spot.x, spot.y), min(1.0 - spot.x, 1.0 - spot.y)));
        vec2 edge = texture2D(uShore, spot).rg;
        // Metres into the water.
        float bank = mix(4.0, edge.r * ${share(255 / SHORE_SCALE)} - 2.0, known);
        float grid = max(fwidth(at.x), fwidth(at.y));
        vec4 broad = noise(at, 73.0);
        vec4 mid = noise(vec2(at.x * 0.8 - at.y * 0.6, at.x * 0.6 + at.y * 0.8), 9.3);
        vec4 fine = vec4(0.0);
        if (uPattern > 0.0) fine = noise(at, 2.4) * min(1.0, uPattern * 2.0);
        float grains = fine.b * 0.24 - 0.13 * smoothstep(0.24, 0.36, fine.b) + mid.r * 0.1;
        vec3 c = diffuseColor.rgb * (1.0 + mid.r * 0.16 + mid.g * 0.12 + fine.b * 0.1);
        float steep = 3.0 * (1.0 - smoothstep(0.3, 0.5, vBed.z));
        float beach = min(steep - bank, steep + 0.3);
        c = mix(c, strand(c, beach, steep - bank, grains, fine.a, grid), 1.0 - deepening(bank, mid.r, broad.r));
        if (uWet > 0.0) c = soaked(c, at, 0.0, mid.r, grid);
        diffuseColor.rgb = c * mix(vec3(1.0), mix(SHADED, vec3(1.0), edge.g), known * (1.0 - smoothstep(0.5, 3.0, bank)));`,
      )
      .replace("#include <emissivemap_fragment>", "if (uLamps > 0.0) totalEmissiveRadiance += diffuseColor.rgb * lamplight(at);")
      .replace("#include <opaque_fragment>", "if (uWet > 0.0) outgoingLight = glossy(outgoingLight, at, 0.42 * (1.0 - smoothstep(0.0, 0.5, bank)), fine, normal, normalize(vViewPosition), grid);\n#include <opaque_fragment>");
    groundWeather(s);
  };
  return mat;
}

/**
 * Clear water: the deeper, the less of the bottom shows through. How far a pixel is away from the bank tells the shader
 * everything about it. Right at the bank the water is as clear as glass, then come light shallows and at last the deep
 * tones, without a line anywhere. A thin band of foam sways along the bank, and a few small flecks of it drift on the water.
 *
 * Ice and lava are the same material: a number tells which of them it is, so there is never another shader to be made.
 */
function waterMaterial(maps: Maps, inks: Inks): THREE.MeshLambertMaterial {
  // Next to the bank it lies on faces of the land.
  const mat = new THREE.MeshLambertMaterial({ transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: breeze, uSun: { value: SUN }, uShore: maps.uShore, uArea: maps.uArea, uOwn: shared.uOwn, uWet: shared.uWet, uGloss: shared.uGloss, uShower: SHOWER,
      uFrozen: maps.uFrozen, uMolten: maps.uMolten, uGrain: { value: grain() }, uMirror: shared.uMirror, uFoam: inks.uFoam, uShallow: inks.uShallow, uWater: inks.uWater, uDeep: inks.uDeep,
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 wet;\nuniform float uTime, uFrozen, uMolten;\nvarying vec4 vSpot;\nvarying float vHot;")
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        // Two waves that cross. They are drawn steeper than they are, so that the light plays on them.
        vec2 swell = ${SWELL};
        vHot = step(uMolten, position.y);
        float still = (1.0 - uFrozen) * (1.0 - vHot);
        vec2 fall = cos(swell) * still * max(wet.x, 0.0);
        objectNormal = normalize(vec3(-dot(fall, vec2(0.42, -0.19)) * 0.13, 1.0, -dot(fall, vec2(0.23, 0.47)) * 0.13));`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed.y += max(wet.x, 0.0) * ${LIFT} * still;
        vSpot = vec4(position.x, -position.z, wet.y, wet.x);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime, uWet, uShower, uFrozen, uGloss;
        uniform vec3 uFoam, uShallow, uWater, uDeep, uSun, uOwn, uMirror;
        uniform vec4 uArea;
        uniform sampler2D uShore, uGrain;
        varying vec4 vSpot;
        varying float vHot;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        vec4 grained(vec2 p, float size, float pixel) { return textureLod(uGrain, p / size, log2(max(1.0, pixel * 256.0 / size))) - 0.5; }
        /** Wide soft patches that wander, about from -1 to 1. Made of waves alone, so there is no grain in them however close one gets. */
        vec2 patches(vec2 p) {
          vec2 q = p + 4.0 * vec2(sin(p.y * 0.13 + uTime * 0.05), sin(p.x * 0.11 - uTime * 0.04)) + 1.5 * vec2(sin(p.y * 0.41 + 2.0), sin(p.x * 0.37 + uTime * 0.07));
          return vec2(
            sin(q.x * 0.14 + q.y * 0.09) * 0.5 + sin(q.y * 0.19 - q.x * 0.07 + 1.7) * 0.3 + sin((q.x + q.y) * 0.31 + 0.6) * 0.2,
            sin(q.x * 0.23 - q.y * 0.17 + 4.0) * 0.5 + sin(q.x * 0.11 + q.y * 0.29) * 0.5);
        }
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
        /**
         * Lava: dark plates of crust that drift along and grind against each other, and between them it is open and orange. The
         * last number tells how hot it is. Two pictures of the same noise take turns, so that it flows for ever without being torn apart.
         */
        vec4 lava(vec2 p, float bank, float pixel) {
          vec2 flow = vec2(0.16, 0.07) + 0.08 * vec2(sin(p.y * 0.07 + 1.0), sin(p.x * 0.06));
          float beat = uTime * 0.045;
          float turn = abs(fract(beat) * 2.0 - 1.0);
          vec2 a = p - flow * (fract(beat) - 0.5) * 22.0;
          vec2 b = p - flow * (fract(beat + 0.5) - 0.5) * 22.0 + 17.0;
          vec4 one = mix(grained(a, 23.0, pixel), grained(b, 23.0, pixel), turn);
          vec4 two = mix(grained(vec2(a.x * 0.8 - a.y * 0.6, a.x * 0.6 + a.y * 0.8), 8.7, pixel), grained(vec2(b.x * 0.8 - b.y * 0.6, b.x * 0.6 + b.y * 0.8), 8.7, pixel), turn);
          // Seams run where two kinds of noise are the same, wider ones and a net of fine ones.
          float wide = 1.0 - smoothstep(0.015, 0.1 + pixel * 0.03, abs(one.r + two.g * 0.25));
          float thin = (1.0 - smoothstep(0.01, 0.05 + pixel * 0.03, abs(two.r + one.b * 0.3))) * 0.62;
          float pool = smoothstep(0.1, 0.24, one.a + two.b * 0.3);
          float heat = max(max(wide, thin), pool);
          // It has cooled down at the bank, only a thin line is left open there.
          heat = mix(heat, max(heat * 0.5, 1.0 - smoothstep(0.06, 0.26, abs(bank - 0.3 - two.r * 0.4))), 1.0 - smoothstep(0.4, 1.6, bank));
          vec3 crust = vec3(0.045, 0.032, 0.034) * (1.0 + two.a * 1.3 + one.g);
          vec3 hot = mix(vec3(0.62, 0.05, 0.004), vec3(1.0, 0.2, 0.008), smoothstep(0.15, 0.6, heat));
          hot = mix(hot, vec3(1.0, 0.42, 0.03), smoothstep(0.72, 1.0, heat) * (0.55 + two.r));
          float open = smoothstep(0.08, 0.5, heat);
          return vec4(mix(crust, hot, open), open);
        }
        /** Small round flecks of foam, each in a cell of its own. They drift along, come and go. 'share' of the cells have one. */
        float flecks(vec2 p, float size, float share, float pixel) {
          p += uTime * vec2(0.09, 0.04);
          vec2 id = floor(p / size);
          if (hash(id + 23.0) > share) return 0.0;
          float own = hash(id);
          vec2 off = (vec2(hash(id + 3.0), hash(id + 11.0)) - 0.5) * 0.55;
          vec2 at = (fract(p / size) - 0.5 - off) * size;
          float wide = 0.05 + 0.09 * hash(id + 5.0);
          float life = smoothstep(0.35, 0.95, 0.5 + 0.5 * sin(uTime * (0.22 + 0.25 * own) + own * 40.0));
          float soft = max(0.06, pixel);
          return (1.0 - smoothstep(wide * 0.35, wide + soft, length(at))) * life * min(1.0, wide * 2.0 / soft);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 spot = (vSpot.xy - uArea.xy) / uArea.zw;
        // Past the map the river simply goes on, but never up the land.
        float known = step(0.0, min(min(spot.x, spot.y), min(1.0 - spot.x, 1.0 - spot.y)));
        float bank = mix(vSpot.w < -0.01 ? -1.0 : 1.0 + vSpot.w * 3.0, texture2D(uShore, spot).r * ${share(255 / SHORE_SCALE)} - 2.0, known);
        float pixel = max(fwidth(vSpot.x), fwidth(vSpot.y));
        float soft = max(0.05, fwidth(bank));
        if (bank < 0.0) discard;
        // From far away one would see them repeat.
        vec2 calm = patches(vSpot.xy) * (1.0 - 0.85 * smoothstep(0.08, 0.3, pixel));
        // Close to the bank the depth follows it, further out the bottom goes up and down.
        float deep = mix(vSpot.z, 2.6 * (1.0 - exp(-bank / 3.6)), known * (1.0 - smoothstep(2.5, 7.0, bank)));
        deep = max(0.0, deep + calm.x * 0.45 * smoothstep(0.4, 3.0, bank));
        diffuseColor.rgb = mix(mix(uShallow, vec3(1.0), 0.22), uShallow, smoothstep(0.0, 0.5, deep));
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, uWater, smoothstep(0.35, 1.5, deep)), uDeep, smoothstep(1.2, 3.1, deep));
        diffuseColor.a = mix(0.38, 0.88, 1.0 - exp(-deep * 0.95)) * smoothstep(0.0, 0.5 + soft * 0.5, bank);
        float open = smoothstep(0.7, 2.0, bank);
        // A breath of light that wanders over the water.
        diffuseColor.rgb = mix(diffuseColor.rgb, uShallow, 0.14 * open * smoothstep(-0.2, 0.9, calm.y));

        float foam = 0.0;
        float heat = 0.0;
        if (vHot > 0.5) {
          vec4 melt = lava(vSpot.xy, bank, pixel);
          diffuseColor = vec4(melt.rgb, smoothstep(0.0, 0.2 + soft * 0.5, bank));
          heat = melt.a;
        } else if (uFrozen > 0.5) {
          diffuseColor = vec4(frozen(vSpot.xy, deep, bank, pixel), smoothstep(0.0, 0.3 + soft * 0.5, bank));
        } else {
          // The foam: one band along the whole bank. It sways to and fro and is a little wider here and narrower there. Farther out than this there is never any of it.
          if (bank < 0.7 + soft) {
            // Without anything small, for waves that are long and round.
            float round_ = max(pixel, 0.24);
            float slow = grained(vSpot.yx - uTime * vec2(0.05, -0.03), 15.0, round_ * 2.0).r * 0.7 + grained(vSpot.xy + uTime * vec2(0.03, 0.05), 5.2, round_).r * 0.6;
            float wide = grained(vSpot.xy * 0.9 - uTime * vec2(0.04, 0.02) + 40.0, 7.0, round_).r;
            float line = 0.29 + 0.3 * slow + 0.05 * sin(uTime * 0.6 + slow * 8.0);
            float half_ = 0.095 + 0.13 * clamp(wide, -0.35, 0.5);
            foam = (1.0 - smoothstep(half_ * 0.5, half_ + soft, abs(bank - line))) * min(1.0, half_ * 3.0 / soft) * smoothstep(0.0, 0.1, bank);
            foam *= 0.9 + 0.12 * grained(vec2(vSpot.x * 0.8 - vSpot.y * 0.6, vSpot.x * 0.6 + vSpot.y * 0.8) - uTime * vec2(0.045, 0.06), 6.3, pixel).g;
          }
          if (uGloss > 0.25 && pixel < 0.5 && bank > 0.4) foam = max(foam, 0.6 * flecks(vSpot.xy, 1.5, mix(0.3, 0.1, smoothstep(1.5, 5.0, bank)), pixel) * smoothstep(0.4, 0.8, bank) * (1.0 - smoothstep(0.15, 0.5, pixel)));
          foam *= known;
          if (uWet > 0.0 && uGloss > 0.25 && pixel < 0.22) {
            // Every drop leaves a ring on the water.
            vec2 cell = vSpot.xy * 1.15;
            float own = hash(floor(cell));
            float age = fract(uShower * 1.25 + own);
            float ring = 1.0 - smoothstep(0.03, 0.09, abs(length(fract(cell) - 0.5 - (vec2(own, hash(floor(cell) + 9.0)) - 0.5) * 0.4) - age * 0.3));
            ring *= (1.0 - age) * uWet * (1.0 - smoothstep(0.03, 0.22, pixel)) * smoothstep(0.0, 0.5, bank);
            diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, ring * 0.55);
            diffuseColor.a = max(diffuseColor.a, ring * 0.7);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, foam);
          diffuseColor.a = mix(diffuseColor.a, 1.0, foam);
        }`,
      )
      .replace(
        "#include <opaque_fragment>",
        `// Places that happen to mirror the sun flash up, more of them towards the horizon.
        vec3 eye = normalize(vViewPosition);
        vec3 sun = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
        float glint = 0.0;
        // On a sea they would only be noise where they get smaller than a pixel.
        float flashes = open * 0.9 * (1.0 - uWet) * (1.0 - uFrozen) * (1.0 - vHot) * (1.0 - smoothstep(0.5, 1.2, pixel));
        if (uGloss > 0.25 && flashes > 0.0) {
          vec2 inside = fract(vSpot.xy * vec2(0.9, 1.3)) - 0.5;
          float dot_ = 1.0 - smoothstep(0.05, 0.19, length(inside * vec2(1.0, 1.3)));
          // Nine places in ten lie between them.
          if (dot_ > 0.0) {
            vec2 cell = floor(vSpot.xy * vec2(0.9, 1.3));
            float spark = hash(cell);
            vec3 tilt = normalize(normal + (viewMatrix * vec4(spark - 0.5, 0.0, hash(cell + 7.0) - 0.5, 0.0)).xyz * 0.42);
            glint = smoothstep(0.92, 0.95, dot(reflect(-sun, tilt), eye)) * smoothstep(0.2, 0.7, sin(uTime * (1.4 + spark) + spark * 50.0)) * dot_ * flashes;
          }
        }
        if (uFrozen > 0.5) {
          // It mirrors the sky towards the horizon and shines where the sun stands.
          float low = 1.0 - clamp(dot(normal, eye), 0.0, 1.0);
          outgoingLight = mix(outgoingLight, uMirror, 0.55 * low * low * low);
          outgoingLight += directionalLights[0].color * pow(max(0.0, dot(reflect(-sun, normal), eye)), 60.0) * 0.12;
        }
        // Open lava has the same colour by day and by night, whatever light falls on it. It lights up nothing around it.
        outgoingLight = mix(outgoingLight, diffuseColor.rgb, heat);
        outgoingLight = mix(outgoingLight, uFoam * uOwn, max(glint, foam * 0.85));
        diffuseColor.a = max(diffuseColor.a, glint);
        #include <opaque_fragment>`,
      );
  };
  return mat;
}

/** The same materials on every course, only their maps and tones change. */
const kit = () => {
  const maps: Maps = { ...fields, uAlong: { value: new THREE.Vector2() } };
  const inks = newInks();
  return { maps, inks, mats: { land: landMaterial(maps, inks), bed: bedMaterial(maps, inks), water: waterMaterial(maps, inks), ribbons: ribbonMaterial() } };
};

export function Ground({ world, terrain, banks, coarse }: { world: HoleWorld; terrain: Terrain; banks: Uint8Array; coarse: Uint32Array[] }) {
  const parts = useMemo(() => groundOf(terrain, coarse), [terrain, coarse]);
  useEffect(() => () => Object.values(parts).forEach(takeOff), [parts]);
  const { maps, inks, mats } = forGood("ground", kit);
  useLayoutEffect(() => {
    const { w, h, x, y } = terrain.shore;
    const { shore, turf } = mapsOf(terrain, banks);
    const [a, b] = world.hole.line;
    const along = Math.atan2(b[1] - a[1], b[0] - a[0]);
    maps.uShore.value = shore;
    maps.uTurf.value = turf;
    maps.uArea.value.set(x - 0.5, y - 0.5, w, h);
    maps.uAlong.value.set(Math.cos(along), Math.sin(along));
    maps.uFrozen.value = world.frozen ? 1 : 0;
    maps.uMolten.value = world.molten ? SEA : NEVER;
    const tones = tonesOf(world.course.theme);
    for (const k of names) inks[k].value.set(tones[INKS[k]]);
    dressGrass(world.course.theme);
    return () => {
      shore.dispose();
      turf.dispose();
    };
  }, [world, terrain, banks, maps, inks]);
  const wet = terrain.water.position.length > 0;
  useFrame(({ gl }, dt) => {
    breeze.value += Math.min(dt, 0.1);
    blow(world, dt);
    const { ground, shells } = detail();
    layers.uShells.value = shells;
    const { start, count } = parts.land.userData.levels[ground];
    parts.land.setDrawRange(start, count);
    layShadows(gl, parts.land, wet ? parts.bed : null, sky.still);
  });
  useEffect(() => forgetLaid, []);

  return (
    <group>
      {/* After all that stands on it: whatever is hidden behind a tree or a wall does not have to be painted. */}
      <mesh name="land" geometry={parts.land} material={mats.land} receiveShadow renderOrder={2} />
      {wet && <mesh name="bed" geometry={parts.bed} material={mats.bed} receiveShadow renderOrder={2} />}
      {/* Before everything else that can be seen through: shadows and rings lie on the water. */}
      {wet && <mesh name="water" geometry={parts.water} material={mats.water} renderOrder={-1} />}
      {terrain.ribbons.position.length > 0 && <mesh name="ribbons" geometry={parts.ribbons} material={mats.ribbons} receiveShadow renderOrder={1} />}
    </group>
  );
}

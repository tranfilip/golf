/**
 * What the ground and the blades that stand on it have in common: the maps of a hole, the tones of the grass, the wind that
 * goes through it and the sun that throws the shadow of the long grass onto the short one. Both ask the very same lines of
 * the shader which grass grows where and how high it is, so nobody can tell where the blades end and the paint begins.
 */
import * as THREE from "three";
import type { Theme } from "@/game/course/types";
import { SHORE_SCALE, TURF_SCALE } from "@/game/edges";
import type { Vec2 } from "@/game/geom";
import { ROOM_SCALE, TALL_SCALE } from "@/game/lawn";
import { live } from "@/game/live";
import { tonesOf, type Tone } from "@/game/look";
import { C } from "@/game/palette";
import { APRON, FIRST_CUT } from "@/game/surface";
import { windVector } from "@/game/weather";
import type { HoleWorld } from "@/game/world";
import { SUN } from "./shadow";
import { sky } from "./skylight";

/** Height of the grass in metres: first cut, rough, and the leaves and the ears of the tall one. The golfer is a good metre tall. */
export const HIGH = { semi: 0.07, rough: 0.2, leaves: 0.34, ears: 0.8 } as const;

/** What differs from hole to hole. The materials stay, so that nothing has to be compiled again in the middle of a round. */
/** Higher than any water: there is no lava. */
export const NEVER = 1e5;
export const fields = {
  /** Distance to the bank, light on the ground, metres into the tall grass and room for grass. */
  uShore: { value: null as THREE.DataTexture | null },
  /** Distances to the edges of the fairway, the green, the sand and the tee. */
  uTurf: { value: null as THREE.DataTexture | null },
  uArea: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** 1 where the ponds are covered with ice. */
  uFrozen: { value: 0 },
  /** Water above this height is lava. */
  uMolten: { value: NEVER },
  /** Up to where there are all blades of grass, and where the last ones are gone. */
  uReach: { value: new THREE.Vector2(1, 2) },
};

/** Tones of the grass with the names they have in the shader. */
const INKS = { uSemi: "semi", uRough: "rough", uRough2: "rough2", uRough3: "rough3", uTall: "tall", uTall2: "tall2", uTall3: "tall3" } as const satisfies Record<string, Tone>;
const names = Object.keys(INKS) as (keyof typeof INKS)[];
export const grassInks = Object.fromEntries(names.map((k) => [k, { value: new THREE.Color(C[INKS[k]]) }])) as Record<keyof typeof INKS, { value: THREE.Color }>;
export function dressGrass(theme: Theme | undefined): void {
  const tones = tonesOf(theme);
  for (const k of names) grassInks[k].value.set(tones[INKS[k]]);
}

/** Wind on this hole: its direction in the frame of the course with how far it bends the grass, and how far its gusts have travelled. */
export const wind = { uWind: { value: new THREE.Vector2() }, uBlown: { value: new THREE.Vector2() }, uFlutter: { value: 0 } };
/** Way towards the sun over the ground for each metre of height, and how dark its shadows are. */
export const cast = { uCast: { value: new THREE.Vector3() } };

/** What is left of the light on the ground where hardly any of the sky can be seen, see occlusion.ts. */
export const SHADED = "0.26, 0.37, 0.42";

/** Metres a second at which the grass lies as low as it ever gets. */
const STORM = 10;
/** After so many metres the gusts start all over, before the numbers get coarse. */
const ROUND = 6000;
const WIND: Vec2 = [0, 0];
/** Called once for every picture. */
export function blow(world: HoleWorld, dt: number): void {
  const [x, y] = windVector(world.wind, WIND);
  const speed = Math.hypot(x, y) || 1e-6;
  const share = world.gust(live.ball.ground);
  // Even on a calm day there is a breath of air.
  const force = Math.max(0.08, Math.sqrt(Math.min(1, (speed * share) / STORM)));
  const step = Math.min(dt, 0.1);
  wind.uWind.value.set((x / speed) * force, (y / speed) * force);
  const { uBlown, uFlutter } = wind;
  uBlown.value.x += (x / speed) * (0.5 + 0.8 * speed * share) * step;
  uBlown.value.y += (y / speed) * (0.5 + 0.8 * speed * share) * step;
  if (uBlown.value.lengthSq() > ROUND * ROUND) uBlown.value.set(0, 0);
  uFlutter.value = (uFlutter.value + (2 + 5 * force) * step) % (Math.PI * 2000);
  const up = Math.max(SUN.y, 0.24);
  cast.uCast.value.set(SUN.x / up, -SUN.z / up, sky.shade);
}

const f = (n: number) => n.toFixed(3);

/** Expects `uGrain`. All places are metres in the frame of the course. */
export const SWARD = /* glsl */ `
  uniform vec4 uArea;
  uniform sampler2D uShore, uTurf;
  uniform vec3 uSemi, uRough, uRough2, uRough3, uTall, uTall2, uTall3;
  uniform vec2 uWind, uBlown, uReach;
  uniform float uFrozen;
  const float ROUGH_HIGH = ${f(HIGH.rough)};
  const float SEMI_SHARE = ${f(HIGH.semi / HIGH.rough)};
  /** Metres to the edges of the fairway, the green, the sand and the tee, below zero inside of them. */
  vec4 metres(vec4 turf) { return (turf * 255.0 - 128.0) / ${f(TURF_SCALE)}; }
  float bankOf(vec4 shore) { return 2.0 - shore.r * ${f(255 / SHORE_SCALE)}; }
  /** Metres into the tall grass, and to the next path or wood. */
  float tallOf(vec4 shore) { return (shore.b * 255.0 - 128.0) / ${f(TALL_SCALE)}; }
  float roomOf(vec4 shore) { return shore.a * ${f(255 / ROOM_SCALE)} - 2.0; }
  /** Metres into the rough, and into any grass that stands: the first cut runs along the fairway and around the apron of the green. */
  float roughOf(vec4 turf) { return min(min(turf.x - ${f(FIRST_CUT)}, turf.y - ${f(APRON + FIRST_CUT)}), min(turf.z, turf.w)); }
  float cutOf(vec4 turf) { return min(min(turf.x, turf.y - ${f(APRON)}), min(turf.z, turf.w)); }
  /** Rough is one thick carpet, its green wanders a little. Takes the noise of a meadow and that of clumps. */
  vec3 roughTone(vec4 broad, vec4 mid) {
    float n = clamp(0.5 + broad.r * 1.35 + mid.r * 0.5, 0.0, 1.0) * 2.0;
    return mix(mix(uRough3, uRough, min(n, 1.0)), uRough2, max(n - 1.0, 0.0)) * (1.0 + mid.g * 0.14);
  }
  /** Stalks have dried in the sun, between them it is still green. */
  vec3 tallTone(vec4 broad, vec4 mid) { return mix(uTall2, uTall, clamp(0.48 + broad.r * 1.3 + mid.r * 1.5, 0.0, 1.0)) * (0.97 + mid.g * 0.3); }
  /** How dark it is between the blades. Where fewer of them stand, the layers of the ground have to show the light tips too. */
  float depthAt(float away) { return mix(0.7, 1.0, smoothstep(uReach.x, uReach.y * 0.9, away)); }
  /** Gusts from 0 to 1 that roll over the grass with the wind, long ones with shorter ones on their backs. */
  float gustAt(vec2 at) {
    vec2 p = at - uBlown;
    vec2 way = uWind / max(length(uWind), 1e-4);
    float along = dot(p, way);
    float aside = dot(p, vec2(-way.y, way.x));
    float bent = along + 2.6 * sin(aside * 0.13 + along * 0.05) + 1.1 * sin(aside * 0.37 + 1.7);
    return 0.5 + 0.3 * sin(bent * 0.34) + 0.2 * sin(bent * 0.83 + aside * 0.21 + 2.0 * sin(aside * 0.09));
  }`;

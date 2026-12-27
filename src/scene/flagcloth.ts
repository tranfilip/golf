/**
 * The cloth of the flag and the shadow of the whole pin. The processor only works out a handful of numbers for each
 * picture, the shader hangs the cloth into the wind. The shadow runs through the very same function, so it always moves
 * along with the cloth.
 */
import * as THREE from "three";
import { clamp } from "@/game/geom";
import { C } from "@/game/palette";
import { CUP_RADIUS, POLE_HEIGHT } from "@/game/physics";
import type { Terrain } from "@/game/terrain";
import { grain } from "./grain";
import { shadowMaterial, SUN } from "./shadow";
import { shared, sky } from "./skylight";

/** Metres along the wind and along the pole, four to three. */
export const CLOTH_LONG = 1.52;
export const CLOTH_HIGH = 1.14;
/** Upper edge of the cloth above the green. */
export const CLOTH_TOP = POLE_HEIGHT - 0.05;

/** The steepest a thread of the cloth hangs, a little less than straight down because of its folds. */
const LIMP = 1.46;

/**
 * What the wind does to the cloth.
 * @param speed  metres a second
 * @param wet    0 for a dry cloth, 1 for one that is soaked and heavy
 * @returns how far it hangs down in radians, how high its waves are in metres and how many radians they move on in a second
 */
export function clothIn(speed: number, wet: number, out = { fall: 0, flap: 0, pace: 0 }): { fall: number; flap: number; pace: number } {
  // The weight of the cloth against the push of the air, which grows with the square of its speed.
  out.fall = (LIMP * Math.atan2(8 * (1 + 0.7 * wet), speed * speed)) / (Math.PI / 2);
  // A breeze makes big lazy waves, a strong wind pulls the cloth tight.
  out.flap = (0.018 + 0.125 * clamp(speed / 3, 0, 1) - 0.03 * clamp((speed - 4) / 4, 0, 1)) * (1 - 0.25 * wet);
  out.pace = (1.1 + 1.6 * speed) * (1 - 0.2 * wet);
  return out;
}

/** Numbers for the shaders, shared by the cloth and its shadow. */
export const flagWind = {
  /** How far the cloth hangs down, the height of its waves and how far they have run. */
  uBlow: { value: new THREE.Vector3(LIMP, 0, 0) },
  /** How far a knock on the pole moves the free end, in metres, and how far that shiver has run. */
  uShiver: { value: new THREE.Vector2() },
};

/** Place of a point of the cloth: `at.x` runs from the pole to the free end, `at.y` from the top to the bottom, both from 0 to 1. */
const CLOTH = /* glsl */ `
  uniform vec3 uBlow;
  uniform vec2 uShiver;
  vec3 clothAt(vec2 at) {
    float u = at.x;
    float v = at.y;
    float s = u * ${CLOTH_LONG.toFixed(3)};
    // Every thread leaves the pole a little flatter than it hangs further out. The lower ones hang less, the cloth fans out.
    float bow = u * 5.0;
    float fall = uBlow.x * (1.0 - 0.38 * (1.0 - exp(-bow)) / max(bow, 1e-3)) * (1.0 - 0.13 * v * smoothstep(0.0, 0.5, u));
    vec2 way = vec2(cos(fall), sin(fall));
    float run = u * 6.2 + v * 0.9 - uBlow.z;
    float loose = pow(u + 1e-4, 0.8);
    float wave = uBlow.y * loose * (sin(run) + 0.35 * sin(u * 11.0 + v * 2.1 + 1.3 - uBlow.z * 1.7));
    // What the waves take up is missing in its length.
    s *= 1.0 - 4.0 * uBlow.y * uBlow.y;
    vec3 p = vec3(s * way.x, -v * ${CLOTH_HIGH.toFixed(3)} - s * way.y, wave);
    p.xy += vec2(way.y, -way.x) * uBlow.y * 0.22 * loose * sin(run * 0.8 + v * 2.0 + 0.7);
    // A cloth that hangs down lies in folds along its threads.
    float limp = way.y * way.y * smoothstep(0.0, 0.3, u);
    p.z += 0.12 * limp * sin(v * 11.5 + u * 1.6 + 0.5 * sin(uBlow.z * 0.35));
    // Creases that never quite come out, and corners that have rolled up a little.
    p.z += smoothstep(0.0, 0.2, u) * (0.016 * sin(u * 8.0 + v * 13.0) + 0.011 * sin(u * 17.0 - v * 9.0 + 2.0));
    float upper = smoothstep(0.62, 1.0, u) * smoothstep(0.34, 0.0, v);
    float lower = smoothstep(0.72, 1.0, u) * smoothstep(0.72, 1.0, v);
    p += vec3(-0.05, -0.07, 0.1) * upper + vec3(-0.04, 0.05, -0.08) * lower;
    p.z += uShiver.x * u * sin(u * 7.0 - uShiver.y);
    return p;
  }`;

/** `position` holds the place on the cloth, see `clothAt`. */
export function clothGeometry(across = 26, up = 16): THREE.BufferGeometry {
  const at: number[] = [];
  const faces: number[] = [];
  for (let i = 0; i <= across; i++)
    for (let j = 0; j <= up; j++) {
      at.push(i / across, j / up, 0);
      if (!i || !j) continue;
      const d = i * (up + 1) + j;
      const [a, b, c] = [d - up - 2, d - up - 1, d - 1];
      faces.push(a, b, c, b, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(faces);
  return g;
}

/**
 * White cloth that the sun shines on and through. The fog may hide the green, but never the way to it. Its colour is the
 * light of the hour, see `sky.flat`.
 */
export function clothMaterial(): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: C.white, side: THREE.DoubleSide, fog: false });
  mat.customProgramCacheKey = () => "flag";
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, flagWind, { uSun: { value: SUN }, uShade: shade, uWet: shared.uWet, uGrain: { value: grain() } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${CLOTH}\nvarying vec2 vCloth;\nvarying vec3 vFace;\nvarying vec3 vEye;`)
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = clothAt(position.xy);
        vCloth = position.xy;
        vec3 along = clothAt(position.xy + vec2(0.02, 0.0)) - transformed;
        vec3 down = clothAt(position.xy + vec2(0.0, 0.02)) - transformed;
        vFace = mat3(modelMatrix) * normalize(cross(down, along));
        vEye = cameraPosition - (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uSun;
        uniform float uShade, uWet;
        uniform sampler2D uGrain;
        varying vec2 vCloth;
        varying vec3 vFace;
        varying vec3 vEye;
        /** Height of the creases a cloth keeps from being folded and rained on: sharp ridges between flat patches. */
        float creased(vec2 p, float px) {
          float n = textureLod(uGrain, p * 0.3 + 0.17, log2(max(1.0, px * 77.0))).r - 0.5;
          return sqrt(abs(n) + 0.002);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 at = vCloth * vec2(${CLOTH_LONG.toFixed(3)}, ${CLOTH_HIGH.toFixed(3)});
        vec2 fine = max(fwidth(at), 1e-4);
        float px = max(fine.x, fine.y);
        vec3 face = normalize(gl_FrontFacing ? vFace : -vFace);
        float sun = dot(face, uSun);
        // Some of the light comes through from the other side.
        float lit = max(sun, 0.0) + max(-sun, 0.0) * 0.45;
        float tone = 0.5 + 0.2 * (1.0 - uShade) + (0.14 + 0.46 * uShade) * lit + 0.12 * face.y + 0.12 * abs(dot(face, normalize(vEye)));
        tone += (creased(at, px) - creased(at + vec2(0.022, -0.03), px)) * 0.24;
        // A weave that only shows up close, and a hem along the three free edges.
        float near = 1.0 - smoothstep(0.003, 0.009, px);
        tone *= 1.0 + 0.03 * near * (sin(at.x * 520.0) + sin(at.y * 520.0));
        float rim = min(${CLOTH_LONG.toFixed(3)} - at.x, min(at.y, ${CLOTH_HIGH.toFixed(3)} - at.y));
        tone *= 1.0 - 0.16 * (1.0 - smoothstep(0.004, 0.004 + px, abs(rim - 0.034)));
        // Soaked it is darker, above all at the bottom where the water gathers.
        diffuseColor.rgb *= min(tone, 1.0) * mix(vec3(1.0), vec3(0.72, 0.76, 0.8) * (1.0 - 0.1 * vCloth.y), uWet);`,
      );
  };
  return mat;
}
const shade = { value: 1 };

// ---- shadow -------------------------------------------------------------------

/** The flag grows when it is seen from far away, up to this many times. */
export const FLAG_GROWS = 3.2;
/** Points along the shadow and across it at which the height of the ground is known. */
const [ALONG, ACROSS] = [112, 11];
/** Half the width of that strip in metres, enough for a cloth that blows sideways. */
const SIDE = CLOTH_LONG * FLAG_GROWS + 0.6;

export type PinShadow = {
  pole: THREE.MeshBasicMaterial;
  cloth: THREE.MeshBasicMaterial;
  /** Call it for every picture. When the sun has moved, the ground is measured where the shadow lies now. */
  update(terrain: Terrain, x: number, y: number, h: number): void;
  dispose(): void;
};

/**
 * Shadow of the pole and the cloth, laid over the ground with all its slopes. A low sun makes it many metres long, no
 * single plane would do.
 */
export function pinShadow(): PinShadow {
  const heights = new Uint16Array(ALONG * ACROSS);
  const map = new THREE.DataTexture(heights, ALONG, ACROSS, THREE.RedFormat, THREE.HalfFloatType);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  const uniforms = {
    uSun: { value: SUN },
    /** Foot of the pole in the frame of the scene. */
    uFoot: { value: new THREE.Vector3() },
    /** Direction of the shadow and its greatest length. */
    uStrip: { value: new THREE.Vector3(1, 0, 1) },
    uGround: { value: map },
  };
  const material = (cloth: boolean) => {
    const mat = shadowMaterial();
    mat.side = THREE.DoubleSide;
    // The stencil lets every pixel through only once, whichever side comes first.
    mat.forceSinglePass = true;
    mat.customProgramCacheKey = () => `pin shadow ${cloth}`;
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms, cloth ? flagWind : {});
      s.vertexShader = s.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          ${cloth ? CLOTH : ""}
          uniform vec3 uSun, uFoot, uStrip;
          uniform sampler2D uGround;
          varying vec2 vOff;
          /** Height of the ground above the foot of the pole. The points lie closer together near the pole. */
          float ground(vec2 off) {
            float far = sqrt(clamp(dot(off, uStrip.xy) / uStrip.z, 0.0, 1.0));
            float side = clamp(dot(off, vec2(-uStrip.y, uStrip.x)) / ${(2 * SIDE).toFixed(3)} + 0.5, 0.0, 1.0);
            return textureLod(uGround, (vec2(far, side) * vec2(${ALONG - 1}.0, ${ACROSS - 1}.0) + 0.5) / vec2(${ALONG}.0, ${ACROSS}.0), 0.0).r;
          }`,
        )
        .replace("#include <begin_vertex>", cloth ? "vec3 transformed = clothAt(position.xy);" : "#include <begin_vertex>")
        .replace(
          "#include <project_vertex>",
          `vec3 spot = (modelMatrix * vec4(transformed, 1.0)).xyz - uFoot;
          // Along the ray of the sun until it meets the ground.
          float ray = max(0.0, spot.y) / uSun.y;
          for (int i = 0; i < 5; i++) ray = max(0.0, spot.y - ground(spot.xz - uSun.xz * ray)) / uSun.y;
          spot.xz -= uSun.xz * ray;
          spot.y = ground(spot.xz) + 0.035;
          vOff = spot.xz;
          vec4 mvPosition = viewMatrix * vec4(spot + uFoot, 1.0);
          gl_Position = projectionMatrix * mvPosition;`,
        );
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vOff;")
        // There is no ground over the cup for a shadow to lie on.
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\nif (dot(vOff, vOff) < ${(CUP_RADIUS * CUP_RADIUS).toFixed(5)}) discard;`);
    };
    return mat;
  };
  const [pole, cloth] = [material(false), material(true)];
  let measured: Terrain | null = null;
  const from = new THREE.Vector3();
  return {
    pole, cloth,
    update(terrain, x, y, h) {
      shade.value = sky.shade;
      // While the sun is on its way there is no shadow to be seen.
      pole.visible = cloth.visible = sky.shade > 0.01;
      if (measured === terrain && (!sky.still || from.equals(SUN))) return;
      measured = terrain;
      from.copy(SUN);
      const flat = Math.hypot(SUN.x, SUN.z) || 1;
      const [dx, dz] = [-SUN.x / flat, -SUN.z / flat];
      // Downhill it gets longer than on a flat green.
      const reach = (POLE_HEIGHT * FLAG_GROWS * flat * 1.25) / SUN.y;
      uniforms.uFoot.value.set(x, h, -y);
      uniforms.uStrip.value.set(dx, dz, reach);
      for (let j = 0; j < ACROSS; j++)
        for (let i = 0; i < ALONG; i++) {
          const far = (i / (ALONG - 1)) ** 2 * reach;
          const side = ((j / (ACROSS - 1)) * 2 - 1) * SIDE;
          const up = terrain.topAt(x + dx * far - dz * side, y - (dz * far + dx * side)) - h;
          heights[j * ALONG + i] = THREE.DataUtils.toHalfFloat(clamp(up, -500, 500));
        }
      map.needsUpdate = true;
    },
    dispose() {
      for (const d of [pole, cloth, map]) d.dispose();
    },
  };
}

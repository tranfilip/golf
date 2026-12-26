/**
 * Light and weather as they are in this very picture. The game only says what they should be, here they run softly from
 * one to the other. Materials share the numbers below, so that nothing has to be compiled again when the weather turns.
 */
import * as THREE from "three";
import { DAYTIMES, DAYLIGHT, timeOf, type Daytime, type Light } from "@/game/daylight";
import { clamp, smoothstep } from "@/game/geom";
import { C } from "@/game/palette";
import type { Weather } from "@/game/weather";
import type { HoleWorld } from "@/game/world";
import { grain } from "./grain";
import { fadeShadows, SUN } from "./shadow";

/** Seconds in which one time of the day or one weather turns into another one. */
const TURN = 3;

type Look = {
  /** How bright a level lawn is in the open, and which share of its light is left where the sun does not shine. */
  bright: number; left: number;
  /** Tints of the sun, of the light from the sky and of the light thrown back by the ground. How strong each of them is follows from the two numbers above. */
  sun: THREE.Color; above: THREE.Color; below: THREE.Color;
  /** Sky straight above, halfway down and at the horizon, and all of it under thick clouds. */
  top: THREE.Color; middle: THREE.Color; horizon: THREE.Color; grey: THREE.Color;
  /** Light around the sun. */
  glow: THREE.Color;
  cloud: THREE.Color;
  /** Share of the light that things have of their own, see `brightMaterial`. */
  own: THREE.Color;
};
type Words = { [K in keyof Look]: Look[K] extends number ? number : string };
/** A clear noon. All other hours are made from it, they only name what differs. */
const NOON: Words = {
  bright: 1.04, left: 0.36, sun: "#ffefcb", above: "#cfe4ff", below: "#c9b98a",
  top: "#3f97d6", middle: "#74c4ea", horizon: "#aeddec", grey: "#9db1bb", glow: "#000000", cloud: "#ffffff", own: "#ffffff",
};
/** A tint says nothing about how bright a light is, so all of them get the same share of it. The ground throws back less than the sky sends down. */
const LUMINOUS = { sun: 1, above: 1, below: 0.5 } as const;
const lightOf = (c: THREE.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
function look(own: Partial<Words> = {}): Look {
  const l = Object.fromEntries(Object.entries({ ...NOON, ...own }).map(([k, v]) => [k, typeof v === "number" ? v : new THREE.Color(v)])) as unknown as Look;
  for (const key of SHINES) l[key].multiplyScalar(LUMINOUS[key] / lightOf(l[key]));
  return l;
}
const SHINES = ["sun", "above", "below"] as const;

const LOOKS: Record<Daytime, Look> = {
  sunrise: look({
    bright: 0.94, left: 0.42, sun: "#ffb07c", above: "#d6cdf2", below: "#d8a688",
    top: "#5f9bd8", middle: "#f0a9b4", horizon: "#ffc08c", grey: "#b0a2a8", glow: "#ff8f5c", cloud: "#ffd0c4", own: "#ffd9c8",
  }),
  day: look(),
  sunset: look({
    bright: 0.98, left: 0.4, sun: "#ffaa5e", above: "#cdbcec", below: "#d08f62",
    top: "#3f6cb4", middle: "#ee9470", horizon: "#ffb351", grey: "#a68f86", glow: "#ff7a2c", cloud: "#ffc090", own: "#ffcf9c",
  }),
  night: look({
    bright: 0.36, left: 0.5, sun: "#a9c2ff", above: "#7f9cf0", below: "#4d608a",
    top: "#0a1836", middle: "#122a57", horizon: "#25457c", grey: "#18253f", cloud: "#3c5484", own: "#5a70a2",
  }),
};
/** Under a closed sky the light comes from everywhere, so much of it is left in the shadows. */
const DULL = 0.72;
/** Height of the sun, no lower than this when it comes to its strength: walls that face a low sun would burn. */
const LOWEST = 0.36;

/** Everything about the picture right now. */
export const sky = {
  light: { ...DAYLIGHT } as Light,
  /** Thickness of the clouds as far as the light is concerned: a few of them change nothing. */
  cover: 0, rain: 0, snow: 0, fog: 0,
  /** How far the lamps are turned on, from 0 to 1. */
  lamps: 0,
  /** How dark shadows are, 1 on a clear noon, and how much of them there is: they fade while the sun moves. */
  shade: 1, fade: 1,
  /** The time of the day whose shadows lie on the ground. */
  facing: "day" as Daytime,
  /** False while the sun is on its way to another place. */
  still: true,
  /** True while the light or the weather turns into another one. */
  turning: false,
  /** Goes up whenever the sun has moved and the shadows have to be drawn again. */
  drawn: 0,
  strength: 0, soft: 0,
  sun: new THREE.Color(), above: new THREE.Color(), below: new THREE.Color(),
  top: new THREE.Color(), middle: new THREE.Color(), horizon: new THREE.Color(), glow: new THREE.Color(), cloud: new THREE.Color(),
  /** Colour of flat things that no lamp ever shines on: birds, the inside of the cup. */
  flat: new THREE.Color(1, 1, 1),
};

// ---- shared by the materials ---------------------------------------------------

export const shared = {
  uOwn: { value: new THREE.Color(1, 1, 1) },
  uLamps: { value: 0 },
  uWet: { value: 0 },
  uSnow: { value: 0 },
  /** What water on the ground mirrors: the sky at the horizon and the one straight above. */
  uMirror: { value: new THREE.Color(C.sky) },
  uMirrorTop: { value: new THREE.Color(C.sky) },
  /** Light of the lamps on the ground, warm in red and white in green, one point for each metre. */
  uGlow: { value: null as THREE.Texture | null },
  uGlowArea: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** Head lamps of the cart: place, direction and strength. */
  uBeam: { value: new THREE.Vector4() },
  /** Soft light around whoever is playing: place and strength. */
  uPool: { value: new THREE.Vector3() },
  /** Share of all patterns and of what water mirrors, see quality.ts. */
  uPattern: { value: 1 },
  uGloss: { value: 1 },
};

const LAMPLIGHT = /* glsl */ `
  uniform sampler2D uGlow;
  uniform vec4 uGlowArea, uBeam;
  uniform vec3 uPool;
  uniform float uLamps;
  /** Light of all lamps at a place of the course. There is not a single lamp for the graphics chip to work with. */
  vec3 lamplight(vec2 at) {
    vec2 spot = (at - uGlowArea.xy) / uGlowArea.zw;
    float known = step(0.0, min(min(spot.x, spot.y), min(1.0 - spot.x, 1.0 - spot.y)));
    vec2 glow = texture2D(uGlow, spot).rg * known;
    vec2 off = at - uPool.xy;
    float pool = uPool.z / (1.0 + dot(off, off) * 0.035);
    vec2 from = at - uBeam.xy;
    float beam = 0.0;
    // Most of the picture is far from the cart.
    if (dot(from, from) < 400.0) {
      vec2 way = vec2(cos(uBeam.z), sin(uBeam.z));
      float ahead = dot(from, way);
      beam = uBeam.w * smoothstep(0.9, 2.4, ahead) * (1.0 - smoothstep(4.0, 17.0, ahead)) * (1.0 - smoothstep(0.34, 0.62, abs(dot(from, vec2(-way.y, way.x))) / (ahead + 1.6)));
    }
    return (vec3(1.0, 0.66, 0.3) * glow.r * 0.78 + vec3(0.78, 0.88, 0.9) * (glow.g * 0.34 + pool) + vec3(1.0, 0.86, 0.58) * beam * 0.5) * uLamps;
  }`;

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Lamps shine on things corner by corner, that is plenty for anything that is not the ground. Adds `vLamp` for the fragments. */
export function litByLamps(s: Shader, share = "1.0"): void {
  const { uGlow, uGlowArea, uBeam, uPool, uLamps, uOwn } = shared;
  Object.assign(s.uniforms, { uGlow, uGlowArea, uBeam, uPool, uLamps, uOwn });
  s.vertexShader = s.vertexShader
    .replace("#include <common>", `#include <common>\n${LAMPLIGHT}\nvarying vec3 vLamp;`)
    .replace(
      "#include <fog_vertex>",
      `#include <fog_vertex>
      vLamp = vec3(0.0);
      if (uLamps > 0.0) {
        vec4 lit = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          lit = instanceMatrix * lit;
        #endif
        lit = modelMatrix * lit;
        vLamp = lamplight(vec2(lit.x, -lit.z)) * ${share};
      }`,
    );
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uOwn;\nvarying vec3 vLamp;");
}

/** Lets snow lie on everything that looks up. `amount` is a number for the shader, 1 covers a flat top completely. */
export function snowedIn(s: Shader, amount: string): void {
  s.uniforms.uSnow = shared.uSnow;
  s.vertexShader = s.vertexShader
    .replace("#include <common>", "#include <common>\nuniform float uSnow;")
    .replace("#include <fog_vertex>", `#include <fog_vertex>\nvColor.rgb = mix(vColor.rgb, vec3(0.93, 0.97, 1.0), clamp(uSnow * (${amount}), 0.0, 1.0));`);
}

/**
 * What the weather and the lamps do to the ground. Adds `lamplight` and these functions:
 * `soaked` darkens a colour and finds the puddles, `snowed` covers it, both take the share of the ground that lets them.
 * `glossy` comes after all the light and lays the sky on everything that is wet.
 * The noise of grain.ts is there as `uGrain`.
 */
export function groundWeather(s: Shader): void {
  Object.assign(s.uniforms, { ...shared, uTime: SHOWER, uGrain: { value: grain() } });
  s.fragmentShader = s.fragmentShader.replace(
    "#include <common>",
    `#include <common>
    ${LAMPLIGHT}
    uniform float uWet, uSnow, uTime, uPattern, uGloss;
    uniform vec3 uMirror, uMirrorTop;
    uniform sampler2D uGrain;
    /** Share of a puddle at this pixel and what lies under its water. */
    float puddle = 0.0;
    vec3 bottom = vec3(0.0);
    float speck(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
    float patches(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(speck(i), speck(i + vec2(1.0, 0.0)), f.x), mix(speck(i + vec2(0.0, 1.0)), speck(i + 1.0), f.x), f.y);
    }
    // Rings of falling drops, one after the other in cells of their own: slope of the water in two directions and its height.
    vec3 rings(vec2 p, float pace) {
      vec2 id = floor(p);
      float own = speck(id);
      float beat = uTime * pace + own;
      float age = fract(beat);
      // The next drop falls somewhere else.
      vec2 off = vec2(speck(id + floor(beat) * 0.37), speck(id + 9.0 + floor(beat) * 0.73)) - 0.5;
      vec2 at = fract(p) - 0.5 - off * 0.36;
      float d = length(at);
      float wave = d - age * 0.32;
      float high = (1.0 - age) * (1.0 - smoothstep(0.0, 0.1, abs(wave))) * smoothstep(0.0, 0.04, age);
      return vec3(at / max(d, 0.001) * sin(wave * 46.0), cos(wave * 46.0)) * high;
    }
    /** Clouds of the noise at a size of its own. Without asking the neighbours, so it may stand behind any condition. */
    float cloudy(vec2 p, float size, float pixel) { return textureLod(uGrain, p / size, log2(max(1.0, pixel * 256.0 / size))).r - 0.5; }
    /** @param uneven some finer noise, it breaks up the banks of the puddles */
    vec3 soaked(vec3 c, vec2 p, float pools, float uneven, float pixel) {
      // Never sharper than this, which keeps the banks round.
      float n = 0.5 + cloudy(p + 15.0, 48.0, max(pixel, 0.38)) + uneven * 0.07 - (1.0 - pools) * 0.3;
      float soft = max(0.007, pixel * 0.05);
      puddle = smoothstep(0.765 - soft, 0.765 + soft, n) * uWet;
      // Wet grass is a little darker, right around the water it is soaked through.
      float damp = smoothstep(0.64, 0.765, n);
      // The water swallows more of the light the deeper it gets.
      float deep = smoothstep(0.765, 0.85, n);
      bottom = c * mix(vec3(0.6, 0.74, 0.72), vec3(0.16, 0.34, 0.4), deep) + vec3(0.0, 0.1, 0.14) * deep;
      return c * mix(1.0, 0.88 - 0.22 * damp, uWet);
    }
    /** The sky in the direction of 'way', with a few clouds that drift by. A grey one keeps a touch of blue, or it would not look like water. */
    vec3 mirrored(vec3 way) {
      float up = max(way.y, 0.0);
      vec3 c = mix(uMirror, uMirrorTop, smoothstep(0.1, 0.8, up));
      float cloud = uGloss > 0.75 ? cloudy(way.xz / (up + 0.3) + uTime * 0.027, 9.0, 0.1) : 0.0;
      float light = dot(c, vec3(0.3, 0.5, 0.2));
      return mix(c, light * vec3(0.46, 1.06, 1.36), 0.5) * (0.98 + cloud * 1.5);
    }
    /**
     * @param lit   the ground with all light on it
     * @param shine how much of the sky it throws back when it is wet
     * @param fine  noise as fine as blades and grains
     * @param n     normal and way to the eye, both in the frame of the camera
     */
    vec3 glossy(vec3 lit, vec2 p, float shine, vec4 fine, vec3 n, vec3 eye, float pixel) {
      // A film of water on blades and grains: more of the sky the lower one looks, broken up into small glints.
      float flat_ = 1.0 - clamp(dot(n, eye), 0.0, 1.0);
      float film = shine * uWet * (0.04 + 0.7 * flat_ * flat_ * flat_ * flat_) * (1.0 + fine.a * 2.0);
      vec3 c = mix(lit, uMirror, min(0.5, film));
      c += uMirror * smoothstep(0.18, 0.36, fine.b) * shine * uWet * (0.1 + flat_ * 0.4);
      if (puddle > 0.002) {
        vec3 up = eye * mat3(viewMatrix);
        float close = 1.0 - smoothstep(0.03, 0.2, pixel);
        vec3 drop = vec3(0.0);
        if (close > 0.0 && uGloss > 0.25) drop = (rings(p * 1.7, 1.1) + rings(p * 1.15 + 7.3, 0.8)) * close;
        // The breeze hardly moves it.
        float lap = cloudy(p + uTime * 0.06, 3.0, pixel) * 0.12;
        vec3 face = normalize(vec3(drop.x * 0.42 + lap, 1.0, lap - drop.y * 0.42));
        float low = 1.0 - clamp(dot(face, up), 0.0, 1.0);
        vec3 water = mix(bottom * uMirror * 1.2, mirrored(reflect(-up, face)), 0.2 + 0.7 * low * sqrt(low));
        water += uMirror * (max(0.0, drop.z) * 0.38 - max(0.0, -drop.z) * 0.1);
        if (uLamps > 0.0) water += lamplight(p) * (0.3 + max(0.0, drop.z) * 0.6);
        // Where the water ends it bends up and catches the light.
        water += uMirror * 0.3 * smoothstep(0.15, 0.5, puddle) * (1.0 - smoothstep(0.55, 0.98, puddle)) * close;
        c = mix(c, water, puddle);
      }
      return c;
    }
    vec3 snowed(vec3 c, vec2 p, float share) {
      float n = patches(p * 0.23) * 0.5 + patches(p * 0.9 + 5.0) * 0.32 + patches(p * 3.1) * 0.18;
      return mix(c, vec3(0.93, 0.97, 1.0), smoothstep(0.24, 0.5, n) * share * uSnow * 0.92);
    }`,
  );
}
/** Clock of the rain, it never stands still for long and starts over before the numbers get coarse. */
export const SHOWER = { value: 0 };

// ---- fog ----------------------------------------------------------------------

/**
 * Air between the eye and the hills on the horizon, the same on every course and in all weather. Up to `from` metres there
 * is nothing of it to be seen, so a hole is as clear at its end as at its beginning. It takes `deep` more metres to
 * swallow two thirds of the colours.
 */
const AIR = { from: 520, deep: 2700 };
// The fog begins behind the place the player looks at and gets thicker evenly from there: `fogNear` is where, `fogFar` how fast.
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - exp(min(0.0, fogNear - vFogDepth) / fogFar + min(0.0, ${AIR.from.toFixed(1)} - vFogDepth) / ${AIR.deep.toFixed(1)}));
#endif`;

/** Metres in which the fog swallows two thirds of the light. */
export function sightOf(): number {
  const { fog, rain, snow } = sky;
  const dense = rain * 0.0006 + snow * 0.0011 + smoothstep(fog) * 0.0115;
  return dense > 1e-5 ? 1 / dense : 1e7;
}

// ---- one picture after the other ---------------------------------------------------

/** Direction towards the sun or the moon. The moon always stands a little beside the way to the flag, where it can be seen. */
export function towardsSun(time: Daytime, world: HoleWorld, out = new THREE.Vector3()): THREE.Vector3 {
  if (time === "day") return out.set(-0.52, 0.72, 0.46).normalize();
  if (time === "sunrise") return out.set(0.92, 0.31, 0.3).normalize();
  if (time === "sunset") return out.set(-0.9, 0.3, 0.32).normalize();
  const a = moonAt(world);
  return out.set(Math.cos(a) * 0.72, 0.8, -Math.sin(a) * 0.72).normalize();
}
export function moonAt({ hole: { line, pin } }: HoleWorld): number {
  return Math.atan2(pin[1] - line[0][1], pin[0] - line[0][0]) - 0.24;
}

const mixed = new THREE.Color();
const near = (now: number, goal: number, step: number) => now + clamp(goal - now, -step, step);
/** Thickness of the clouds that changes the light. In a mostly blue sky nothing happens at all. */
const thick = (cover: number) => smoothstep((cover - 0.2) / 0.75);

const FALLS = ["rain", "snow", "fog"] as const;
const COLORS = ["sun", "above", "below", "glow", "cloud", "top", "middle", "horizon"] as const;
/** What a level lawn sees of the sun at each hour, see `towardsSun`. */
const EVEN: Record<Daytime, number> = { sunrise: LOWEST, day: 0.72, sunset: LOWEST, night: 0.74 };

/** @param at  true puts everything in place at once, for a scene that has not been seen yet */
export function advance(goal: Light, w: Weather, world: HoleWorld, dt: number, at: boolean): void {
  const step = at ? 1 : Math.min(dt, 0.1) / TURN;
  for (const t of DAYTIMES) sky.light[t] = near(sky.light[t], goal[t], step);
  sky.cover = near(sky.cover, w.cover, step);
  for (const k of FALLS) sky[k] = near(sky[k], w[k], step);
  sky.turning = sky.cover !== w.cover;
  for (const t of DAYTIMES) if (sky.light[t] !== goal[t]) sky.turning = true;
  for (const k of FALLS) if (sky[k] !== w[k]) sky.turning = true;
  sky.lamps = smoothstep((sky.light.night - 0.25) / 0.6);

  const cloudy = thick(sky.cover);
  const { light } = sky;
  for (const key of COLORS) {
    const c = sky[key].setRGB(0, 0, 0);
    for (const t of DAYTIMES) if (light[t]) c.add(mixed.copy(LOOKS[t][key]).multiplyScalar(light[t]));
  }
  const own = shared.uOwn.value.setRGB(0, 0, 0);
  const grey = GREY.setRGB(0, 0, 0);
  let bright = 0;
  let left = 0;
  let up = 0;
  for (const t of DAYTIMES) {
    const l = LOOKS[t];
    own.add(mixed.copy(l.own).multiplyScalar(light[t]));
    grey.add(mixed.copy(l.grey).multiplyScalar(light[t]));
    bright += l.bright * light[t];
    left += l.left * light[t];
    up += EVEN[t] * light[t];
  }
  // Rain clouds are darker, fog and snow are brighter than the grey sky they come with.
  grey.multiplyScalar(1 - 0.3 * sky.rain).lerp(mixed.setRGB(1, 1, 1).multiplyScalar(0.3 + 0.7 * light.day), 0.24 * Math.max(sky.fog, sky.snow) * (1 - light.night));
  // In the dark the fog holds the light of the moon, otherwise nobody would notice it.
  grey.lerp(MOONLIT, 0.5 * smoothstep(sky.fog * 1.4) * light.night);
  const closed = Math.max(cloudy, smoothstep(sky.fog * 1.6));
  sky.top.lerp(grey, closed);
  sky.middle.lerp(grey, closed);
  sky.horizon.lerp(grey, closed * 0.94);
  sky.glow.multiplyScalar(1 - 0.85 * closed);
  // What the sun loses comes back from everywhere, only a little less of it.
  sky.sun.lerp(mixed.setRGB(1, 1, 1).multiplyScalar(lightOf(sky.sun)), closed * 0.55);
  // Snow under a warm light would look like sand.
  for (const key of SHINES) sky[key].lerp(mixed.setRGB(0.96, 0.98, 1.04).multiplyScalar(lightOf(sky[key])), 0.8 * smoothstep(sky.snow * 1.6) * (1 - light.night));
  bright *= (1 - (0.2 - 0.08 * Math.max(sky.snow, sky.fog)) * closed) * (1 - 0.14 * sky.rain * (1 - light.night));
  left += (DULL - left) * closed;
  // Snow throws so much light back that it would burn out and lose its shape.
  bright *= 1 - 0.08 * (world.frozen ? 1 : smoothstep(sky.snow * 2.2));
  sky.strength = (bright * (1 - left) * Math.PI) / up;
  sky.soft = bright * left * Math.PI;
  own.multiplyScalar(1 - 0.12 * sky.rain);
  sky.cloud.lerp(mixed.copy(grey).multiplyScalar(1.12), closed * 0.9);
  sky.flat.copy(own).lerp(WHITE, 0.12);

  // Snow is so bright that half of the light is plenty.
  shared.uLamps.value = sky.lamps * (world.frozen ? 0.55 : 1);
  shared.uWet.value = smoothstep(sky.rain * 2.2);
  // On a course in winter it stays lying, whatever the sky looks like.
  shared.uSnow.value = world.frozen ? 1 : smoothstep(sky.snow * 2.2);
  shared.uMirror.value.copy(sky.middle).lerp(sky.horizon, 0.5).multiplyScalar(1 + 3.6 * light.night);
  shared.uMirrorTop.value.copy(sky.top).multiplyScalar(1 + 3.6 * light.night);
  SHOWER.value = (SHOWER.value + Math.min(dt, 0.1)) % 600;

  // The sun cannot wander with its shadows, they are drawn only once. So they fade, the sun moves and they come back.
  const time = timeOf(light);
  towardsSun(time, world, AIM);
  const still = SUN.distanceToSquared(AIM) < 1e-6;
  if (at) SUN.copy(AIM);
  else if (still) fade = near(fade, 1, dt * 1.1);
  else if (fade > 0) fade = near(fade, 0, dt * 1.6);
  else {
    SUN.lerp(AIM, 1 - Math.exp(-4 * dt)).normalize();
    if (SUN.distanceToSquared(AIM) < 4e-4) SUN.copy(AIM);
  }
  if (at) fade = 1;
  if (!still || fade < 1) sky.turning = true;
  sky.still = SUN.equals(AIM);
  if (sky.still && (at || sky.facing !== time)) {
    sky.facing = time;
    sky.drawn++;
  }
  sky.fade = fade;
  sky.shade = (fade * (1 - left)) / (1 - NOON.left);
  fadeShadows(sky.shade);
}
let fade = 1;
const AIM = new THREE.Vector3();
const GREY = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);
/** Fog at night. */
const MOONLIT = new THREE.Color("#8093b8");

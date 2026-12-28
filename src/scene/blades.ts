/**
 * Blades that really stand on the ground: a thick carpet around the camera, stalks with ears in the tall grass, and a nest
 * around the ball. Nothing of it is stored anywhere. A square of the course is one handful of numbers that says where in it
 * the tufts stand, and the shader asks the maps of the hole for each of them what grows there and how high the ground is.
 * All squares with the same shape of tufts are drawn in one go.
 *
 * Every tuft has a rank. The farther away it is, the fewer ranks are left, and those that are get wider. The last ones sink
 * into the ground, where the layers of Ground.tsx have the same tone. So nothing ever pops up.
 */
import * as THREE from "three";
import { hash2 } from "@/game/geom";
import { PLOT } from "@/game/lawn";
import { readsLaid } from "./baked";
import { borrow } from "./chip";
import { grain } from "./grain";
import { litByLamps, shared, snowedIn } from "./skylight";
import { cast, fields, grassInks, HIGH, SHADED, SWARD, wind } from "./sward";

/** Squares of the tall grass are this many times wider. */
export const WIDER = 2;

/** Where the ball lies: place, height of the ground there and drawn radius. Then how high the grass reaches around it, in radii, and how far it has closed. */
export const nest = { uNest: { value: new THREE.Vector4(0, 0, -1e6, 0.05) }, uHeld: { value: new THREE.Vector2() } };
/** Heights of the ground, see lawn.ts, with the lowest one and the step between two of them. */
export const relief = { uHeights: { value: null as THREE.DataTexture | null }, uLevel: { value: new THREE.Vector2() } };
/** Whoever throws a shadow that lies on the ground, where nobody would see it for all the grass: place, height and half the width. */
export const standing = { uBodies: { value: [new THREE.Vector4(), new THREE.Vector4()] } };

export type Kind = "blades" | "stalks" | "nest";
/** Up to where there are all tufts, and where the last ones are gone. */
export type Reach = { value: THREE.Vector2 };

const f = (n: number) => n.toFixed(4);

/** One tuft of the carpet: each blade has two corners at the foot, two where it bends and one at the tip. Far away it is one face only. */
function tuft(blades: number, bends = true): THREE.BufferGeometry {
  return strips(blades, 71, bends ? [[0, 1, 0], [0.5, 0.86, 0], [1, 0, 0]] : [[0, 1.25, 0], [1, 0, 0]], 0.085);
}
/** Blades of a tuft close to the camera, and farther away. The others shrink before they are left out. */
const FULL = 5;
const FEW = 3;
/** From this level on there are only a few, and from that one on they are single faces. */
const COARSE = 2;
const PLAIN = 4;
/** One tuft of tall grass: thin stalks with an ear at the end, which is wide in the middle. */
function stalks(count: number, bends = true): THREE.BufferGeometry {
  return strips(count, 83, bends ? [[0, 0.5, 0], [0.6, 0.38, 0.3], [0.86, 1.35, 1], [1, 0, 1]] : [[0, 0.5, 0], [0.86, 1.35, 1], [1, 0, 1]], 0.13);
}

/** `position` holds the side of the blade with its width, how far up it is, and how much of an ear it is. `blade` its direction, metres from the middle of the tuft, height and lean. */
function strips(count: number, seed: number, cuts: readonly (readonly [up: number, wide: number, ear: number])[], spread: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const own: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < count; i++) {
    const [a, b, c, d] = [1, 2, 3, 4].map((k) => hash2(i, k, seed));
    // The first ones have to look the same with and without the others. Their number is kept in the sign of the lean.
    const all = [i * 2.4 + a * 0.9, spread * (0.3 + 0.7 * b), 0.7 + 0.45 * c, (0.2 + 0.5 * d) * (i < FEW ? 1 : -1)];
    let before: number[] = [];
    for (const [up, wide, ear] of cuts) {
      const at = pos.length / 3;
      const row = wide ? [at, at + 1] : [at];
      for (const side of wide ? [-wide, wide] : [0]) {
        pos.push(side, up, ear);
        own.push(...all);
      }
      if (before.length === 2) index.push(before[0], before[1], row[0], ...(row.length === 2 ? [row[0], before[1], row[1]] : []));
      before = row;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("blade", new THREE.Float32BufferAttribute(own, 4));
  // Both come from the shader, but without them the material would be another one.
  // Four bytes for each corner: Safari would make a copy of anything else before it is drawn for the first time. To the material a colour of four numbers is a different thing, so it gets three of them.
  const n = pos.length / 3;
  g.setAttribute("color", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Uint8Array(n * 4).fill(255), 4), 3, 0, true));
  g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(n * 4).fill(73), 4, true));
  g.setIndex(index);
  return g;
}

/** Shares of the tufts for which there is a shape of its own, each about 0.7 times the one before. */
const LEVELS = 14;
const levelShare = (level: number) => 2 ** (-level / 2);
/** The level with enough tufts for this share of them. */
export const levelOf = (share: number): number => Math.max(0, Math.min(LEVELS - 1, Math.floor(-2 * Math.log2(Math.max(1e-6, share)) + 1e-6)));

/** Seeds in one row of their list. */
const ROW = 64;
/** All tufts of one shape. They are drawn in handfuls of so many, `plots` says for each of these where it belongs, see `handfulOf`. */
export type Bunch = { shape: THREE.InstancedBufferGeometry; handful: number; plots: THREE.InstancedBufferAttribute };
/** What a square gets at one level of detail: tufts of which shape, and how many handfuls of them. */
export type Share = { bunch: number; handfuls: number };
/**
 * The tufts of a square, at every level of detail. Any part of the list of seeds from the start on is spread evenly over the square.
 * @param most squares there can be at the same time
 */
export function squareOf(kind: "blades" | "stalks", many: number, most: number): { seeds: THREE.DataTexture; levels: Share[]; bunches: Bunch[] } {
  const side = kind === "blades" ? PLOT : PLOT * WIDER;
  const n = Math.max(1, Math.round(many * side * side));
  const rows = Math.ceil(n / ROW);
  // A handful may reach beyond the end of the list. The last rank of all is never shown.
  const seed = new Float32Array(rows * ROW * 4).fill(1);
  for (let i = 0; i < n; i++) {
    // Steps of the plastic number never come close to a place where they have been before. A little chance hides their order.
    const loose = 0.42 / Math.sqrt(i + 1);
    const [x, y] = [0.5 + i * 0.7548776662466927 + (hash2(i, 5, 91) - 0.5) * loose, 0.5 + i * 0.5698402909980532 + (hash2(i, 6, 91) - 0.5) * loose];
    seed.set([x - Math.floor(x), y - Math.floor(y), i / n, hash2(i, 7, 91)], i * 4);
  }
  const seeds = new THREE.DataTexture(seed, ROW, rows, THREE.RGBAFormat, THREE.FloatType);
  seeds.needsUpdate = true;
  /** Shapes with the level from which on each of them is good enough. */
  const kinds: [from: number, handful: number, one: THREE.BufferGeometry][] =
    kind === "stalks" ? [[0, 64, stalks(5)], [COARSE, 16, stalks(5, false)]] : [[0, 64, tuft(FULL)], [COARSE, 32, tuft(FEW)], [PLAIN, 16, tuft(FEW, false)]];
  const levels = Array.from({ length: LEVELS }, (_, k): Share => {
    const bunch = kinds.findLastIndex(([from]) => k >= from);
    return { bunch, handfuls: Math.ceil(Math.ceil(n * levelShare(k)) / kinds[bunch][1]) };
  });
  const bunches = kinds.map(([from, handful, one]): Bunch => {
    const plots = new THREE.InstancedBufferAttribute(new Float32Array(most * levels[from].handfuls), 1, false, handful);
    plots.setUsage(THREE.DynamicDrawUsage);
    const shape = borrow(new THREE.InstancedBufferGeometry(), one);
    shape.setAttribute("plot", plots);
    shape.instanceCount = 0;
    return { shape, handful, plots };
  });
  return { seeds, levels, bunches };
}
/** Three rows of tufts around the ball, and more and more scattered ones up to where nobody looks for it. Here the places are radii of the ball. */
export function nestOf(): THREE.InstancedBufferGeometry {
  const seed: number[] = [];
  for (const [row, count, from, to] of [[0, 15, 1.02, 1.3], [1, 22, 1.4, 2.1], [2, 26, 2.2, 3.4], [3, 30, 3.6, 7], [4, 44, 7, 15]] as const)
    for (let i = 0; i < count; i++) {
      const way = ((i + 0.8 * hash2(i, row, 93)) / count) * Math.PI * 2;
      const r = from + (to - from) * hash2(i, row + 5, 93);
      seed.push(Math.cos(way) * r, Math.sin(way) * r, 0, hash2(i, row + 9, 93));
    }
  const g = borrow(new THREE.InstancedBufferGeometry(), tuft(FULL));
  g.setAttribute("seed", new THREE.InstancedBufferAttribute(Float32Array.from(seed), 4));
  return g;
}

/** Tufts in the largest handful. The others have half as many or a quarter. */
const MOST = 64;
/** The most handfuls of a square. */
const HANDFULS = 64;
/**
 * Which handful of which square it is, all in one number. Where that square is and how high the ground is there the shader
 * finds out by itself, so that as little as possible has to be sent while the camera moves.
 * @param square its number, row by row
 */
export const handfulOf = (square: number, k: number, handful: number): number => (square * HANDFULS + k) * 4 + Math.log2(MOST / handful);
/** `begin` is the corner of the square, `level` the height of the ground in its middle. */
const seedOf = (side: number) => `
    int all = int(plot + 0.5);
    int handful = ${MOST} >> (all & 3);
    int square = all >> 8;
    int own = ((all >> 2) & ${HANDFULS - 1}) * handful + gl_InstanceID % handful;
    vec4 seed = texelFetch(uSeeds, ivec2(own % ${ROW}, own / ${ROW}), 0);
    int across = (textureSize(uHeights, 0).x + ${side - 1}) / ${side};
    ivec2 corner = ivec2(square % across, square / across) * ${side};
    vec2 begin = uArea.xy + 0.5 + vec2(corner);
    float level = levelAt(corner + ${side / 2});`;
/** Where the foot of the tuft is, what grows there and how it stands. */
const STANDS: Record<Kind, string> = {
  blades: `
    ${seedOf(PLOT)}
    vec2 at = begin + fract(seed.xy + begin * vec2(0.0371, 0.0617)) * ${f(PLOT)};
    float size = 1.0;`,
  stalks: `
    ${seedOf(PLOT * WIDER)}
    vec2 at = begin + fract(seed.xy + begin * vec2(0.0293, 0.0173)) * ${f(PLOT * WIDER)};
    float size = 1.0;`,
  nest: `
    vec2 at = uNest.xy + seed.xy * uNest.w;
    float size = clamp(uNest.w / 0.05, 1.0, 2.0);`,
};

/**
 * Grass that stands. All three kinds are made of the same lines, only the place of a tuft and its height differ.
 * @param reach see `Reach`
 * @param seeds see `squareOf`, the nest brings its own
 */
export function bladeMaterial(kind: Kind, reach: Reach, seeds: THREE.Texture | null = null): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => `grass ${kind}`;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, fields, grassInks, wind, cast, nest, relief, standing, { uFull: reach, uSeeds: { value: seeds }, uGrain: { value: grain() }, uWet: shared.uWet });
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 blade;
        attribute ${kind === "nest" ? "vec4 seed" : "float plot"};
        uniform sampler2D uGrain, uHeights, uSeeds;
        uniform vec4 uNest, uBodies[2];
        uniform vec3 uCast;
        uniform vec2 uFull, uHeld, uLevel;
        uniform float uFlutter, uWet;
        ${SWARD}
        float levelAt(ivec2 p) {
          vec2 v = texelFetch(uHeights, clamp(p, ivec2(0), textureSize(uHeights, 0) - 1), 0).rg * 255.0;
          return uLevel.x + (v.x * 256.0 + v.y) * uLevel.y;
        }`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        vec3 stands = vec3(0.0);
        vec3 facing = vec3(0.0, 1.0, 0.0);
        ${STANDS[kind]}
        float hold = uHeld.y * ${kind === "nest" ? "1.0" : "step(abs(uNest.z - level), 30.0)"};
        float off = distance(at, uNest.xy);
        ${
          kind === "nest"
            ? "float thin = 1.0;\nfloat kept = hold;"
            : `float away = distance(cameraPosition, vec3(at.x, level, -at.y));
        // Always as many of them on the same piece of the picture.
        float thin = max(1.0, away / uFull.x);
        float left = 1.0 / (thin * thin);
        float kept = (1.0 - smoothstep(left * 0.7, left, seed.z)) * (1.0 - smoothstep(uFull.y * 0.6, uFull.y, away));`
        }
        // Only a few dry blades look out of the snow.
        kept *= 1.0 - uFrozen * step(${kind === "stalks" ? "0.45" : "0.1"}, fract(seed.w * 3.1));
        if (kept > 0.002) {
          vec2 spot = (at - uArea.xy) / uArea.zw;
          float known = step(0.0, min(min(spot.x, spot.y), min(1.0 - spot.x, 1.0 - spot.y)));
          vec4 turf = metres(textureLod(uTurf, spot, 0.0));
          vec4 shore = textureLod(uShore, spot, 0.0);
          float rough = roughOf(turf);
          float cut = cutOf(turf);
          float wild = tallOf(shore) + (seed.w - 0.5) * 0.9;
          float grows = kept * known * smoothstep(0.0, 0.7, roomOf(shore)) * smoothstep(0.9, 1.6, bankOf(shore));
          ${
            kind === "stalks"
              ? `float high = ${f(HIGH.ears)} * (0.72 + 0.5 * fract(seed.w * 7.3)) * smoothstep(0.0, 0.9, wild) * step(0.1, rough);`
              : `float high = rough > 0.02 ? ROUGH_HIGH * (0.8 + 0.2 * smoothstep(0.0, 0.2, rough)) : cut > 0.02 ? ROUGH_HIGH * SEMI_SHARE : 0.0;
          high *= rough > 0.02 ? mix(1.0, ${f(HIGH.leaves / HIGH.rough)}, smoothstep(-0.2, 0.8, wild)) : 1.0;`
          }
          high *= grows * size;
          if (high > 0.004) {
            vec4 broad = textureLod(uGrain, at / 73.0, 1.0) - 0.5;
            vec4 mid = textureLod(uGrain, vec2(at.x * 0.8 - at.y * 0.6, at.x * 0.6 + at.y * 0.8) / 9.3, 2.0) - 0.5;
            // The same four heights tell how the ground falls away.
            vec2 cell = at - uArea.xy - 0.5;
            ivec2 i = ivec2(floor(cell));
            vec2 k = cell - floor(cell);
            vec4 h = vec4(levelAt(i), levelAt(i + ivec2(1, 0)), levelAt(i + ivec2(0, 1)), levelAt(i + ivec2(1, 1)));
            float ground = ${kind === "nest" ? "uNest.z" : "mix(mix(h.x, h.y, k.x), mix(h.z, h.w, k.x), k.y)"};
            facing = normalize(vec3(-mix(h.y - h.x, h.w - h.z, k.y), 1.0, mix(h.z - h.x, h.w - h.y, k.x)));

            float turn = blade.x + seed.w * 6.283;
            vec2 way = vec2(cos(turn), sin(turn));
            // Around the ball the grass is pushed aside, and no blade in front of it is so high that it could not be found.
            vec2 apart = (at - uNest.xy) / max(off, 0.001);
            float close = hold * (1.0 - smoothstep(uNest.w * 1.2, uNest.w * 2.0 + 0.35, off));
            ${kind === "stalks" ? "high *= 1.0 - 0.5 * hold * (1.0 - smoothstep(0.1, 0.5, off));" : "high = mix(high, min(high, uNest.w * uHeld.x + max(0.0, off - uNest.w) * (0.15 + 0.45 * uHeld.x)), hold);"}
            ${kind === "blades" ? "high *= 1.0 - hold * (1.0 - smoothstep(uNest.w * 0.7, uNest.w * 1.1, off));" : ""}
            high *= blade.z * (0.85 + 0.3 * fract(seed.w * 13.7));
            ${kind === "blades" ? "high *= max(step(0.0, blade.w), 1.0 - smoothstep(1.0, 1.4, thin));" : ""}

            float t = position.y;
            float gust = gustAt(at);
            vec2 blows = uWind * (0.15 + 0.85 * gust) * ${kind === "stalks" ? "1.15" : "mix(0.4, 0.75, smoothstep(-0.2, 0.8, wild))"};
            blows += vec2(sin(uFlutter + at.x * 2.1 + seed.w * 9.0), cos(uFlutter * 0.83 + at.y * 2.3)) * 0.06 * length(uWind);
            vec2 lean = way * abs(blade.w) * (1.0 - 0.6 * close) * (1.0 + 0.25 * uWet) + blows + apart * close * 0.75;
            float bent = min(0.8, dot(lean, lean) * 0.35);
            vec2 foot = at + way * blade.y * ${kind === "nest" ? "uNest.w * 6.0" : "min(2.5, thin)"};
            // Blades far away are wider, there are fewer of them.
            float wide = ${kind === "stalks" ? "0.0095 * pow(thin, 0.8)" : "mix(0.008, 0.0118, step(0.02, rough)) * size * pow(thin, 0.95)"};
            vec2 p = foot + lean * high * t * t + vec2(-way.y, way.x) * position.x * wide;
            stands = vec3(p.x, ground - 0.012 * size + high * t * (1.0 - bent * t), -p.y);

            vec3 green = mix(uSemi * (0.98 + broad.r * 0.12 + mid.r * 0.08), roughTone(broad, mid), step(0.02, rough));
            float own = fract(seed.w * 5.7 + blade.x);
            ${
              kind === "stalks"
                ? `vec3 straw = tallTone(broad, mid);
            vec3 tone = mix(mix(straw * 0.6, mix(straw, uTall, 0.5), smoothstep(0.1, 0.6, t)), mix(uTall, uTall3, 0.8 * own + 0.15), position.z);`
                : `// At the bottom it is dark, the tips stand in the light. Here and there a blade has dried.
            float straws = smoothstep(-0.1, 0.8, wild);
            vec3 tip = mix(green * 1.2, uTall, step(0.965, own) * 0.4 * (1.0 - uFrozen));
            tip = mix(tip, mix(tallTone(broad, mid), green, 0.25 * own) * 1.08, straws);
            float dark = ${kind === "nest" ? "0.7" : "depthAt(away)"};
            vec3 tone = mix(mix(green, tallTone(broad, mid) * 0.9, straws * 0.8) * mix(dark, 1.0, 0.35 * step(rough, 0.02)) * 0.94, tip * (0.86 + 0.28 * own), t);`
            }
            ${kind === "stalks" ? "" : "tone = mix(tone, mix(uTall * 0.8, uTall3, t), uFrozen);"}
            tone *= 1.0 + (gust - 0.5) * length(uWind) * ${kind === "stalks" ? "0.36" : "0.16"} * t;
            tone *= mix(vec3(${SHADED}), vec3(1.0), shore.g);
            // Shadows of the golfer and his cart lie on the ground, which nobody can see here.
            for (int n = 0; n < 2; n++) {
              vec2 from = p - uBodies[n].xy;
              vec2 along = -uCast.xy * uBodies[n].z;
              float s = clamp(dot(from, along) / max(dot(along, along), 1e-4), 0.0, 1.0);
              tone *= 1.0 - 0.42 * uCast.z * (1.0 - smoothstep(uBodies[n].w * 0.75, uBodies[n].w * 1.25, distance(from, along * s))) * step(0.01, uBodies[n].w);
            }
            vColor.rgb = tone;
          }
        }
        // They are drawn from the closest square on, so close to the camera no number is large.
        stands -= ${kind === "nest" ? "vec3(0.0)" : "modelMatrix[3].xyz * step(0.0001, dot(stands, stands))"};`,
      )
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = facing;")
      .replace("#include <begin_vertex>", "vec3 transformed = stands;");
    litByLamps(s);
    snowedIn(s, "0.2 + position.y * 0.75");
    s.fragmentShader = s.fragmentShader
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vColor.rgb * vLamp;")
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;");
    readsLaid(s, "1.0");
  };
  return mat;
}

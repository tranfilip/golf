/**
 * What things are made of. Every corner of a model knows its place on the surface it belongs to and the finish of that
 * surface, the shader draws the rest: grain of wood, bark, leaves, stone, cloth, tiles. There is not a single picture
 * behind it, only the noise of grain.ts, and all things made of the same stuff share one material.
 *
 * From far away each pattern runs into an even tone, so nothing flickers and distant things cost next to nothing.
 */
import * as THREE from "three";
import { C } from "@/game/palette";
import { grain } from "./grain";
import { shared } from "./skylight";

/** Numbers under which the shader knows them. Nothing happens to `plain` things. */
const KINDS = [
  "plain", "wood", "end", "painted", "bark", "birch", "leaf", "needle", "stone", "metal", "lacquer", "plastic", "rubber",
  "cloth", "knit", "canvas", "leather", "padded", "hair", "plaster", "tiles", "glass", "plush",
] as const;
export type Finish = (typeof KINDS)[number];
export const kindOf = Object.fromEntries(KINDS.map((k, i) => [k, i])) as Record<Finish, number>;

/** Colours of the palette that always stand for the same stuff, so that most parts do not have to name it. */
const STUFF = new Map<string, Finish>([
  ...[C.wood, C.woodLight, C.woodMid, C.woodDark].map((c) => [c, "wood"] as const),
  ...[C.bark, C.barkDark].map((c) => [c, "bark"] as const),
  [C.birchBark, "birch"],
  ...[...C.stone, C.road, C.rail].map((c) => [c, "stone"] as const),
  ...[C.metal, C.metalDark].map((c) => [c, "metal"] as const),
  ...[C.ink, C.red, C.yellow, C.teal, C.white].map((c) => [c, "plastic"] as const),
  [C.glass, "glass"],
]);
export const stuffOf = (color: unknown): Finish =>
  STUFF.get(typeof color === "string" ? color : Array.isArray(color) ? (color[1] as string) : "") ?? "plain";

/**
 * Patterns that run all the way around a trunk or a crown and have to meet on the other side: metres for one unit of the
 * pattern, and how many of them the noise takes to repeat. All others are mirrored there.
 */
export const AROUND: Partial<Record<Finish, { unit: number; by: number }>> = {
  bark: { unit: 0.15, by: 8 }, birch: { unit: 0.15, by: 8 }, leaf: { unit: 5.2, by: 1 }, needle: { unit: 0.62, by: 4 },
};
/** Patterns that belong to the middle of their part. The others begin somewhere else on every part, no two boards are alike. */
export const CENTRED: ReadonlySet<Finish> = new Set(["end", "tiles", "glass", "needle", "leather", "padded", "plain"]);

// ---- the patterns ---------------------------------------------------------------

/** Mean tones of the patterns of everything that grows, for whoever does without them. Without it one would see a tree change. */
export const MEAN: Partial<Record<Finish, readonly [number, number, number]>> = { leaf: [0.98, 1.02, 0.89], needle: [0.97, 0.98, 0.93], bark: [0.9, 0.89, 0.89], birch: [0.96, 0.95, 0.92] };

/** What they all make use of. `p` is the place on the surface, across the grain and along it, `d` the size of a pixel there. */
const KIT = /* glsl */ `
  uniform sampler2D uGrain;
  uniform float uWet;
  uniform vec3 uMirror, uMirrorTop;
  varying vec3 vLay;
  varying float vBare;
  /** Share of the sky that a surface mirrors, and how small its highlights are. */
  float gloss = 0.0;
  float keen = 30.0;
  /** Noise around 0, about as strong as 0.2. */
  vec4 grained(vec2 p, vec2 d) { return textureLod(uGrain, p, log2(max(1.0, max(d.x, d.y) * 256.0))) - 0.5; }
  /** Lines at all whole numbers, 'w' is half their width. Where they would be thinner than a pixel they turn into an even tone. */
  float lines(float t, float w, float px) {
    float soft = max(px * 0.75, w * 0.3);
    return mix(1.0 - smoothstep(w - soft, w + soft, abs(fract(t + 0.5) - 0.5)), 2.0 * w, smoothstep(0.2, 0.5, px));
  }
  float dice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`;

/** The grain of wood, shared by bare and painted boards: 'fibre' runs around 0, 'ring' is 1 on a dark line. */
const GRAIN = /* glsl */ `
  void timber(vec2 p, vec2 d, out float fibre, out float ring, out float knot) {
    vec4 n = grained(p * vec2(0.46, 0.11), d * vec2(0.46, 0.11));
    // Now and then there is a knot, the lines flow around it.
    vec2 q = p / vec2(0.31, 1.15);
    float own = dice(floor(q));
    vec2 k = (fract(q) - 0.5 - (vec2(own, fract(own * 7.3)) - 0.5) * 0.5) * vec2(0.31 * 30.0, 1.15 * 12.0);
    float near = dot(k, k);
    knot = own > 0.6 ? exp(-near * 1.4) : 0.0;
    float bulge = own > 0.6 ? exp(-near * 0.16) : 0.0;
    fibre = n.a;
    float t = p.x * 21.0 + n.r * 6.5 + n.g * 0.5 + bulge * 2.2 * sign(k.x);
    ring = lines(t, 0.13 + n.a * 0.12, d.x * 21.0) * (0.65 + n.r);
  }`;

const PATTERNS: Partial<Record<Finish, string>> = {
  wood: `
    float fibre, ring, knot;
    timber(p, d, fibre, ring, knot);
    c *= 1.0 + fibre * 0.42;
    c *= mix(vec3(1.0), vec3(0.6, 0.5, 0.44), clamp(ring * 0.78 + knot * 0.9, 0.0, 1.0));`,
  // Sawn across: rings around the heart.
  end: `
    vec4 n = grained(p * 1.7, d * 1.7);
    float r = length(p) * 34.0 + n.r * 2.4;
    c *= 1.1 + n.g * 0.2;
    c *= mix(vec3(1.0), vec3(0.62, 0.52, 0.46), lines(r, 0.17, max(d.x, d.y) * 34.0) * 0.75);`,
  painted: `
    float fibre, ring, knot;
    timber(p, d, fibre, ring, knot);
    c *= 1.0 + fibre * 0.16 - ring * 0.1 - knot * 0.1;
    gloss = 0.12;`,
  // Ridges that wander, meet and part again, with cracks across them and light on one side.
  bark: `
    vec4 n = grained(vec2(p.x / 8.0, p.y * 0.2), vec2(d.x / 8.0, d.y * 0.2));
    float t = p.x + n.r * 2.6;
    float wide = clamp(0.15 + n.g * 0.24, 0.05, 0.3);
    float groove = lines(t, wide, d.x);
    float crack = lines(p.y * 1.9 + dice(vec2(floor(t + 0.5), 3.0)) + n.a * 0.4, 0.05, d.y * 1.9) * (1.0 - groove);
    float lit = lines(t - wide - 0.1, 0.075, d.x) * (1.0 - groove);
    c *= 1.06 + n.a * 0.34 + n.r * 0.2;
    c *= mix(vec3(1.0), vec3(0.47, 0.42, 0.44), clamp(groove * 0.9 + crack * 0.5, 0.0, 1.0));
    c += c * vec3(0.5, 0.44, 0.36) * lit;`,
  // White, with short dark dashes across.
  birch: `
    vec4 n = grained(vec2(p.x / 8.0, p.y * 0.35), vec2(d.x / 8.0, d.y * 0.35));
    vec2 q = vec2(p.x * 0.5, p.y * 7.0);
    float own = dice(floor(q));
    vec2 k = abs(fract(q) - 0.5);
    float dash = step(0.62, own) * (1.0 - smoothstep(0.16 + own * 0.2, 0.24 + own * 0.2, k.x)) * (1.0 - smoothstep(0.1, 0.2 + d.y * 5.0, k.y));
    dash *= 1.0 - smoothstep(0.05, 0.16, d.y);
    c *= vec3(1.0, 0.985, 0.955) + n.r * vec3(0.16, 0.2, 0.26);
    c = mix(c, vec3(0.1, 0.11, 0.12), dash * 0.72);`,
  // Clumps of leaves, each a little different, dark where one ends and the next begins.
  leaf: `
    vec4 n = vTop.z < 0.999 ? grained(p, d) : vec4(0.0);
    if (vTop.z > 0.001) n = mix(n, grained(vTop.xy, dTop), vTop.z);
    c *= mix(vec3(0.82, 0.96, 1.02), vec3(1.13, 1.08, 0.74), clamp(0.5 + n.r * 1.25, 0.0, 1.0));
    c *= 1.0 + n.g * 0.8 + n.a * 0.16;
    // The brightest of them catch the sun.
    c += c * vec3(0.24, 0.18, 0.03) * smoothstep(0.14, 0.32, n.g);`,
  // Boughs side by side, needles along them. 'p.y' runs from 0 at the rim to 1 at the tip.
  needle: `
    vec4 n = grained(vec2(p.x / 4.0, p.y * 0.34), vec2(d.x / 4.0, d.y * 0.34));
    float rim = 1.0 - clamp(p.y, 0.0, 1.0);
    float gap = lines(p.x + n.r * 0.7 + 0.5, 0.05 + 0.2 * rim * rim, d.x) * rim;
    c *= mix(vec3(0.86, 0.96, 1.06), vec3(1.14, 1.05, 0.84), clamp(0.5 + n.r * 1.2, 0.0, 1.0));
    c *= 1.0 + n.a * 0.62 + n.g * 0.2 - gap * 0.36;`,
  // Blotches, specks and a few cracks.
  stone: `
    vec4 n = grained(p * 0.62, d * 0.62);
    vec4 s = grained(p * 1.9 + 0.37, d * 1.9);
    float thin = 1.3 * max(d.x, d.y);
    float crack = (1.0 - smoothstep(0.012, 0.022 + thin, abs(n.r - 0.05))) * smoothstep(-0.02, 0.16, s.r) * (1.0 - smoothstep(0.02, 0.09, thin));
    c *= mix(vec3(0.93, 0.98, 1.05), vec3(1.07, 1.03, 0.93), clamp(0.5 + n.r * 1.3, 0.0, 1.0));
    c *= 1.0 + n.r * 0.3 + n.g * 0.2 + s.b * 0.16 - 0.24 * smoothstep(0.2, 0.32, s.g) + 0.14 * smoothstep(0.22, 0.34, -s.g);
    c *= 1.0 - crack * 0.5;`,
  // Brushed along its length.
  metal: `
    vec4 n = grained(p * vec2(2.6, 0.24), d * vec2(2.6, 0.24));
    c *= 0.98 + n.a * 0.2 + n.r * 0.14;
    gloss = 0.5;
    keen = 26.0;`,
  lacquer: `
    vec4 n = grained(p * 0.5, d * 0.5);
    c *= 1.0 + n.r * 0.07;
    gloss = 0.5;
    keen = 90.0;`,
  plastic: `
    vec4 n = grained(p * 3.1, d * 3.1);
    c *= 1.0 + n.b * 0.07 + n.r * 0.09;
    gloss = 0.2;
    keen = 22.0;`,
  // Dull, with fine grooves around the wall of a tyre.
  rubber: `
    vec4 n = grained(p * 2.3, d * 2.3);
    c = c * (0.94 + n.r * 0.3 + n.b * 0.16) + vec3(0.006, 0.007, 0.008);
    c *= 1.0 + 0.9 * lines(p.y * 62.0, 0.2, d.y * 62.0) * 0.5;`,
  // Twill: thin slanting threads and a few soft creases.
  cloth: `
    vec4 n = grained(p * vec2(1.5, 1.1), d * vec2(1.5, 1.1));
    float px = (d.x + d.y) * 78.0;
    c *= 1.0 + n.r * 0.24 + n.b * 0.05;
    c *= 1.08 - 0.26 * lines((p.x + p.y) * 78.0, 0.24, px);`,
  // Rows of small v, as knitting looks from outside.
  knit: `
    vec2 q = vec2(p.x * 52.0, p.y * 62.0);
    float side = abs(fract(q.x) - 0.5);
    float px = max(d.x * 52.0, d.y * 62.0);
    vec4 n = grained(p * 1.4, d * 1.4);
    c *= 1.0 + n.r * 0.16;
    c *= 1.13 - 0.34 * lines(q.y - side * 1.3, 0.2, px) - 0.2 * lines(q.x, 0.1, px);`,
  // Plain weave, for roofs and awnings.
  canvas: `
    vec4 n = grained(p * vec2(0.8, 0.6), d * vec2(0.8, 0.6));
    c *= 1.0 + n.r * 0.16 + n.b * 0.05;
    c *= 1.07 - 0.16 * lines(p.x * 46.0, 0.2, d.x * 46.0) - 0.16 * lines(p.y * 46.0, 0.2, d.y * 46.0);`,
  leather: `
    vec4 n = grained(p * 3.4, d * 3.4);
    c *= 1.0 + n.g * 0.26 + n.r * 0.16;
    gloss = 0.16;
    keen = 12.0;`,
  // Leather sewn into channels, with stitches along the seams.
  padded: `
    vec4 n = grained(p * 3.4, d * 3.4);
    float t = p.x * 11.4;
    float bow = 1.0 - 2.0 * abs(fract(t) - 0.5);
    float clear = 1.0 - smoothstep(0.3, 0.8, d.x * 11.4);
    c *= 1.0 + n.g * 0.24 + n.r * 0.14 + (0.16 * sqrt(bow) - 0.12) * clear;
    c *= 1.0 - 0.42 * lines(t, 0.045, d.x * 11.4);
    c += c * 0.6 * (lines(t + 0.1, 0.018, d.x * 11.4) + lines(t - 0.1, 0.018, d.x * 11.4)) * step(0.45, fract(p.y * 55.0)) * (1.0 - smoothstep(0.004, 0.012, d.y)) * clear;
    gloss = 0.16;
    keen = 12.0;`,
  // Strands, some light and some dark.
  hair: `
    vec4 n = grained(p * vec2(1.7, 0.42), d * vec2(1.7, 0.42));
    float t = p.x * 46.0 + n.r * 5.0;
    c *= 1.03 + n.a * 0.5 + n.r * 0.2;
    c *= 1.0 - 0.34 * lines(t, 0.15, d.x * 46.0);
    c += c * 0.32 * lines(t + 0.42, 0.09, d.x * 46.0);
    gloss = 0.1;
    keen = 10.0;`,
  // Pile of a soft toy: short strokes in clumps, some of them lighter. The tips glow where it turns away from the eye.
  plush: `
    vec4 n = grained(p * vec2(2.9, 1.7), d * vec2(2.9, 1.7));
    vec4 s = grained(p * vec2(1.1, 0.8) + 0.31, d * vec2(1.1, 0.8));
    c *= 1.03 + n.a * 0.46 + n.g * 0.2 + s.r * 0.22;
    velvet = 0.34;`,
  // Put on by hand: broad soft patches and a fine rough surface.
  plaster: `
    vec4 n = grained(p * 0.23, d * 0.23);
    vec4 s = grained(p * 1.1, d * 1.1);
    c *= 1.0 + n.r * 0.13 + s.g * 0.09 + s.b * 0.08;`,
  // Rows of tiles that overlap, each a little different. 'p.y' runs up the slope.
  tiles: `
    c = tiled(c, p, d);`,
  // The sky in a pane, with two slanting gleams.
  glass: `
    float t = p.x * 0.8 - p.y;
    float px = d.x + d.y;
    float gleam = smoothstep(-px, px, t + 0.06) * (1.0 - smoothstep(-px, px, t - 0.2)) + 0.6 * smoothstep(-px, px, t - 0.27) * (1.0 - smoothstep(-px, px, t - 0.33));
    c *= 0.82 + 0.2 * smoothstep(-0.6, 0.7, p.y);
    c += (uMirror * 0.36 + 0.05) * gleam * (1.0 - uLamps * 0.8);
    gloss = 0.62;
    keen = 120.0;`,
};

/** Rows of tiles, also for the houses of the town, whose walls and roofs have a shader of their own. */
export const TILES = /* glsl */ `
  vec3 tiled(vec3 c, vec2 p, vec2 d) {
    vec2 q = p / vec2(0.46, 0.56);
    vec2 px = d / vec2(0.46, 0.56);
    float row = floor(q.y);
    q.x += 0.5 * mod(row, 2.0);
    float own = dice(vec2(floor(q.x), row));
    vec2 f = fract(q);
    float clear = 1.0 - smoothstep(0.25, 0.8, max(px.x, px.y));
    vec4 n = grained(p * 0.17, d * 0.17);
    c *= 1.0 + n.r * 0.22 + (own - 0.5) * 0.3 * clear;
    // Round across, in the shade of the row above and light along the lower edge.
    float bow = 1.0 - 4.0 * (f.x - 0.5) * (f.x - 0.5);
    float shade = 0.3 * smoothstep(0.62, 1.0, f.y) + 0.36 * lines(q.x, 0.05, px.x) + 0.42 * lines(q.y, 0.05, px.y);
    float light = 0.12 * bow + 0.2 * smoothstep(0.3, 0.08, f.y) * smoothstep(0.0, 0.08, f.y);
    return c * (1.0 + mix(-0.11, max(-0.52, light - shade), clear));
  }`;

/** Lays the sky and the sun on whatever is glossy or wet, after all the light. */
const SHEEN = /* glsl */ `
  gloss = max(gloss, 0.22 * uWet) * vBare;
  if (gloss > 0.01) {
    vec3 eye = normalize(vViewPosition);
    vec3 back = reflect(-eye, normal);
    float up = dot(back, viewMatrix[1].xyz);
    float low = 1.0 - clamp(dot(normal, eye), 0.0, 1.0);
    vec3 above = mix(mix(diffuseColor.rgb, uMirror, 0.25), mix(uMirror, uMirrorTop, smoothstep(0.1, 0.9, up)), smoothstep(-0.18, 0.12, up));
    outgoingLight = mix(outgoingLight, above, gloss * (0.035 + 0.6 * low * low * low * low));
    #if NUM_DIR_LIGHTS > 0
      // No highlight where the sun does not get to.
      float sunny = reflectedLight.directDiffuse.g * PI / max(1e-4, diffuseColor.g * directionalLights[0].color.g);
      outgoingLight += directionalLights[0].color * (pow(max(0.0, dot(back, directionalLights[0].direction)), keen) * smoothstep(0.02, 0.3, sunny) * gloss * 0.42);
    #endif
  }`;

/** Light that gets caught between the hairs of a soft toy, seen along its edges. */
const VELVET = /* glsl */ `
  float edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  outgoingLight *= 1.0 + velvet * edge * edge;`;

/** How much each of them soaks up in the rain, the rest only gets shiny. */
const DRY: ReadonlySet<Finish> = new Set(["metal", "lacquer", "plastic", "glass", "leather", "padded", "rubber"]);

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/**
 * Teaches a material the finishes it is used with. The fewer there are, the shorter is its shader.
 * It comes after `litByLamps` and `snowedIn`, and before anything that changes the colours once more.
 */
export function finished(s: Shader, kinds: readonly Finish[]): void {
  if (!kinds.length) return;
  const { uWet, uMirror, uMirrorTop, uPattern } = shared;
  Object.assign(s.uniforms, { uWet, uMirror, uMirrorTop, uPattern, uGrain: { value: grain() }, uLamps: shared.uLamps });
  const leafy = kinds.includes("leaf");
  const has = (...list: Finish[]) => list.some((k) => kinds.includes(k));
  s.vertexShader = s.vertexShader
    .replace("#include <common>", `#include <common>\nattribute vec3 lay;\nvarying vec3 vLay;\nvarying float vBare;\n${leafy ? "varying vec3 vTop;" : ""}`)
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vLay = lay;
      ${/uniform float uSnow/.test(s.vertexShader) ? "vBare = 1.0 - uSnow * smoothstep(0.35, 0.8, objectNormal.y);" : "vBare = 1.0;"}
      ${leafy ? `vTop = vec3(position.xz / ${AROUND.leaf!.unit.toFixed(1)}, smoothstep(0.55, 0.85, normal.y));` : ""}`,
    );
  const chain = kinds.map((k) => `if (kind == ${kindOf[k]}) {${PATTERNS[k]}\n}`).join(" else ");
  // Trees fill the picture, on a slow device they get by with one tone. Everything else keeps its pattern.
  const mean = kinds !== GROWN ? "" : `vec3 even = c * ${kinds.reduceRight((rest, k) => `(kind == ${kindOf[k]} ? vec3(${MEAN[k]!.map((v) => v.toFixed(2))}) : ${rest})`, "vec3(1.0)")};
        if (uPattern <= 0.0) return even;`;
  const dry = kinds.filter((k) => DRY.has(k)).map((k) => `kind == ${kindOf[k]}`);
  s.fragmentShader = s.fragmentShader
    .replace("#include <common>", `#include <common>
      ${s.fragmentShader.includes("uniform float uLamps") ? "" : "uniform float uLamps;"}
      uniform float uPattern;
      ${KIT}
      ${has("plush") ? "float velvet = 0.0;" : ""}
      ${leafy ? "varying vec3 vTop;" : ""}
      ${has("wood", "painted") ? GRAIN : ""}
      ${has("tiles") ? TILES : ""}
      vec3 dressed(vec3 c, int kind, vec2 p, vec2 d, vec2 dTop) {
        ${mean}
        ${chain}
        return ${mean ? "mix(even, c, min(1.0, uPattern * 2.0))" : "c"};
      }`)
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      {
        int kind = int(vLay.z + 0.5);
        vec2 d = max(abs(dFdx(vLay.xy)), abs(dFdy(vLay.xy)));
        ${leafy ? "vec2 dTop = max(abs(dFdx(vTop.xy)), abs(dFdy(vTop.xy)));" : "vec2 dTop = vec2(0.0);"}
        if (kind > 0) {
          diffuseColor.rgb = mix(diffuseColor.rgb, max(vec3(0.0), dressed(diffuseColor.rgb, kind, vLay.xy, d, dTop)), vBare);
          diffuseColor.rgb *= 1.0 - ${dry.length ? `(${dry.join(" || ")} ? 0.04 : 0.17)` : "0.12"} * uWet * vBare;
        }
      }`,
    )
    .replace("#include <opaque_fragment>", `${SHEEN}${has("plush") ? VELVET : ""}\n#include <opaque_fragment>`);
}

/** Finishes that go together on one material. */
export const YARD: readonly Finish[] = ["wood", "end", "painted", "stone", "metal", "lacquer", "plastic", "canvas"];
export const HOUSE: readonly Finish[] = ["plaster", "tiles", "glass", "wood", "end", "painted", "stone", "metal", "plastic", "canvas", "leaf"];
export const RIDE: readonly Finish[] = ["lacquer", "plastic", "leather", "padded", "rubber", "canvas", "cloth", "metal", "glass", "knit"];
export const WEAR: readonly Finish[] = ["cloth", "knit", "leather", "hair", "metal", "lacquer", "plastic", "rubber"];
export const SOFT: readonly Finish[] = ["plush", "knit", "lacquer", "metal", "plastic"];
export const GROWN: readonly Finish[] = ["leaf", "needle", "bark", "birch"];

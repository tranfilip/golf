/** One clock and one breeze for everything that moves by itself: leaves, grass, water and wings. */
import * as THREE from "three";
import { SIEVE } from "./fading";
import { finished, GROWN } from "./finish";
import { LOOKUP } from "./ledger";
import { litByLamps, snowedIn } from "./skylight";

export const breeze = { value: 0 };

const SWAY = /* glsl */ `
  uniform float uTime;
  vec2 breeze(vec2 at) {
    float gust = 0.65 + 0.35 * sin(uTime * 0.37 + at.x * 0.013 + at.y * 0.021);
    return vec2(
      sin(uTime * 1.25 + at.x * 0.11 + at.y * 0.07) + 0.4 * sin(uTime * 2.9 + at.x * 0.31),
      cos(uTime * 1.05 + at.x * 0.06 - at.y * 0.12) * 0.7
    ) * gust;
  }`;

/**
 * Crowns bend more the higher they are, trunks hardly move. `book` tells where each tree stands, see ledger.ts: the first four
 * numbers are its place and its size, then come cosine and sine of its turn, how light it is and how warm. A tree with
 * a number below zero is there, but far too small to be seen. The numbers begin with 1.
 * @param kind  "glass" is for trees one can see through, next to the number of each stands how much is left of it. "fading"
 *              is for those that get another model: there it is the share that the new one has already, and the same below
 *              zero for the old one.
 */
export function treeMaterial(book: { value: THREE.Texture | null }, kind: "solid" | "glass" | "fading" = "solid"): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: kind === "glass" });
  mat.customProgramCacheKey = () => `${kind} tree`;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = breeze;
    s.uniforms.uTrees = book;
    s.vertexShader = s.vertexShader
      // From here on the shader is one for copies of a model, only that it finds out for itself where they stand.
      .replace("#include <common>", `#include <common>
        #define USE_INSTANCING
        #define USE_INSTANCING_COLOR
        attribute ${kind === "solid" ? "float" : "vec2"} tree;
        uniform highp sampler2D uTrees;
        mat4 instanceMatrix;
        vec3 instanceColor;
        ${LOOKUP}
        void plant(float number) {
          vec4 stand = lookup(uTrees, abs(number) - 1.0, 0);
          vec4 look = lookup(uTrees, abs(number) - 1.0, 1);
          float there = number < 0.0 ? 0.0001 : 1.0;
          vec2 turn = look.xy * there;
          instanceMatrix = mat4(turn.x, 0.0, -turn.y, 0.0, 0.0, stand.w * there, 0.0, 0.0, turn.y, 0.0, turn.x, 0.0, stand.xyz, 1.0);
          // Some are a little more yellow, others a little more blue.
          instanceColor = look.z * vec3(0.99 + look.w * 0.14, 1.0, 0.98 - look.w * 0.22);
        }
        ${SWAY}`)
      .replace("void main() {", `void main() {\n  plant(${kind === "solid" ? "tree" : "tree.x"});`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec2 lean = breeze(instanceMatrix[3].xz);
        float high = max(0.0, transformed.y - 1.0);
        float flutter = sin(uTime * 3.4 + transformed.x * 2.3 + transformed.z * 1.9 + instanceMatrix[3].x) * 0.012 * min(high, 3.0);
        transformed.xz += lean * 0.0032 * high * high + flutter;`,
      );
    // The higher a branch, the less of the light of a lamp gets there.
    litByLamps(s, "(1.0 / (1.0 + 0.05 * transformed.y * transformed.y))");
    snowedIn(s, "smoothstep(0.12, 0.7, objectNormal.y) * 0.92");
    finished(s, GROWN);
    // A little light of their own keeps the shaded side of a crown fresh.
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * (uOwn * 0.05 + vLamp);");
    if (kind === "solid") return;
    s.vertexShader = s.vertexShader.replace("#include <common>", "varying float vSeen;\n#include <common>").replace("#include <begin_vertex>", "vSeen = tree.y;\n#include <begin_vertex>");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `varying float vSeen;\n#include <common>\n${SIEVE}`);
    s.fragmentShader =
      kind === "glass"
        ? s.fragmentShader.replace("#include <opaque_fragment>", "diffuseColor.a = vSeen;\n#include <opaque_fragment>")
        : s.fragmentShader.replace("void main() {", "void main() {\n  if (vSeen > 0.0 ? sieve() >= vSeen : sieve() < -vSeen) discard;");
  };
  return mat;
}

/**
 * Clumps of grass that all share one model. `book` tells where each of them stands and how large it is, then its turn and its
 * tone, see ledger.ts. Around the ball in `clear` they bend away, so that nothing hides it. `reach` says at which distance
 * they begin to shrink and at which they are gone.
 */
export function tuftMaterial(book: { value: THREE.Texture | null }, reach: { value: THREE.Vector2 }, clear: { value: THREE.Vector2 }): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = breeze;
    s.uniforms.uTufts = book;
    s.uniforms.uClear = clear;
    s.uniforms.uReach = reach;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float tuft;\nuniform highp sampler2D uTufts;\nvec4 foot;\nvec2 look;\nuniform vec2 uClear, uReach;\n${LOOKUP}\n${SWAY}`)
      .replace("void main() {", "void main() {\n  foot = lookup(uTufts, tuft, 0);\n  look = lookup(uTufts, tuft, 1).xy;")
      // Some are fresh and dark, others have dried in the sun. At the bottom they all look like the ground.
      .replace("#include <color_vertex>", "#include <color_vertex>\nvColor.rgb *= mix(vec3(0.84, 0.95, 0.94), vec3(1.2, 1.06, 0.82), look.y);")
      .replace(
        "#include <begin_vertex>",
        `float away = distance(cameraPosition, foot.xyz);
        float size = foot.w * (1.0 - smoothstep(uReach.x, uReach.y, away)) * smoothstep(0.35, 1.5, distance(foot.xz, uClear));
        vec2 turn = vec2(cos(look.x), sin(look.x));
        vec3 transformed = vec3(position.x * turn.x - position.z * turn.y, position.y, position.x * turn.y + position.z * turn.x) * size;
        transformed.xz += breeze(foot.xz * 2.2) * transformed.y * 0.16;
        float bend = transformed.y;
        transformed += foot.xyz;`,
      );
    litByLamps(s);
    snowedIn(s, "0.25 + bend * 0.9");
    s.fragmentShader = s.fragmentShader
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vColor.rgb * vLamp;")
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;");
  };
  return mat;
}

/** Grass baked into patches: `root` is the foot of each plant, `bend` how far its vertices follow the wind. */
export function floraMaterial(reach: { value: THREE.Vector2 }): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = breeze;
    s.uniforms.uReach = reach;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec3 root;\nattribute float bend;\nuniform vec2 uReach;\n${SWAY}`)
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = position;
        transformed.xz += breeze(root.xz * 2.2) * bend * 0.16;
        // Plants grow out of the ground as the camera comes closer, nothing pops up.
        float away = distance(cameraPosition, root);
        transformed = mix(root, transformed, 1.0 - smoothstep(uReach.x, uReach.y, away));`,
      );
    litByLamps(s);
    snowedIn(s, "0.25 + bend * 0.9");
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vColor.rgb * vLamp;");
    // Lit like the ground it stands on, whichever way a blade happens to face.
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;");
  };
  return mat;
}

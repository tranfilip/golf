/** One clock and one breeze for everything that moves by itself: leaves, grass, water and wings. */
import * as THREE from "three";
import { SIEVE } from "./fading";
import { finished, GROWN } from "./finish";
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
 * Instanced crowns bend more the higher they are, trunks hardly move.
 * @param kind  "glass" is for trees one can see through, `seen` tells how much is left of each. "fading" is for those that
 *              get another model: there `seen` is the share that the new one has already, and the same below zero for the old one.
 */
export function treeMaterial(kind: "solid" | "glass" | "fading" = "solid"): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: kind === "glass" });
  mat.customProgramCacheKey = () => `${kind} tree`;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = breeze;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${SWAY}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 lean = breeze(instanceMatrix[3].xz);
          float high = max(0.0, transformed.y - 1.0);
          float flutter = sin(uTime * 3.4 + transformed.x * 2.3 + transformed.z * 1.9 + instanceMatrix[3].x) * 0.012 * min(high, 3.0);
          transformed.xz += lean * 0.0032 * high * high + flutter;
        #endif`,
      );
    // The higher a branch, the less of the light of a lamp gets there.
    litByLamps(s, "(1.0 / (1.0 + 0.05 * transformed.y * transformed.y))");
    snowedIn(s, "smoothstep(0.12, 0.7, objectNormal.y) * 0.92");
    finished(s, GROWN);
    // A little light of their own keeps the shaded side of a crown fresh.
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * (uOwn * 0.05 + vLamp);");
    if (kind === "solid") return;
    s.vertexShader = s.vertexShader.replace("#include <common>", "attribute float seen;\nvarying float vSeen;\n#include <common>").replace("#include <begin_vertex>", "vSeen = seen;\n#include <begin_vertex>");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `varying float vSeen;\n#include <common>\n${SIEVE}`);
    s.fragmentShader =
      kind === "glass"
        ? s.fragmentShader.replace("#include <opaque_fragment>", "diffuseColor.a = vSeen;\n#include <opaque_fragment>")
        : s.fragmentShader.replace("void main() {", "void main() {\n  if (vSeen > 0.0 ? sieve() >= vSeen : sieve() < -vSeen) discard;");
  };
  return mat;
}

/**
 * Clumps of grass that all share one model. `foot` is where a clump stands and how large it is, `look` its turn and its
 * tone. Around the ball in `clear` they bend away, so that nothing hides it. `reach` says at which distance they begin to
 * shrink and at which they are gone.
 */
export function tuftMaterial(reach: { value: THREE.Vector2 }, clear: { value: THREE.Vector2 }): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = breeze;
    s.uniforms.uClear = clear;
    s.uniforms.uReach = reach;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec4 foot;\nattribute vec2 look;\nuniform vec2 uClear, uReach;\n${SWAY}`)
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

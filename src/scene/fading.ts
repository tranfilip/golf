/** How things come and go without a jump: pixel by pixel, in a pattern too fine to be seen. */
import type * as THREE from "three";

/**
 * Thresholds between 0 and 1, one for each pixel. Of two models that take turns one is drawn where they are below a share
 * and the other one everywhere else: together they fill every pixel, at no time can one see through both of them.
 */
export const SIEVE = /* glsl */ `
  float sieve() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }`;

/** Share of the way after which things begin to fade into the distance. */
const BEGIN = 0.78;

/** Lets everything of this material fade away towards a distance from the camera in metres, corner by corner. Beyond it there is nothing left. */
export function fadesAway<T extends THREE.Material>(material: T, far: { value: number }): T {
  const [before, key] = [material.onBeforeCompile, material.customProgramCacheKey()];
  material.customProgramCacheKey = () => `${key} far`;
  material.onBeforeCompile = (s, gl) => {
    before.call(material, s, gl);
    s.uniforms.uFar = far;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "uniform float uFar;\nvarying float vNear;\n#include <common>")
      .replace("#include <fog_vertex>", `#include <fog_vertex>\nvNear = 1.0 - smoothstep(uFar * ${BEGIN}, uFar, distance(cameraPosition, (modelMatrix * vec4(transformed, 1.0)).xyz));`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `varying float vNear;\n#include <common>\n${SIEVE}`);
    s.fragmentShader = material.transparent
      ? s.fragmentShader.replace("#include <opaque_fragment>", "diffuseColor.a *= vNear;\n#include <opaque_fragment>")
      : s.fragmentShader.replace("void main() {", "void main() {\n  if (sieve() >= vNear) discard;");
  };
  return material;
}

/** What a thing in the scene consists of on the graphics chip. */
import * as THREE from "three";

/** Whoever changes his model on the way keeps all of them in `userData.models`. */
export const modelsOf = (o: THREE.Mesh): THREE.BufferGeometry[] => ((o.userData as { models?: THREE.BufferGeometry[] }).models ?? []).filter((model) => model !== o.geometry);

/** All textures a material reads, also those that only its own shader knows. */
export function texturesOf(gl: THREE.WebGLRenderer, material: THREE.Material, into: Set<THREE.Texture>): void {
  const { uniforms } = gl.properties.get(material) as { uniforms?: Record<string, THREE.IUniform> };
  for (const value of [...Object.values(material), ...Object.values(uniforms ?? {}).map((u) => u?.value)])
    if (value instanceof THREE.Texture && !(value as { isRenderTargetTexture?: boolean }).isRenderTargetTexture && value.image) into.add(value);
}

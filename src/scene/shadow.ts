/** Shadows of things that move. They are pressed flat onto the ground, the big shadow map stays untouched. */
import * as THREE from "three";
import { C } from "@/game/palette";

/** Direction towards the sun, shared with the light of the scene. */
export const SUN = new THREE.Vector3(-0.52, 0.72, 0.46).normalize();

export type Pressed = { material: THREE.MeshBasicMaterial; place(y: number, nx: number, nz: number): void };

/**
 * Material that draws any mesh as its own shadow on a plane. The stencil makes sure that
 * overlapping parts do not get darker twice. `mark` must differ between neighbouring objects.
 */
export function pressedShadow(mark: number): Pressed {
  const plane = { value: new THREE.Vector4(0, 1, 0, 0) };
  const material = new THREE.MeshBasicMaterial({
    color: C.ink, transparent: true, opacity: 0.27, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    stencilWrite: true, stencilRef: mark, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  });
  material.onBeforeCompile = (s) => {
    s.uniforms.uPlane = plane;
    s.uniforms.uSun = { value: SUN };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nuniform vec4 uPlane;\nuniform vec3 uSun;")
      .replace(
        "#include <project_vertex>",
        `vec4 spot = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          spot = instanceMatrix * spot;
        #endif
        spot = modelMatrix * spot;
        float over = max(0.0, dot(uPlane.xyz, spot.xyz) - uPlane.w);
        spot.xyz -= uSun * (over / dot(uPlane.xyz, uSun));
        spot.xyz += uPlane.xyz * 0.035;
        vec4 mvPosition = viewMatrix * spot;
        gl_Position = projectionMatrix * mvPosition;`,
      );
  };
  return {
    material,
    /** Ground under the object: a point on it is given by `offset` along the normal. */
    place(offset, nx, nz) {
      const l = 1 / Math.hypot(nx, 1, nz);
      plane.value.set(nx * l, l, nz * l, offset);
    },
  };
}

/** Plane through the ground at a place of the course, in the frame of the scene. */
export function pressAt(p: Pressed, x: number, y: number, height: (x: number, y: number) => number): void {
  const e = 0.7;
  const h = height(x, y);
  const nx = -(height(x + e, y) - height(x - e, y)) / (2 * e);
  const nz = (height(x, y + e) - height(x, y - e)) / (2 * e);
  const l = 1 / Math.hypot(nx, 1, nz);
  p.place((nx * x + h - nz * y) * l, nx, nz);
}

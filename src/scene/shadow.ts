/** Shadows of things that move. They are pressed flat onto the ground, the big shadow map stays untouched. */
import * as THREE from "three";
import { C } from "@/game/palette";
import type { Terrain } from "@/game/terrain";

/** Direction towards the sun or the moon, shared with the light of the scene. It moves with the time of the day, see `advance` in skylight.ts. */
export const SUN = new THREE.Vector3(-0.52, 0.72, 0.46).normalize();

/** One look into the shadow map, at the nth of five places around the point. */
const at = (n: number) => `texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( ${n}, 5, 0.6 ) * radius, shadowCoord.z ) )`;
/** How three works out one soft shadow: five samples that are turned at random for each pixel. */
const FIVE = /shadow = \(\s*(?:texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( \d, 5, phi \) \* radius, shadowCoord\.z \) \)[\s+]*){5}\) \* 0\.2;/;
/**
 * Turned at random they leave a pattern of dots on flat colours, the same ones for all give a clean soft edge. Nearly
 * every pixel lies fully in the sun or fully in the shade: where the three outer samples agree, the two between them
 * have nothing to add. Those are for the edges. A light whose shadows have no radius gets by with a single sample, which
 * is soft over one point of the map.
 */
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(FIVE, `if ( shadowRadius <= 0.0 ) shadow = texture( shadowMap, shadowCoord.xyz );
				else {
					shadow = ${at(2)} + ${at(3)} + ${at(4)};
					shadow = shadow <= 0.0 || shadow >= 3.0 ? shadow / 3.0 : ( shadow + ${at(0)} + ${at(1)} ) * 0.2;
				}`);

/** All materials that stand for a shadow, with their strength in full sunlight. */
const shadows = new Map<THREE.Material, number>();
/** Makes a shadow as weak as the light that throws it. */
export function fadesWithSun<T extends THREE.Material>(material: T): T {
  shadows.set(material, material.opacity);
  material.addEventListener("dispose", () => shadows.delete(material));
  return material;
}
export function fadeShadows(strength: number): void {
  for (const [material, full] of shadows) material.opacity = full * strength;
}

export const shadowMaterial = () =>
  fadesWithSun(new THREE.MeshBasicMaterial({
    color: C.ink, transparent: true, opacity: 0.46, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  }));

/**
 * Shadow of something that never moves, laid over the ground once and for all. Small things look as if they floated
 * without it, the shadow map of a whole hole is too coarse for them.
 * @param ground where the shadow comes to lie: `heightAt` is quick and good enough to find the place, `floorAt` knows
 *               paths and decks as well
 * @param sun    direction towards the light
 */
export function laidShadow(objects: THREE.BufferGeometry, ground: Pick<Terrain, "heightAt" | "floorAt">, sun: readonly number[]): THREE.BufferGeometry {
  const from = objects.getAttribute("position");
  const flat = new Float32Array(from.count * 3);
  const [sx, sy, sz] = sun;
  for (let i = 0; i < from.count; i++) {
    let x = from.getX(i);
    let y = from.getY(i);
    let z = from.getZ(i);
    // Along the ray of the sun until it meets the ground.
    for (let k = 0; k < 3; k++) {
      const over = (y - ground.heightAt(x, -z)) / sy;
      x -= sx * over;
      y -= sy * over;
      z -= sz * over;
    }
    flat[i * 3] = x;
    flat[i * 3 + 1] = ground.floorAt(x, -z) + 0.03;
    flat[i * 3 + 2] = z;
  }
  // The side in the light already covers all of it. Pressed flat, it faces upwards.
  const index: number[] = [];
  const all = objects.index!.array;
  for (let i = 0; i < all.length; i += 3) {
    const [a, b, c] = [all[i] * 3, all[i + 1] * 3, all[i + 2] * 3];
    const up = (flat[b + 2] - flat[a + 2]) * (flat[c] - flat[a]) - (flat[b] - flat[a]) * (flat[c + 2] - flat[a + 2]);
    if (up > 1e-7) index.push(all[i], all[i + 1], all[i + 2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(flat, 3));
  g.setIndex(index);
  return g;
}

export type Pressed = { material: THREE.MeshBasicMaterial; place(y: number, nx: number, nz: number): void };

/**
 * Material that draws any mesh as its own shadow on a plane. The stencil makes sure that
 * overlapping parts and objects do not get darker twice.
 */
export function pressedShadow(): Pressed {
  const plane = { value: new THREE.Vector4(0, 1, 0, 0) };
  const material = shadowMaterial();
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

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { readsLaid } from "../src/scene/baked.ts";
import { crowd } from "../src/scene/shapes.ts";

describe("the painted shadows", () => {
  it("find their places in the shaders of three.js, which may change with every version", () => {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.lambert;
    const s = { uniforms: {}, vertexShader, fragmentShader } as unknown as Parameters<typeof readsLaid>[0];
    readsLaid(s, "1.0");
    expect(s.vertexShader).toContain("vLaid = (uLaidAt * vec3(worldPosition.xz, 1.0)).xy;");
    expect(s.fragmentShader).toContain("float laidShadow(");
    expect(s.fragmentShader).toContain("laidShadow( directionalShadowMap[ i ]");
    expect(s.fragmentShader).not.toContain("? getShadow( directionalShadowMap");
    expect(s.uniforms).toHaveProperty("uLaidMap");
  });
});

describe("a crowd", () => {
  it("draws those that are in the picture, wherever they have moved to", () => {
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial(), 8);
    const { places, moved } = crowd(mesh);
    const stand = (i: number, x: number, z: number) => void (places[i] = new THREE.Matrix4().makeTranslation(x, 0, z));
    for (let i = 0; i < 8; i++) stand(i, 0, i % 2 ? -20 - i : 20 + i);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    const edges = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix);
    const shown = () => {
      const there = mesh.intersectsFrustum(edges);
      const at = new THREE.Matrix4();
      return there ? Array.from({ length: mesh.count }, (_, i) => (mesh.getMatrixAt(i, at), at.elements[14])) : [];
    };
    expect(shown()).toEqual([-21, -23, -25, -27]);
    stand(3, 0, 50);
    stand(4, 0, -40);
    moved();
    expect(shown()).toEqual([-21, -40, -25, -27]);
    for (let i = 0; i < 8; i++) stand(i, 0, 5);
    moved();
    expect(shown()).toEqual([]);
  });
});

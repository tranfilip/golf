import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { hash2 } from "../src/game/geom.ts";
import { modelIn, modelOut, type Model } from "../src/scene/packed.ts";
import { drawsSlices, inSlices } from "../src/scene/slices.ts";

/** Many small boxes, thrown all over a hole that is 400 metres long. */
function village(boxes: number): Model {
  const [position, index]: [number[], number[]] = [[], []];
  for (let b = 0; b < boxes; b++) {
    const box = new THREE.BoxGeometry(2, 2, 2).translate(hash2(b, 1) * 460 - 230, hash2(b, 2) * 20, hash2(b, 3) * 160 - 80);
    index.push(...Array.from(box.index!.array, (i) => i + position.length / 3));
    position.push(...box.getAttribute("position").array);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  return modelIn(g);
}
const line = [[-200, 0], [200, 30]] as const;
const facesOf = (index: ArrayLike<number>, from = 0, to = index.length) =>
  Array.from({ length: (to - from) / 3 }, (_, f) => [0, 1, 2].map((k) => index[from + f * 3 + k]).join());

describe("models in slices", () => {
  const plain = village(400);
  const model = inSlices(plain, [...line[0]], [...line[1]]);
  it("keep all their faces", () => {
    expect(model.slices!.length).toBeGreaterThan(7 * 10);
    expect(facesOf(model.index!)).not.toEqual(facesOf(plain.index!));
    expect(facesOf(model.index!).sort()).toEqual(facesOf(plain.index!).sort());
    expect(model.data).toBe(plain.data);
  });
  it("stay as they are when they are small", () => {
    const small = village(20);
    expect(inSlices(small, [...line[0]], [...line[1]])).toBe(small);
  });
  it("leave out nothing that is in the picture, but most of what is not", () => {
    const mesh = new THREE.Mesh(modelOut(model));
    drawsSlices(mesh);
    const at = mesh.geometry.getAttribute("position");
    const index = mesh.geometry.index!;
    const [corner, box, edges] = [new THREE.Vector3(), new THREE.Box3(), new THREE.Frustum()];
    let drawn = 0;
    for (let n = 0; n < 60; n++) {
      const camera = new THREE.PerspectiveCamera(50, 0.5, 0.4, 11000);
      const x = hash2(n, 4) * 400 - 200;
      camera.position.set(x, 12, hash2(n, 5) * 40 - 20);
      // Half of the time towards the flag, as in the game.
      camera.lookAt(n % 2 ? new THREE.Vector3(230, 0, -30) : new THREE.Vector3(hash2(n, 6) * 400 - 200, 0, hash2(n, 7) * 200 - 100));
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      edges.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const shown = mesh.intersectsFrustum(edges);
      mesh.onBeforeRender({} as never, {} as never, camera, mesh.geometry, mesh.material as THREE.Material, {} as never);
      const { start, count } = mesh.geometry.drawRange;
      if (shown && n % 2) drawn += count / index.count / 30;
      for (let i = 0; i < index.count; i += 3) {
        if (shown && i >= start && i < start + count) continue;
        box.makeEmpty();
        for (let k = 0; k < 3; k++) box.expandByPoint(corner.fromBufferAttribute(at, index.getX(i + k)));
        if (edges.intersectsBox(box)) expect.fail(`face ${i / 3} is missing in picture ${n}`);
      }
    }
    expect(drawn).toBeLessThan(0.55);
  });
  it("leave out what is too far away to be seen, and nothing else", () => {
    const mesh = new THREE.Mesh(modelOut(model));
    const far = { value: 90 };
    drawsSlices(mesh, far);
    const at = mesh.geometry.getAttribute("position");
    const index = mesh.geometry.index!;
    const camera = new THREE.PerspectiveCamera(50, 0.5, 0.4, 11000);
    camera.position.set(110, 12, 0);
    camera.lookAt(-200, 0, 0);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const edges = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const draw = () => {
      mesh.onBeforeRender({} as never, {} as never, camera, mesh.geometry, mesh.material as THREE.Material, {} as never);
      return { ...mesh.geometry.drawRange };
    };
    const near = draw();
    const [corner, box] = [new THREE.Vector3(), new THREE.Box3()];
    for (let i = 0; i < index.count; i += 3) {
      if (i >= near.start && i < near.start + near.count) continue;
      const corners = [0, 1, 2].map((k) => corner.fromBufferAttribute(at, index.getX(i + k)).clone());
      if (edges.intersectsBox(box.setFromPoints(corners))) expect(Math.min(...corners.map((c) => c.distanceTo(camera.position))), `face ${i / 3}`).toBeGreaterThanOrEqual(far.value);
    }
    far.value = Infinity;
    expect(near.count).toBeLessThan(draw().count * 0.6);
  });
  it("are drawn as a whole into the shadow map", () => {
    const mesh = new THREE.Mesh(modelOut(model));
    drawsSlices(mesh);
    mesh.geometry.setDrawRange(30, 60);
    mesh.onBeforeShadow({} as never, {} as never, {} as never, {} as never, mesh.geometry, mesh.material as THREE.Material, {} as never);
    expect(mesh.geometry.drawRange).toEqual({ start: 0, count: Infinity });
  });
});

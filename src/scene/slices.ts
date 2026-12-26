/**
 * Everything of one kind that stands around a hole is a single model, which saves a lot of work, but most of it is
 * usually behind the camera. So its faces are put in order: along the hole on one side and back on the other one. What the
 * camera sees is then nearly always one piece of the list, and only that piece is drawn.
 */
import * as THREE from "three";
import type { Vec2 } from "@/game/geom";
import type { Model } from "./packed";

/** Faces in one slice at least, and the most slices of one model. */
const SLICE = { faces: 200, most: 48 };
/** Numbers for each slice: where it ends in the list of corners, and the box around it. */
const EACH = 7;

/** Puts the faces of a model in order. Nothing else about it changes, the picture stays the same. */
export function inSlices(model: Model, [ax, ay]: Vec2, [bx, by]: Vec2): Model {
  const { index } = model;
  const at = model.data.find((d) => d.name === "position")!.array;
  const faces = index ? index.length / 3 : 0;
  const many = Math.min(SLICE.most, Math.floor(faces / SLICE.faces));
  if (!index || many < 2) return model;
  const far = Math.hypot(bx - ax, by - ay) || 1;
  const [dx, dy] = [(bx - ax) / far, (by - ay) / far];
  // A place on the way and the number of the face in one, plain numbers are sorted the fastest.
  const keys = new Float64Array(faces);
  for (let f = 0; f < faces; f++) {
    let [x, y] = [0, 0];
    for (let k = 0; k < 3; k++) {
      x += at[index[f * 3 + k] * 3] / 3 - ax / 3;
      y -= at[index[f * 3 + k] * 3 + 2] / 3 + ay / 3;
    }
    const along = Math.round(Math.min(9999, Math.max(-9999, x * dx + y * dy)) * 8);
    keys[f] = (x * dy - y * dx < 0 ? along : 2e6 - along) * 2 ** 26 + f;
  }
  keys.sort();
  const sorted = new (index.constructor as typeof Uint32Array)(index.length);
  const slices = new Float32Array(many * EACH);
  for (let s = 0, n = 0; s < many; s++) {
    const end = Math.round((faces * (s + 1)) / many);
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (; n < end; n++) {
      const f = ((keys[n] % 2 ** 26) + 2 ** 26) % 2 ** 26;
      for (let k = 0; k < 3; k++) {
        const corner = (sorted[n * 3 + k] = index[f * 3 + k]);
        for (let d = 0; d < 3; d++) {
          box[d] = Math.min(box[d], at[corner * 3 + d]);
          box[d + 3] = Math.max(box[d + 3], at[corner * 3 + d]);
        }
      }
    }
    slices.set([end * 3, ...box], s * EACH);
  }
  return { ...model, index: sorted, slices };
}

const [BOX, EDGES, VIEW, EYE] = [new THREE.Box3(), new THREE.Frustum(), new THREE.Matrix4(), new THREE.Vector3()];
/**
 * Draws only the piece of a model that is in the picture. The model has to stand in the scene as it is, without a place of its own.
 * @param far metres to which it can be seen at all, see fading.ts. Beyond that not a single pixel is left of it, so there is nothing to draw.
 */
export function drawsSlices(mesh: THREE.Mesh, far?: { value: number }): void {
  const seen = (edges: THREE.Frustum | THREE.FrustumArray, slices: Float32Array, s: number) => {
    BOX.min.fromArray(slices, s * EACH + 1);
    BOX.max.fromArray(slices, s * EACH + 4);
    return edges.intersectsBox(BOX);
  };
  /** To be asked right after `seen`, which has put the box there. */
  const near = () => !far || BOX.distanceToPoint(EYE) < far.value;
  const sphere = mesh.intersectsFrustum;
  mesh.intersectsFrustum = (edges) => {
    if (!sphere.call(mesh, edges)) return false;
    const slices = mesh.geometry.userData.slices as Float32Array | undefined;
    if (!slices) return true;
    for (let s = 0; s < slices.length / EACH; s++) if (seen(edges, slices, s)) return true;
    return false;
  };
  mesh.onBeforeRender = (_gl, _scene, camera, geometry) => {
    const slices = geometry.userData.slices as Float32Array | undefined;
    // Whoever wants all of it to be drawn does not ask for the frustum, see warmup.ts.
    if (!slices || !mesh.frustumCulled) return;
    EDGES.setFromProjectionMatrix(VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    EYE.setFromMatrixPosition(camera.matrixWorld);
    let first = 0;
    let last = slices.length / EACH - 1;
    while (first < last && !(seen(EDGES, slices, first) && near())) first++;
    while (last > first && !(seen(EDGES, slices, last) && near())) last--;
    const start = first ? slices[(first - 1) * EACH] : 0;
    geometry.setDrawRange(start, slices[last * EACH] - start);
  };
  // All of them throw their shadows.
  mesh.onBeforeShadow = (_gl, _scene, _camera, _shadowCamera, geometry) => geometry.setDrawRange(0, Infinity);
}

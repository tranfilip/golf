/** Models as plain arrays, so that they can be built in a worker and sent over. */
import * as THREE from "three";

type Numbers = Float32Array | Int8Array | Uint8Array | Uint16Array | Uint32Array;
export type Model = { data: { name: string; array: Numbers; size: number; normalized: boolean }[]; index: Uint16Array | Uint32Array | null; ball: [number, number, number, number]; large?: number; /** See slices.ts. */ slices?: Float32Array };

export function modelIn(g: THREE.BufferGeometry): Model {
  if (!g.boundingSphere) g.computeBoundingSphere();
  const { center, radius } = g.boundingSphere!;
  const corners = g.getAttribute("position").count;
  const index = g.index?.array;
  return {
    data: Object.entries(g.attributes).map(([name, a]) => ({ name, array: a.array as Numbers, size: a.itemSize, normalized: a.normalized })),
    index: !index ? null : corners < 65536 ? Uint16Array.from(index) : Uint32Array.from(index),
    ball: [center.x, center.y, center.z, radius],
    large: g.userData.large,
  };
}

export function modelOut({ data, index, ball, large, slices }: Model): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const { name, array, size, normalized } of data) g.setAttribute(name, new THREE.BufferAttribute(array, size, normalized));
  if (index) g.setIndex(new THREE.BufferAttribute(index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(ball[0], ball[1], ball[2]), ball[3]);
  if (large !== undefined) g.userData.large = large;
  if (slices) g.userData.slices = slices;
  return g;
}

/** The same model with a list of faces that is so long. Those at its end have no size, so nothing of them can be seen. */
export function roomy(model: Model, corners: number): Model {
  const { index } = model;
  if (!index || index.length >= corners) return model;
  const longer = new (index.constructor as typeof Uint32Array)(corners);
  longer.set(index);
  return { ...model, index: longer };
}
/**
 * Puts another model into a shape that is on the graphics chip already, into the very same memory.
 * @returns false when there is no room for it. Nothing has changed then.
 */
export function refill(shape: THREE.BufferGeometry, { data, index, ball, slices }: Model): boolean {
  const lists = [...data.map(({ name, array }) => [shape.getAttribute(name) as THREE.BufferAttribute | undefined, array] as const), [shape.index, index] as const];
  if (lists.some(([there, array]) => there?.array.length !== array?.length || there?.array.constructor !== array?.constructor)) return false;
  for (const [there, array] of lists) {
    if (!there) continue;
    there.array.set(array!);
    there.needsUpdate = true;
  }
  shape.boundingSphere!.center.fromArray(ball);
  shape.boundingSphere!.radius = ball[3];
  shape.userData.slices = slices;
  return true;
}

// ---- things that are the same on every hole -------------------------------------------------

/** They take a while to make and stay for the whole visit. Whoever throws one away only frees its copy on the graphics chip. */
const models = new Map<string, { g: THREE.BufferGeometry; version: string }>();
const maps = new Map<string, Uint8Array<ArrayBuffer>>();
/** What the worker sends over, see stock.ts. */
export type Stock = { models: [name: string, model: Model, version: string][]; maps: [string, Uint8Array<ArrayBuffer>][] };

/** Takes a model from the shelf, or makes it if it is not there yet. Of things that come in several versions only the last one is kept. */
export function fromShelf(name: string, make: () => THREE.BufferGeometry, version = ""): THREE.BufferGeometry {
  let there = models.get(name);
  if (there?.version !== version) models.set(name, (there = { g: make(), version }));
  return there.g;
}
export function mapFromShelf(name: string, make: () => Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  let m = maps.get(name);
  if (!m) maps.set(name, (m = make()));
  return m;
}
export function emptyShelf(): Stock {
  const all: Stock = { models: [...models].map(([name, { g, version }]) => [name, modelIn(g), version]), maps: [...maps] };
  models.clear();
  maps.clear();
  return all;
}
export function fillShelf(stock: Stock): void {
  for (const [name, m, version] of stock.models) if (!models.has(name)) models.set(name, { g: modelOut(m), version });
  for (const [name, m] of stock.maps) if (!maps.has(name)) maps.set(name, m);
}

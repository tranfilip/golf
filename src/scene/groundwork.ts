/**
 * What a hole consists of on the graphics chip. All of it is made straight from the plain data of the worker, so it can be
 * there long before the hole is put together. Whoever asks a second time gets the same thing again.
 */
import * as THREE from "three";
import type { Theme } from "@/game/course/types";
import type { ShoreMap } from "@/game/edges";
import type { Lawn } from "@/game/lawn";
import type { SoftMesh, TerrainData } from "@/game/terrain";
import { borrow, forGood, madeOf } from "./chip";
import { ledger } from "./ledger";
import { clump, type Clumps } from "./meadow";
import { modelOut, type Model } from "./packed";
import type { SceneModels } from "./scenemodels";

/** The part of a hole that can be seen, as it comes from the worker. */
export type Parts = { terrain: TerrainData; banks: Uint8Array; lawn: Lawn; models: SceneModels; theme?: Theme };

/** Models of furniture, rocks, plants and shadows. */
export const shapeOf = madeOf((model: Model) => modelOut(model));

const soft = madeOf((m: SoftMesh, extra: Record<string, Float32Array> = {}) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(m.color, 3));
  for (const [name, data] of Object.entries(extra)) g.setAttribute(name, new THREE.BufferAttribute(data, data.length / (m.position.length / 3)));
  g.setIndex(new THREE.BufferAttribute(m.position.length < 3 * 65536 ? Uint16Array.from(m.index) : m.index, 1));
  g.computeBoundingSphere();
  return g;
});

/** The models of the ground for all levels of detail, one after the other in a single list of faces. */
function allLevels(land: THREE.BufferGeometry, coarse: Uint32Array[]): THREE.BufferGeometry {
  if (land.userData.levels) return land;
  const full = land.index!.array;
  const lists = [full, ...coarse];
  const all = new (full.constructor as typeof Uint16Array)(lists.reduce((n, l) => n + l.length, 0));
  land.userData.levels = lists.map((l, i) => {
    const start = lists.slice(0, i).reduce((n, before) => n + before.length, 0);
    all.set(l, start);
    return { start, count: l.length };
  });
  return land.setIndex(new THREE.BufferAttribute(all, 1));
}

const landOf = ({ land }: TerrainData, coarse: Uint32Array[]) => allLevels(soft(land, { tint: land.tint, lane: land.lane }), coarse);
const waterOf = ({ water }: TerrainData) => soft(water, { wet: water.wet });
const ribbonsOf = ({ ribbons }: TerrainData) => soft(ribbons, { edge: ribbons.edge });
export const groundOf = (terrain: TerrainData, coarse: Uint32Array[]) => ({
  land: landOf(terrain, coarse), bed: soft(terrain.bed), water: waterOf(terrain), ribbons: ribbonsOf(terrain),
});

/** A map of numbers for the shaders, nothing of it is ever drawn as a picture. */
const dataTexture = madeOf((data: Uint8Array, w: number, h: number, format: THREE.PixelFormat) => {
  const t = new THREE.DataTexture(data, w, h, format);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
});
/** Distances to the banks and to the edges of everything that is mown or raked. */
export const mapsOf = ({ shore: { w, h }, turf }: TerrainData, banks: Uint8Array) => ({
  shore: dataTexture(banks, w, h, THREE.RGBAFormat), turf: dataTexture(turf, w, h, THREE.RGBAFormat),
});

/** Height of the ground under every metre of these maps, for all the grass that stands on it. */
export const heightsOf = ({ heights }: Lawn, { w, h }: ShoreMap) => dataTexture(heights, w, h, THREE.RGFormat);

/** Where every clump of long grass on a hole stands and what it looks like, patch by patch, see ledger.ts. */
export const tuftBookOf = madeOf((tufts: Clumps[]) => {
  const all = tufts.flatMap(({ foot, look }) => Array.from({ length: look.length / 2 }, (_, k) => ({ foot, look, k })));
  return ledger(all.length, (i, into, at) => {
    const { foot, look, k } = all[i];
    for (let j = 0; j < 4; j++) into[at + j] = foot[k * 4 + j];
    into[at + 4] = look[k * 2];
    into[at + 5] = look[k * 2 + 1];
  });
});
/** Room for the numbers of all of them. They are copies of one model, Flora.tsx puts in those that can be seen. */
export const tuftsOf = madeOf((tufts: Clumps[], theme?: Theme) => {
  const g = borrow(new THREE.InstancedBufferGeometry(), forGood(`clump ${theme}`, () => clump(theme)));
  const many = Math.max(1, tufts.reduce((n, { look }) => n + look.length / 2, 0));
  g.setAttribute("tuft", new THREE.InstancedBufferAttribute(new Float32Array(many), 1).setUsage(THREE.DynamicDrawUsage));
  g.instanceCount = 0;
  return g;
});

/** All maps and shapes of a hole. Each of them is made only when its turn comes, all at once would hold up a picture. */
export function* thingsOf({ terrain, banks, lawn, models, theme }: Parts): Generator<THREE.Texture | THREE.BufferGeometry> {
  yield* Object.values(mapsOf(terrain, banks));
  yield heightsOf(lawn, terrain.shore);
  yield landOf(terrain, models.ground);
  yield soft(terrain.bed);
  yield waterOf(terrain);
  yield ribbonsOf(terrain);
  const { large, deep, small, foam, bright, houses, marks, laid, plants, tufts } = models;
  for (const model of [large, deep, small, foam, bright, houses, marks, laid, plants].flat()) yield shapeOf(model);
  yield tuftBookOf(tufts);
  yield tuftsOf(tufts, theme);
}

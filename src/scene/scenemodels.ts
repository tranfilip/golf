/** All models of a hole that take a while to build. That happens in a worker, see prepare.worker.ts. */
import type * as THREE from "three";
import { coarser } from "@/game/coarser";
import type { Daytime } from "@/game/daylight";
import type { Site } from "@/game/packing";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { furnitureOf } from "./furniture";
import { clumpsOf, patchesOf, type Clumps } from "./meadow";
import { modelIn, modelOut, roomy, type Model } from "./packed";
import { laidShadow } from "./shadow";
import { towardsSun } from "./skylight";
import { inSlices } from "./slices";

export type SceneModels = {
  large: Model[];
  small: Model[];
  deep: Model[];
  /** Bands of foam around whatever stands in the water. */
  foam: Model[];
  bright: Model[];
  houses: Model[];
  /** Rocks, walls and vines. */
  marks: Model[];
  /** Shadows of the small things on the ground, for the sun from `sun`. */
  laid: Model[];
  sun: number[];
  plants: Model[];
  tufts: Clumps[];
  /** Faces of the ground for the lower levels of detail. */
  ground: Uint32Array[];
};

/** A model that is spread all over the hole. */
const spread = ({ hole }: HoleWorld) => (g: THREE.BufferGeometry): Model => inSlices(modelIn(g), hole.line[0], hole.pin);

export function modelsOf({ world, terrain, decor }: Site, time: Daytime): SceneModels {
  const all = furnitureOf(world, terrain, decor);
  const sun = towardsSun(time, world).toArray();
  const placed = spread(world);
  const small = all.small.map(placed);
  return {
    large: all.large.map(placed), small, deep: all.deep.map(placed), foam: all.foam.map(placed), bright: all.bright.map(placed), houses: all.houses.map(placed), marks: all.marks.map(placed),
    laid: shadowsOf(small, world, terrain, sun), sun, plants: patchesOf(decor.plants, terrain, world.course.theme).map(modelIn), tufts: clumpsOf(decor.tufts, terrain), ground: coarser(world, terrain),
  };
}

/** Shadows of the small things for this place of the sun. There is always room for all of the faces, so those for another place of the sun fit into the same memory. */
export const shadowsOf = (small: Model[], world: HoleWorld, terrain: Terrain, sun: readonly number[]): Model[] => small.map((m) => roomy(spread(world)(laidShadow(modelOut(m), terrain, sun)), m.index!.length));

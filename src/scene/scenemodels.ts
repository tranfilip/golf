/** All models of a hole that take a while to build. That happens in a worker, see prepare.worker.ts. */
import { coarser } from "@/game/coarser";
import type { Daytime } from "@/game/daylight";
import type { Site } from "@/game/packing";
import type { Terrain } from "@/game/terrain";
import { furnitureOf } from "./furniture";
import { clumpsOf, patchesOf, type Clumps } from "./meadow";
import { modelIn, modelOut, type Model } from "./packed";
import { laidShadow } from "./shadow";
import { towardsSun } from "./skylight";

export type SceneModels = {
  large: Model[];
  small: Model[];
  deep: Model[];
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

export function modelsOf({ world, terrain, decor }: Site, time: Daytime): SceneModels {
  const all = furnitureOf(world, terrain, decor);
  const sun = towardsSun(time, world).toArray();
  const small = all.small.map(modelIn);
  return {
    large: all.large.map(modelIn), small, deep: all.deep.map(modelIn), bright: all.bright.map(modelIn), houses: all.houses.map(modelIn), marks: all.marks.map(modelIn),
    laid: shadowsOf(small, terrain, sun), sun, plants: patchesOf(decor.plants, terrain, world.course.theme).map(modelIn), tufts: clumpsOf(decor.tufts, terrain), ground: coarser(world, terrain),
  };
}

export const shadowsOf = (small: Model[], terrain: Terrain, sun: readonly number[]): Model[] => small.map((m) => modelIn(laidShadow(modelOut(m), terrain, sun)));

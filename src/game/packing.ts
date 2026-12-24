/** Works out a whole hole, takes it apart into plain data that can be sent from a worker, and puts it together again. */
import type { SceneModels } from "@/scene/scenemodels";
import type { CourseData } from "./course/types.ts";
import type { Daytime } from "./daylight.ts";
import { planDecor, type Decor } from "./decor.ts";
import { atStart, type Stroke } from "./foresight.ts";
import type { Answers } from "./memo.ts";
import { groundShade } from "./occlusion.ts";
import { planTerrain, terrainOf, type Terrain, type TerrainData } from "./terrain.ts";
import { HoleWorld, type WorldData } from "./world.ts";

/** A hole with everything on it. */
export type Site = {
  world: HoleWorld;
  terrain: Terrain;
  decor: Decor;
  /** Two bytes for each metre of the shore map: distance to the bank and how much light reaches the ground. */
  banks: Uint8Array;
};
/** The same with all that can be seen of it, ready for the graphics chip. */
export type Place = Site & { models: SceneModels };
/** A site without a single function, so that it can be sent. `answers` are the ways the cart and the golfer will need first. */
export type Packed = { world: WorldData; terrain: TerrainData; decor: Decor; banks: Uint8Array; answers: Answers };

/** What the worker can be asked for. */
export type Job =
  /** Everything that is the same on every hole. */
  | { job: "stock" }
  | ({ url: string; n: number } & (
      | { job: "hole"; time: Daytime }
      | { job: "stroke"; stroke: Stroke }
      | { job: "shadows"; sun: number[] }
    ));
export type Order = { id: number } & Job;
export type Reply = { id: number; done?: unknown };

export function pack(course: CourseData, n: number): Packed {
  const world = new HoleWorld(course, course.holes[n]);
  const terrain = planTerrain(world);
  const decor = planDecor(world);
  world.furnish(decor);
  const { data } = terrain.shore;
  const shade = groundShade(world, decor, terrain.shore);
  const banks = new Uint8Array(data.length * 2);
  for (let i = 0; i < data.length; i++) {
    banks[2 * i] = data[i];
    banks[2 * i + 1] = shade[i];
  }
  return { world: world.pack(), terrain, decor, banks, answers: atStart(world) };
}

export function unpack(course: CourseData, n: number, packed: Packed): Site {
  const world = new HoleWorld(course, course.holes[n], packed.world).furnish(packed.decor, packed.world.ways);
  world.memo.learn(packed.answers);
  return { world, terrain: terrainOf(world, packed.terrain), decor: packed.decor, banks: packed.banks };
}

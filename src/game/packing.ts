/** Works out a whole hole, takes it apart into plain data that can be sent from a worker, and puts it together again. */
import type { SceneModels } from "@/scene/scenemodels";
import type { CourseData } from "./course/types.ts";
import type { Daytime } from "./daylight.ts";
import { planDecor, type Decor } from "./decor.ts";
import { atStart, type Stroke } from "./foresight.ts";
import type { Vec2 } from "./geom.ts";
import type { Answers } from "./memo.ts";
import { groundShade } from "./occlusion.ts";
import { grassMap, lawnOf, type Lawn } from "./lawn.ts";
import type { Outfit } from "./outfit.ts";
import { planTerrain, terrainOf, type Terrain, type TerrainData } from "./terrain.ts";
import type { Grounds } from "./weather.ts";
import { HoleWorld, type WorldData } from "./world.ts";

/** A hole with everything on it. */
export type Site = {
  world: HoleWorld;
  terrain: Terrain;
  decor: Decor;
  /** Four bytes for each metre of the shore map: distance to the bank, how much light reaches the ground, how far into the tall grass it is and how much room there is for grass. */
  banks: Uint8Array;
  lawn: Lawn;
};
/** The same with all that can be seen of it, ready for the graphics chip. */
export type Place = Site & { models: SceneModels };
/** A site without a single function, so that it can be sent. `answers` are the ways the cart and the golfer will need first. */
export type Packed = { world: WorldData; terrain: TerrainData; decor: Decor; banks: Uint8Array; lawn: Lawn; answers: Answers };

/** Holes that are kept, here as well as in the worker: the one that is being played, the one after it and the one before. */
export const KEPT = 3;

/** What the worker can be asked for. */
export type Job =
  /** Everything that is the same on every hole: golfer, cart, ball and noise, or all the trees. */
  | { job: "stock"; part: "crew" | "trees"; outfit: Outfit }
  | ({ url: string; n: number } & (
      | { job: "hole"; time: Daytime }
      | { job: "stroke"; stroke: Stroke }
      /** `first` leaves out all the clubs that the golfer does not have in his hands yet. */
      | { job: "ball"; ground: Grounds; ball: Vec2; first?: boolean }
      | { job: "drill"; ground: Grounds }
      | { job: "shadows"; sun: number[] }
    ));
/** With `ahead` the worker only tells when it is done and keeps the answer until the same question comes without it, see prepare.ts. */
export type Order = { id: number; ahead?: boolean } & Job;
/** `step` says how much of the job is done, from 0 to 1. The reply without it is the last one. */
export type Reply = { id: number; step?: number; done?: unknown };
/** Told now and then how much is done, from 0 to 1. */
export type OnStep = (share: number) => void;

export function pack(course: CourseData, n: number, step: OnStep = () => {}): Packed {
  const world = new HoleWorld(course, course.holes[n]);
  step(0.2);
  const terrain = planTerrain(world);
  step(0.4);
  const decor = planDecor(world);
  step(0.6);
  world.furnish(decor);
  const { data } = terrain.shore;
  const shade = groundShade(world, decor, terrain.shore);
  const grass = grassMap(world, terrain.shore);
  const banks = new Uint8Array(data.length * 4);
  for (let i = 0; i < data.length; i++) {
    banks[4 * i] = data[i];
    banks[4 * i + 1] = shade[i];
    banks[4 * i + 2] = grass[2 * i];
    banks[4 * i + 3] = grass[2 * i + 1];
  }
  step(0.8);
  return { world: world.pack(), terrain, decor, banks, lawn: lawnOf(terrain, grass), answers: atStart(world) };
}

export function unpack(course: CourseData, n: number, packed: Packed): Site {
  const world = new HoleWorld(course, course.holes[n], packed.world);
  // The ball rolls over the very maps that are drawn.
  world.edges.take(packed.terrain);
  world.furnish(packed.decor, packed.world.ways);
  world.memo.learn(packed.answers);
  return { world, terrain: terrainOf(world, packed.terrain), decor: packed.decor, banks: packed.banks, lawn: packed.lawn };
}

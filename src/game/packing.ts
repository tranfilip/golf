/** Works out a whole hole, takes it apart into plain data that can be sent from a worker, and puts it together again. */
import type { CourseData } from "./course/types.ts";
import { planDecor, type Decor } from "./decor.ts";
import { groundShade } from "./occlusion.ts";
import { planTerrain, terrainOf, type Terrain, type TerrainData } from "./terrain.ts";
import { HoleWorld, type WorldData } from "./world.ts";

/** A hole with everything on it. */
export type Place = {
  world: HoleWorld;
  terrain: Terrain;
  decor: Decor;
  /** Two bytes for each metre of the shore map: distance to the bank and how much light reaches the ground. */
  banks: Uint8Array;
};
/** The same without a single function, so that it can be sent. */
export type Packed = { world: WorldData; terrain: TerrainData; decor: Decor; banks: Uint8Array };
export type Order = { id: number; url: string; n: number };
export type Reply = { id: number; packed?: Packed };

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
  return { world: world.pack(), terrain, decor, banks };
}

export function unpack(course: CourseData, n: number, packed: Packed): Place {
  const world = new HoleWorld(course, course.holes[n], packed.world).furnish(packed.decor, packed.world.ways);
  return { world, terrain: terrainOf(world, packed.terrain), decor: packed.decor, banks: packed.banks };
}

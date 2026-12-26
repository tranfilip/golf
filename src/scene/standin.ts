/**
 * A stand-in for the hole: one face of everything that a hole can consist of. The scene gets to know all its shaders with
 * it while the real hole is still being worked out, and does not have to do so afterwards.
 */
import * as THREE from "three";
import type { Decor } from "@/game/decor";
import { CALM } from "@/game/weather";
import type { Place } from "@/game/prepare";
import type { TerrainData } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { foamOf, oval } from "./foam";
import { clumpsOf, patchesOf } from "./meadow";
import { modelIn } from "./packed";
import { shadowsOf } from "./scenemodels";
import { build } from "./shapes";
import { SUN } from "./shadow";

const SPOT = { x: 0, y: 0, turn: 0, s: 1 };

let made: Place | null = null;
export function standIn(): Place {
  if (made) return made;
  const flat = () => ({ position: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 0, -1), normal: Float32Array.of(0, 1, 0, 0, 1, 0, 0, 1, 0), color: new Float32Array(9), index: Uint32Array.of(0, 1, 2) });
  const terrain = {
    land: { ...flat(), tint: new Float32Array(6), lane: new Float32Array(3) }, bed: flat(), water: { ...flat(), wet: new Float32Array(6) }, ribbons: { ...flat(), edge: new Float32Array(6) },
    shore: { x: 0, y: 0, w: 2, h: 2, data: new Uint8Array(4) }, turf: new Uint8Array(16),
    heightAt: () => 0, topAt: () => 0, floorAt: () => 0,
  } satisfies Partial<Record<keyof TerrainData, unknown>> & Record<string, unknown> as unknown as Place["terrain"];
  const world = {
    course: {}, hole: { pin: [0, 0], line: [[0, 0], [1, 0]] }, trees: [{ x: 0, y: 0, z: 0, kind: 3, s: 1, look: "bush" }], far: [], house: null, frozen: false,
    wind: CALM, view: [-1, -1, 1, 1], box: [-1, -1, 1, 1], lineDistance: () => 0, inside: () => true,
  } as unknown as HoleWorld;
  const decor = { sign: null, lanterns: [SPOT], ponds: [{ x: 0, y: 0, r: 1, count: 2, seed: 1 }], beds: [] } as unknown as Decor;
  const thing = () => build([{ geo: new THREE.BoxGeometry(1, 1, 1), color: "#ffffff", finish: "wood", at: [0, 0, 0] }]);
  const house = thing();
  house.setAttribute("wall", new THREE.Float32BufferAttribute(new Float32Array(4 * house.getAttribute("position").count), 4));
  const small = [modelIn(thing())];
  const sun = SUN.toArray();
  made = {
    world, terrain, decor, banks: new Uint8Array(16), lawn: { heights: new Uint8Array(8), low: 0, unit: 1, plots: Uint8Array.of(3), across: 1 },
    models: {
      small, sun, large: [modelIn(thing())], deep: [modelIn(thing())], foam: [modelIn(foamOf([{ ...SPOT, z: 0, edge: oval(1), seed: 0 }], () => -9)!)], bright: [modelIn(thing())], houses: [modelIn(house)], marks: [modelIn(thing())],
      laid: shadowsOf(small, world, terrain, sun), plants: patchesOf([{ ...SPOT, kind: "tuft", tone: 0 }], terrain).map(modelIn), tufts: clumpsOf(Float32Array.of(0, 0, 1, 0, 0), terrain), ground: [],
    },
  };
  return made;
}

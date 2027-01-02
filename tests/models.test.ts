import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { LandmarkKind } from "../src/game/course/types.ts";
import type { Plant } from "../src/game/decor.ts";
import { bridgeSolid, buildingSolid, clumpAt, houseSolid, pierSolid, plantAt, PLANTS, railings, thingAt, THINGS, viaductSolid, type Thing } from "../src/game/footprints.ts";
import { GATE, landmarkSolids, landmarksOf } from "../src/game/landmarks.ts";
import { gapTo, type Solid } from "../src/game/solids.ts";
import { buildTerrain } from "../src/game/terrain.ts";
import { cartSolid } from "../src/game/trip.ts";
import { treeSolids, TREE_SIZE, type LookName } from "../src/game/woods.ts";
import { HoleWorld } from "../src/game/world.ts";
import { cartModels, WHEELS } from "../src/scene/cartmodel.ts";
import { houses } from "../src/scene/furniture.ts";
import { landmarkModel } from "../src/scene/landmarkmodels.ts";
import { Bed, clump, grow } from "../src/scene/meadow.ts";
import * as M from "../src/scene/models.ts";
import { LEVELS, modelOf } from "../src/scene/treemodels.ts";
import { loadCourse } from "./helpers.ts";

/**
 * Everything on a hole keeps its distance to everything else by the simple shapes in footprints.ts and woods.ts. That
 * only helps if what is drawn stays inside of them, so here every corner of every model is looked at.
 */
type Corner = { x: number; y: number; z: number };

/** Corners of a model in the frame of the course: x east, y north, z up. */
function corners(geo: THREE.BufferGeometry, moved = new THREE.Matrix4()): Corner[] {
  const p = geo.getAttribute("position");
  const v = new THREE.Vector3();
  return Array.from({ length: p.count }, (_, i) => {
    v.fromBufferAttribute(p, i).applyMatrix4(moved);
    return { x: v.x, y: -v.z, z: v.y };
  });
}

const ORIGINALS = ["skalni-mesto", "rybniky", "vinice", "krkonose-v-zime", "halda", "hradni-prikop", "sopka", "nebeske-ostrovy"];

const BIT = 0.012;
/** The corner that is furthest outside of all the shapes, in metres. */
const outside = (list: Corner[], ...solids: Solid[]) => Math.max(...list.map((c) => Math.min(...solids.map((s) => gapTo(s, c.x, c.y)))));
const top = (list: Corner[]) => Math.max(...list.map((c) => c.z));

/** How much room a shape takes on each side beyond the model, the largest of the four. */
function spare(list: Corner[], s: Solid): number {
  const edge = (f: (x: number, y: number) => number) => {
    let [far, own] = [-Infinity, -Infinity];
    for (let i = 0; i < s.core.length; i += 2) far = Math.max(far, f(s.core[i], s.core[i + 1]) + s.r);
    for (const c of list) own = Math.max(own, f(c.x, c.y));
    return far - own;
  };
  return Math.max(edge((x) => x), edge((x) => -x), edge((_, y) => y), edge((_, y) => -y));
}

const SPOT = { x: 0, y: 0, turn: 0, s: 1 };
const MODELS: Record<Thing, () => THREE.BufferGeometry> = {
  marker: M.teeMarker, sign: M.holeSign, bench: M.bench, bin: M.bin, post: () => M.distancePost(150), rake: M.rake, stake: () => M.stake("#ffffff"),
  lantern: M.lantern, stone0: () => M.stone(0), stone1: () => M.stone(1), crate0: () => M.crate(0), crate1: () => M.crate(1), crate2: () => M.crate(2), slab: M.bankSlab, boat: M.boat,
  sunken0: () => M.sunken(0), sunken1: () => M.sunken(1), sunken2: () => M.sunken(2), sunken3: () => M.sunken(3),
};

describe("models stay inside the room that is kept free for them", () => {
  it.each(Object.keys(THINGS) as Thing[])("%s", (kind) => {
    const list = corners(MODELS[kind]());
    const solid = thingAt(kind, SPOT);
    expect(outside(list, solid)).toBeLessThan(BIT);
    // Too much room would be almost as bad: things would stand far apart for no reason.
    expect(spare(list, solid)).toBeLessThan(0.3);
    if (solid.to > 0) expect(top(list)).toBeLessThan(solid.to + BIT);
  });

  it.each(Object.keys(TREE_SIZE) as LookName[])("%s", (look) => {
    const solids = treeSolids(look, 0, 0, 1);
    const [crown, trunk] = solids;
    for (const level of LEVELS) {
      const list = corners(modelOf(look, level));
      expect(top(list), `level ${level}`).toBeLessThan(crown.to + BIT);
      expect(outside(list, crown), `level ${level}`).toBeLessThan(BIT);
      if (trunk) expect(outside(list.filter((c) => c.z < crown.from), trunk), `trunk, level ${level}`).toBeLessThan(BIT);
    }
    expect(spare(corners(modelOf(look, 0)), crown)).toBeLessThan(1.1);
  });

  it.each(Object.keys(PLANTS) as Plant["kind"][])("%s", (kind) => {
    for (let i = 0; i < 40; i++) {
      const p: Plant = { kind, x: 0, y: 0, s: 1, tone: (i % 10) / 10, turn: i * 0.7 } as Plant;
      const bed = new Bed();
      bed.at(p, 0);
      grow(bed, p);
      const list = corners(bed.finish());
      expect(outside(list, plantAt(p))).toBeLessThan(BIT);
      expect(top(list)).toBeLessThan(PLANTS[kind].to + BIT);
    }
  });

  it("long grass", () => {
    const list = corners(clump());
    expect(outside(list, clumpAt(0, 0, 1))).toBeLessThan(BIT);
    expect(top(list)).toBeLessThan(clumpAt(0, 0, 1).to + BIT);
  });

  it("bridges, jetties and viaducts", () => {
    for (const len of [5, 9.3, 17, 30])
      for (const w of [2.2, 3, 4.6]) {
        for (const road of [false, true])
          for (const flat of [false, true]) {
            const b = { x: 0, y: 0, z: 0, yaw: 0, len, w, road, flat } as Parameters<typeof bridgeSolid>[0];
            const list = corners(M.bridge(len, w, road, flat));
            expect(outside(list, bridgeSolid(b)), `bridge ${len} × ${w} ${road} ${flat}`).toBeLessThan(BIT);
            // Whatever sticks up from the deck is a railing, between them there is nothing in the way.
            expect(outside(list.filter((c) => c.z > 0.2), ...railings(b)), `railings ${len} × ${w} ${road} ${flat}`).toBeLessThan(BIT);
          }
        const p = { x: 0, y: 0, z: 0, yaw: 0, len, w };
        expect(outside(corners(M.pier(len, w, 0.6)), pierSolid(p)), `jetty ${len} × ${w}`).toBeLessThan(BIT);
        expect(outside(corners(M.viaduct(len, w)), viaductSolid(p)), `viaduct ${len} × ${w}`).toBeLessThan(BIT);
      }
  });

  it.each(["rock", "wall", "tower", "gate", "palace", "vines", "cellar", "angler", "headframe", "hut", "basalt", "vent", "crag"] as LandmarkKind[])("landmark: %s", (kind) => {
    const found = ORIGINALS.flatMap((id) => landmarksOf(loadCourse(id)).filter((m) => m.k === kind));
    // Every ninth of the rocks and vines will do, there are too many of them.
    const some = found.filter((_, i) => i % Math.ceil(found.length / 40) === 0);
    expect(some.length).toBeGreaterThan(0);
    for (const m of some)
      for (const detail of [0, 1, 2] as const) {
        const { geo, scale } = landmarkModel(m, detail);
        const list = corners(geo, new THREE.Matrix4().makeRotationY(m.turn).multiply(new THREE.Matrix4().makeScale(...scale)));
        const solids = landmarkSolids({ ...m, x: 0, y: 0 });
        // What reaches into the ground is not in the way of anything.
        const seen = list.filter((c) => c.z > 0);
        const say = `${JSON.stringify(m)}, detail ${detail}`;
        // The leaves of one vine reach into the next one.
        expect(outside(seen, ...solids), say).toBeLessThan(kind === "vines" ? 0.45 : 0.2);
        // Small pines on the top of a rock are not in the way of a ball.
        expect(top(list), say).toBeLessThan(Math.max(...solids.map((s) => s.to)) + (kind === "rock" ? 6.5 : 0.35));
        // They stand on the ground. Leaves of the vines far away begin a little above it.
        expect(Math.min(...list.map((c) => c.z)), say).toBeLessThan(0.3);
      }
  });

  it("nothing hangs into the passage of a gate", () => {
    const gate = landmarksOf(loadCourse("hradni-prikop")).find((m) => m.k === "gate")!;
    for (const detail of [0, 1, 2] as const) {
      const { geo, scale } = landmarkModel(gate, detail);
      const list = corners(geo, new THREE.Matrix4().makeScale(...scale));
      expect(list.filter((c) => Math.abs(c.x) < GATE.wide / 2 - 0.3 && c.z > 0 && c.z < GATE.high - 0.5).slice(0, 3)).toEqual([]);
    }
  });

  it("clubhouse", () => {
    const list = corners(M.clubhouse(), new THREE.Matrix4().makeRotationY(Math.PI / 2));
    const solid = houseSolid({ x: 0, y: 0, yaw: 0 });
    expect(outside(list, solid)).toBeLessThan(BIT);
    expect(spare(list, solid)).toBeLessThan(0.8);
    expect(top(list)).toBeLessThan(solid.to);
  });

  it("houses of the map", () => {
    const course = loadCourse("hodkovicky");
    const world = new HoleWorld(course, course.holes[0]);
    const geo = houses(world, buildTerrain(world))!;
    const solids = course.buildings.map(buildingSolid);
    expect(outside(corners(geo), ...solids)).toBeLessThan(BIT);
  });

  it("cart with its wheels", () => {
    const { body, helm, glass, lights, wheel } = cartModels();
    const solid = cartSolid({ x: 0, y: 0, yaw: 0 });
    const list = [body, glass, lights].flatMap((g) => corners(g));
    for (const [x, right] of WHEELS)
      for (const steer of [-0.66, 0, 0.66]) list.push(...corners(wheel, new THREE.Matrix4().makeRotationY(steer).setPosition(x, 0.28, right)));
    expect(helm.getAttribute("position").count).toBeGreaterThan(0);
    expect(outside(list, solid)).toBeLessThan(BIT);
    expect(top(list)).toBeLessThan(solid.to + BIT);
  });
});

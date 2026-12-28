import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CLUBS, type ClubId } from "../src/game/clubs.ts";
import type { GolferState } from "../src/game/trip.ts";
import { headOf, headParts, HEADS, modelParts, sizeOf } from "../src/scene/clubheads.ts";
import { poseOf } from "../src/scene/golfer/pose.ts";
import { build } from "../src/scene/shapes.ts";

const ids = CLUBS.map((c) => c.id);
const boxOf = (club: ClubId) => new THREE.Box3().setFromBufferAttribute(build(headParts(club)).getAttribute("position") as THREE.BufferAttribute);
const state = (club: ClubId): GolferState => ({ x: 0, y: 0, face: 0, act: "address", t: 0, club, speed: 0, mood: 0, back: 0 });

/** How far the face leans back, from the largest flat piece that looks towards the target. */
function loft(club: ClubId): number {
  const p = build([headParts(club)[headOf(club) === "driver" || headOf(club) === "wood" || headOf(club) === "hybrid" ? 1 : 0]]).toNonIndexed().getAttribute("position");
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const sum = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1).sub(a);
    c.fromBufferAttribute(p, i + 2).sub(a);
    b.cross(c);
    const n = b.clone().normalize();
    if (n.x > 0.4 && Math.abs(n.z) < 0.15 && n.y > -0.2) sum.add(b);
  }
  return (Math.atan2(sum.y, sum.x) * 180) / Math.PI;
}

describe("the clubs", () => {
  it.each(["man", "woman"] as const)("get shorter from the driver to the putter in the hands of the %s", (body) => {
    const long = ids.map((id) => poseOf(state(id), 3, { steer: 0, push: 0 }, 0, body).len[0]);
    for (const [i, len] of long.entries()) if (i) expect(len, ids[i]).toBeLessThan(long[i - 1]);
  });
  it("lean their faces back further and further", () => {
    const lofts = ids.filter((id) => id !== "putter").map(loft);
    for (const [i, it] of lofts.entries()) if (i && ids[i] !== "wood5") expect(it, `${ids[i]}: ${lofts.map((l) => l.toFixed(0))}`).toBeGreaterThan(lofts[i - 1]);
    expect(lofts[0]).toBeLessThan(14);
    expect(lofts[lofts.length - 1]).toBeGreaterThan(52);
  });
  it("have the largest head on the driver, and all of them stand on the ground", () => {
    const sizes = (["driver", "wood3", "wood5", "hybrid"] as const).map((id) => boxOf(id).getSize(new THREE.Vector3()).multiplyScalar(sizeOf(id)));
    for (const [i, s] of sizes.entries()) if (i) expect(s.x * s.y * s.z).toBeLessThan(sizes[i - 1].x * sizes[i - 1].y * sizes[i - 1].z);
    for (const id of ids) {
      expect(boxOf(id).min.y, id).toBeGreaterThan(-0.008);
      expect(boxOf(id).min.y, id).toBeLessThan(0.004);
    }
  });
  it("take few triangles", () => {
    for (const head of HEADS) expect(build(modelParts(head)).index!.count / 3, head).toBeLessThan(650);
  });
});

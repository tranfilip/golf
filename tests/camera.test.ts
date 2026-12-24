/** How large golfer and cart are on the screen, measured with the very camera the game draws with. */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { HoleWorld } from "../src/game/world.ts";
import { aimPose, BESIDE, CART, cupPose, facePose, flightPose, followPose, fovFor, GOLFER, newPose, SHARE, shareFor, type Pose } from "../src/scene/pose.ts";
import { eyeOf } from "../src/scene/sight.ts";

const SCREENS = [
  { name: "a phone held upright", width: 390, height: 844, aim: [0.12, 0.15] },
  { name: "a narrow phone held upright", width: 360, height: 800, aim: [0.12, 0.15] },
  { name: "a phone held sideways", width: 844, height: 390, aim: [0.18, 0.205] },
  { name: "a desktop", width: 1440, height: 900, aim: [0.18, 0.205] },
] as const;
const FEET = { x: 3, y: -2, z: 1 };
const YAW = 0.7;

function cameraOf(p: Pose, aspect: number): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(fovFor(aspect), aspect, 0.4, 3200);
  const eye = eyeOf({ x: 0, y: 0, z: 0 }, p);
  camera.position.set(eye.x, eye.z, -eye.y);
  camera.lookAt(p.x, p.z, -p.y);
  camera.updateMatrixWorld();
  return camera;
}

/** Top and bottom of a body in the picture, 0 is the upper edge and 1 the lower one. */
function seen(p: Pose, body: { tall: number; deep: number }, aspect: number): { share: number; middle: number } {
  const camera = cameraOf(p, aspect);
  const ys = [-1, 1].flatMap((side) => [0, body.tall].map((up) => {
    const d = (side * body.deep) / 2;
    return (1 - new THREE.Vector3(FEET.x + Math.cos(p.yaw) * d, FEET.z + up, -(FEET.y + Math.sin(p.yaw) * d)).project(camera).y) / 2;
  }));
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  return { share: bottom - top, middle: (top + bottom) / 2 };
}

describe.each(SCREENS)("on $name", ({ width, height, aim: [least, most] }) => {
  const size = { width, height };
  const aspect = width / height;

  it.each([20, 90, 150, 320])("the golfer has the right size over a ball %i m from the target", (reach) => {
    const { share } = seen(aimPose(newPose(), FEET, YAW, reach, size, 0, false), GOLFER, aspect);
    expect(share).toBeGreaterThan(least);
    expect(share).toBeLessThan(most);
  });
  it("the target of a shot is in the picture above him", () => {
    for (const [reach, putting] of [[3, true], [12, true], [30, true], [60, false], [150, false], [320, false]] as const) {
      const p = aimPose(newPose(), FEET, YAW, reach, size, 0, putting);
      const at = new THREE.Vector3(FEET.x + Math.cos(YAW) * reach, FEET.z, -(FEET.y + Math.sin(YAW) * reach)).project(cameraOf(p, aspect));
      expect(at.y, `${reach} m`).toBeLessThan(0.98);
      expect(at.y, `${reach} m`).toBeGreaterThan(-0.4);
    }
  });
  it("he is larger next to the hole, but never more than a fifth of the picture", () => {
    expect(seen(aimPose(newPose(), FEET, YAW, 1.5, size, 0, true), GOLFER, aspect).share).toBeCloseTo(0.2, 2);
    expect(seen(facePose(newPose(), FEET.x, FEET.y, FEET.z, YAW, 0.36, shareFor(SHARE.hole, aspect), aspect), GOLFER, aspect).share).toBeCloseTo(0.2, 2);
  });
  it.each([0.6, 1.5, 3, 5, 7.9])("golfer and hole are both in the picture when a putt of %f m drops", (d) => {
    const pin = [FEET.x + Math.cos(YAW) * d, FEET.y + Math.sin(YAW) * d];
    const world = { hole: { pin }, height: () => FEET.z } as unknown as HoleWorld;
    for (const down of [0, 1]) {
      const camera = cameraOf(cupPose(newPose(), world, FEET, YAW, aspect, down), aspect);
      const [hole, head, foot] = [[pin[0], pin[1], FEET.z], [FEET.x, FEET.y, FEET.z + GOLFER.tall], [FEET.x, FEET.y, FEET.z]]
        .map(([x, y, z]) => new THREE.Vector3(x, z, -y).project(camera));
      for (const p of [hole, head, foot]) {
        expect(Math.abs(p.x)).toBeLessThan(0.75);
        expect(Math.abs(p.y)).toBeLessThan(0.75);
      }
      expect((head.y - foot.y) / 2).toBeGreaterThan(0.12);
      expect((head.y - foot.y) / 2).toBeLessThan(0.21);
    }
  });
  it("lifting the camera never brings it closer", () => {
    for (const reach of [5, 20, 150]) {
      const shares = [0, 0.25, 0.5, 0.75, 1].map((lift) => seen(aimPose(newPose(), FEET, YAW, reach, size, lift, false), GOLFER, aspect).share);
      expect(shares, `${reach} m`).toEqual([...shares].sort((a, b) => b - a));
    }
  });
  it("the cart is followed from behind and from above", () => {
    const p = followPose(newPose(), FEET.x, FEET.y, FEET.z, YAW + BESIDE, aspect);
    const { share, middle } = seen(p, CART, aspect);
    expect(share).toBeCloseTo(0.135, 2);
    expect(middle).toBeGreaterThan(0.45);
    expect(middle).toBeLessThan(0.62);
    expect((p.pitch * 180) / Math.PI).toBeGreaterThan(35);
    expect((p.pitch * 180) / Math.PI).toBeLessThan(45);
  });
  it("the camera falls back from a struck ball, it does not come closer", () => {
    const over = eyeOf({ x: 0, y: 0, z: 0 }, aimPose(newPose(), FEET, YAW, 200, size, 0, false));
    const after = eyeOf({ x: 0, y: 0, z: 0 }, flightPose(newPose(), { ...FEET, ground: FEET.z }, [FEET.x, FEET.y], YAW, aspect, 0));
    const far = (e: { x: number; y: number; z: number }) => Math.hypot(e.x - FEET.x, e.y - FEET.y, e.z - FEET.z);
    expect(far(after)).toBeGreaterThan(far(over));
  });
});

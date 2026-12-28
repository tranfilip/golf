/**
 * The golf bag: what it looks like, where every club stands in it, and where the bag itself stands on the cart.
 * Frame of the bag: its bottom at the origin, y up, the pockets look to −x, which is backwards on the cart.
 */
import * as THREE from "three";
import type { CappedClub, Dye } from "@/game/outfit";
import { C } from "@/game/palette";
import { BAG, CLUBS } from "@/game/trip";
import type { ClubId } from "@/game/clubs";
import { headOf, headParts, hoselParts, SOCKET, LIE } from "./clubheads";
import { fromShelf } from "./packed";
import { build, chunk, madeOf, pillow, pipe, tube, turned, type Part, type XYZ } from "./shapes";

const HALF = Math.PI / 2;
/** Height of the collar. */
const RIM = 0.88;
/** Clubs in the bag are a little larger than life, like those in the hands. */
const LARGE = 1.12;

/** Bag with pockets and straps, bottom at the origin. */
export function bagParts({ base, dark }: Dye): Part[] {
  const light = base === C.white ? C.teal : C.white;
  return madeOf("cloth", [
    { geo: turned([[0, 0], [0.135, 0], [0.15, 0.03], [0.15, 0.1], [0.142, 0.14], [0.148, 0.5], [0.158, 0.86]], 20), color: base },
    { geo: turned([[0.15, 0], [0.158, 0.02], [0.158, 0.09], [0.15, 0.11]], 20), color: C.ink, finish: "rubber" },
    { geo: turned([[0.156, 0.8], [0.172, 0.82], [0.174, 0.89], [0.16, 0.905], [0.142, 0.9], [0.14, 0.86], [0, 0.86]], 20), color: light, finish: "leather" },
    // Dividers of the collar.
    { geo: chunk(0.29, 0.03, 0.022, 0.01), color: C.ink, at: [0, 0.885, 0.03] },
    { geo: chunk(0.29, 0.03, 0.022, 0.01), color: C.ink, at: [0, 0.885, -0.055] },
    // Pockets with zips.
    { geo: pillow(0.13, 0.34, 0.22, 0.58, 0.59, 16, 8), color: base, at: [-0.155, 0.3, 0] },
    { geo: pipe([[-0.217, 0.38, -0.085], [-0.222, 0.4, 0], [-0.217, 0.38, 0.085]], 0.006, 8, 9), color: C.metal, finish: "metal" },
    { geo: chunk(0.008, 0.034, 0.014, 0.004), color: C.metalDark, finish: "metal", at: [-0.226, 0.372, 0.074] },
    { geo: pillow(0.09, 0.2, 0.18, 0.58, 0.59, 16, 8), color: dark, at: [-0.155, 0.6, 0] },
    { geo: pipe([[-0.198, 0.645, -0.064], [-0.202, 0.652, 0], [-0.198, 0.645, 0.064]], 0.005, 6, 7), color: C.metal, finish: "metal" },
    { geo: chunk(0.007, 0.03, 0.012, 0.003), color: C.metalDark, finish: "metal", at: [-0.205, 0.634, -0.054] },
    { geo: pillow(0.2, 0.36, 0.09, 0.58, 0.59, 16, 8), color: dark, at: [-0.02, 0.4, -0.15] },
    { geo: pipe([[-0.09, 0.49, -0.191], [-0.02, 0.5, -0.196], [0.05, 0.49, -0.191]], 0.005, 6, 7), color: C.metal, finish: "metal" },
    // Printed on the large pocket: a ball in a ring.
    { geo: turned([[0.046, 0], [0.044, 0.004], [0, 0.005]], 20), color: light, finish: "plastic", at: [-0.2175, 0.27, 0], turn: [0, 0, HALF] },
    { geo: turned([[0.032, 0], [0.03, 0.004], [0, 0.005]], 18), color: base === C.red ? C.yellow : C.red, finish: "plastic", at: [-0.2205, 0.27, 0], turn: [0, 0, HALF] },
    { geo: turned([[0.015, 0], [0.013, 0.004], [0, 0.005]], 12), color: C.white, finish: "plastic", at: [-0.2235, 0.27, 0], turn: [0, 0, HALF] },
    // Straps around the body with a buckle.
    { geo: turned([[0.1465, 0.68], [0.1585, 0.684], [0.1595, 0.706], [0.15, 0.71]], 20), color: C.ink },
    { geo: chunk(0.012, 0.034, 0.04, 0.005), color: C.metal, finish: "metal", at: [0.09, 0.695, 0.132], turn: [0, -0.6, 0] },
    { geo: pipe([[0.0, 0.78, 0.165], [-0.02, 0.62, 0.235], [-0.02, 0.4, 0.235], [0.0, 0.26, 0.15]], 0.014, 14, 9), color: C.ink },
    { geo: turned([[0.1505, 0.47], [0.156, 0.475], [0.156, 0.5], [0.151, 0.505]], 20), color: base === C.yellow ? C.red : C.yellow },
  ]);
}

const placeOf = (p: Part): THREE.Matrix4 =>
  p.matrix?.clone() ?? new THREE.Matrix4().compose(
    new THREE.Vector3(...(p.at ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.turn ?? [0, 0, 0]))),
    typeof p.scale === "number" ? new THREE.Vector3().setScalar(p.scale) : new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
  );
const moved = (parts: Part[], by: THREE.Matrix4): Part[] => parts.map((p) => ({ ...p, matrix: placeOf(p).premultiply(by) }));
/** In the bag the heads stand up. */
const UPSIDE = new THREE.Matrix4().makeRotationX(Math.PI);

/** A head with its neck in the frame of the shaft, as in the hands of the golfer. */
const headOnShaft = (club: ClubId): Part[] => [...moved(headParts(club), new THREE.Matrix4().makeRotationX(LIE[headOf(club)])), ...hoselParts()];

/** Irons, wedge and putter, which stand low in the middle of the bag. The four long clubs are not part of it, see Headcovers.tsx. */
export function ironParts(): Part[] {
  const club = (id: ClubId, x: number, z: number, h: number, turn: number): Part[] => {
    const lean: XYZ = [z * 0.5, turn, -x * 0.5];
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x * (1 + h * 0.5), RIM + h, z * (1 + h * 0.5)), new THREE.Quaternion().setFromEuler(new THREE.Euler(...lean)), new THREE.Vector3(LARGE, LARGE, LARGE));
    return [
      { geo: tube(0.0085, 0.0085, h + 0.04 - SOCKET, 8), color: C.metal, at: [x * (1 + h * 0.25), RIM - 0.02 + (h - SOCKET) / 2, z * (1 + h * 0.25)], turn: [lean[0], 0, lean[2]] },
      ...moved(headOnShaft(id), m.multiply(UPSIDE)),
    ];
  };
  return [club("iron4", 0.03, 0.01, 0.15, 0.5), club("iron7", -0.02, 0.03, 0.12, 0.2), club("iron9", -0.02, -0.035, 0.1, -0.2), club("sw", 0.03, -0.03, 0.09, 0.7), club("putter", 0.115, 0.0, 0.1, 0.1)].flat();
}

// ---- places of the long clubs --------------------------------------------------

/** Frame of a headcover, see covermodels.ts: its origin at the end of the shaft, +y goes on along the shaft, +z is where the animal looks. */
function frame(at: XYZ, from: XYZ, look: XYZ): THREE.Matrix4 {
  const end = new THREE.Vector3(...at);
  const y = end.clone().sub(new THREE.Vector3(...from)).normalize();
  const z = new THREE.Vector3(...look);
  z.addScaledVector(y, -z.dot(y)).normalize();
  return new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z).setPosition(end);
}
/** Ends of the shafts, in the frame of the bag. The higher ones stand in front, so that every animal looks back over the heads of the others. */
export const SLOTS: Record<CappedClub, THREE.Matrix4> = {
  driver: frame([0.12, RIM + 0.45, -0.12], [0.075, RIM, -0.07], [-1, 0, -0.38]),
  wood3: frame([0.12, RIM + 0.38, 0.13], [0.075, RIM, 0.07], [-1, 0, 0.38]),
  wood5: frame([-0.07, RIM + 0.27, -0.17], [-0.03, RIM, -0.1], [-1, 0, -0.45]),
  hybrid: frame([-0.07, RIM + 0.23, 0.17], [-0.03, RIM, 0.1], [-1, 0, 0.45]),
};
/** How far the shafts reach down into the bag. */
const SHAFT = 0.6;
/** Here a cover waits while its club is out: stuck in at the edge, it leans out over the pockets. */
export const REST = frame([-0.205, RIM + 0.115, 0], [-0.05, RIM - 0.06, 0], [-0.6, 0, -1]);
/** Head of an uncovered club on the end of its shaft. */
export const HEAD_UP = UPSIDE.clone().scale(new THREE.Vector3(LARGE, LARGE, LARGE));

/** The shaft of a long club in the frame of its cover, and the heads of driver, woods and hybrid in the frame of a head. */
export const woodModels = () => ({
  shaft: fromShelf("bag shaft", () => build([{ geo: tube(0.0085, 0.0085, SHAFT, 8), color: C.metal, at: [0, -SHAFT / 2 - SOCKET, 0] }])),
  driver: fromShelf("bag driver", () => build(headOnShaft("driver"))),
  wood: fromShelf("bag wood", () => build(headOnShaft("wood3"))),
  hybrid: fromShelf("bag hybrid", () => build(headOnShaft("hybrid"))),
});

/** Behind the seats, a little inclined towards them. */
export const STOWED = new THREE.Matrix4().makeRotationZ(-0.1).scale(new THREE.Vector3(0.9, 0.9, 0.9)).setPosition(CLUBS[0] - 0.06, 0.58, -CLUBS[1]);
export const stowed = (parts: Part[]): Part[] => moved(parts, STOWED);

/** From the bag on the cart to the frame of the golfer who stands behind it, see `poseOf`. */
export const AT_BAG = (() => {
  const [f, l] = [CLUBS[0] - BAG[0], CLUBS[1] - BAG[1]];
  const look = Math.atan2(l, f);
  const [cos, sin] = [Math.cos(look), Math.sin(look)];
  // The golfer has his left at +x and looks to +z, the cart has its front at +x and its right at +z.
  const axes = new THREE.Matrix4().makeBasis(new THREE.Vector3(-sin, 0, cos), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-cos, 0, -sin));
  const feet = new THREE.Matrix4().makeTranslation(-BAG[0], 0, BAG[1]);
  return axes.multiply(feet).multiply(STOWED);
})();

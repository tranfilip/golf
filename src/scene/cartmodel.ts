/** The golf cart: rounded body with wheel arches, seats, helm, roof on posts and a bag full of clubs. Front towards +x. */
import * as THREE from "three";
import { CLASSIC, DYES, type Dye, type Outfit } from "@/game/outfit";
import { C, mix, rgb } from "@/game/palette";
import { coverParts, headParts, hoselParts, type Head } from "./clubheads";
import { fromShelf } from "./packed";
import { blob, build, chunk, gather, keeper, madeOf, outlineOf, pillow, pipe, plate, tube, turned, type Part, type XYZ } from "./shapes";

const HALF = Math.PI / 2;
/** Outer radius of a tyre and the places of the wheels: forwards, to the right. */
export const WHEEL = 0.28;
export const WHEELS = [[0.84, 0.5], [0.84, -0.5], [-0.78, 0.5], [-0.78, -0.5]] as const;
/** Middle of the steering wheel, its axis leans towards the driver. */
export const HELM = { at: [0.1, 1.07, -0.27] as XYZ, lean: 0.9, r: 0.165 };
const ARCH = 0.35;
/** Middle of the bag: forwards, to the left. */
const BAG_AT = [-1.24, 0.2] as const;
const SEAT = "#dd8d4a";
const SEAT_DARK = "#b96c36";
/** Outline of a cushion of the bench, seen from above. */
const SEAM = [[0.263, 0], [0.255, 0.2], [0.2, 0.254], [0, 0.259], [-0.2, 0.254], [-0.255, 0.2], [-0.263, 0], [-0.255, -0.2], [-0.2, -0.254], [0, -0.259], [0.2, -0.254], [0.255, -0.2]] as const;

/** Opening for a wheel, drawn from the front edge over the top to the back. */
const arch = (s: THREE.Shape, x: number, floor: number) => {
  const a = Math.asin((floor - WHEEL) / ARCH);
  s.lineTo(x + Math.cos(a) * ARCH, floor);
  s.absarc(x, WHEEL, ARCH, a, Math.PI - a, false);
};

function cowl(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0.43, 0.94);
  s.quadraticCurveTo(0.62, 1.0, 0.82, 0.9);
  s.quadraticCurveTo(1.24, 0.82, 1.37, 0.6);
  s.quadraticCurveTo(1.42, 0.44, 1.35, 0.33);
  arch(s, WHEELS[0][0], 0.33);
  s.lineTo(0.4, 0.33);
  s.quadraticCurveTo(0.42, 0.66, 0.36, 0.86);
  s.quadraticCurveTo(0.36, 0.93, 0.43, 0.94);
  return s;
}

function tail(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.04, 0.33);
  s.quadraticCurveTo(0.0, 0.52, -0.05, 0.64);
  s.quadraticCurveTo(-0.08, 0.69, -0.2, 0.69);
  s.lineTo(-0.92, 0.71);
  // Behind the seats there is a lower place for the bag, so that the clubs are within reach.
  s.quadraticCurveTo(-1.02, 0.71, -1.03, 0.62);
  s.quadraticCurveTo(-1.04, 0.56, -1.1, 0.555);
  s.lineTo(-1.36, 0.55);
  s.quadraticCurveTo(-1.45, 0.55, -1.45, 0.45);
  s.quadraticCurveTo(-1.45, 0.38, -1.42, 0.33);
  // From the back to the front, so the arch is walked the other way round.
  const a = Math.asin((0.33 - WHEEL) / ARCH);
  s.lineTo(WHEELS[2][0] - Math.cos(a) * ARCH, 0.33);
  s.absarc(WHEELS[2][0], WHEEL, ARCH, Math.PI - a, a, true);
  s.lineTo(-0.04, 0.33);
  return s;
}

/** Bag with pockets and straps, bottom at the origin, a little inclined towards the cart. */
function bagParts({ base, dark }: Dye): Part[] {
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

/** The clubs in it. */
function clubParts(): Part[] {
  const parts: Part[] = [];
  /** Heads stand up, so everything is turned upside down. */
  const club = (head: Head | "cover", x: number, z: number, h: number, turn: number, color: string = C.teal, trim: string = C.white) => {
    const lean: XYZ = [z * 0.5, turn, -x * 0.5];
    const top: XYZ = [x * (1 + h * 0.5), 0.88 + h, z * (1 + h * 0.5)];
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...top), new THREE.Quaternion().setFromEuler(new THREE.Euler(...lean)), new THREE.Vector3(1.12, 1.12, 1.12));
    parts.push({ geo: tube(0.0085, 0.0085, h + 0.06, 8), color: C.metal, at: [x * (1 + h * 0.25), 0.86 + h / 2, z * (1 + h * 0.25)], turn: [lean[0], 0, lean[2]] });
    const pieces = head === "cover" ? coverParts(color, trim) : [...headParts[head](), ...hoselParts()];
    for (const p of pieces) {
      const own = new THREE.Matrix4().compose(
        new THREE.Vector3(...(p.at ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.turn ?? [0, 0, 0]))),
        typeof p.scale === "number" ? new THREE.Vector3().setScalar(p.scale) : new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
      );
      if (head !== "cover") own.premultiply(new THREE.Matrix4().makeRotationX(Math.PI));
      parts.push({ ...p, geo: p.geo, at: undefined, turn: undefined, scale: undefined, matrix: own.premultiply(m) });
    }
  };
  club("cover", 0.06, 0.085, 0.27, 0.4, C.teal, C.white);
  club("cover", -0.05, 0.095, 0.21, -0.3, C.yellow, C.ink);
  club("iron", 0.075, -0.01, 0.2, 0.5);
  club("iron", 0.0, 0.0, 0.17, 0.2);
  club("iron", -0.075, -0.005, 0.13, -0.2);
  club("wedge", 0.045, -0.095, 0.11, 0.7);
  club("putter", -0.06, -0.09, 0.09, 0.1);
  return parts;
}

/** Panels, roof and stripes, all that is painted. */
function paintedParts({ base }: Dye): Part[] {
  const both = (f: (s: number) => Part[]) => [1, -1].flatMap(f);
  // The white cart has a yellow roof and teal stripes. All others are of one colour with white on it.
  const [roof, stripe] = base === C.white ? [C.yellow, C.teal] : [base, C.white];
  const groove = mix(rgb(base), rgb(C.ink), 0.72);
  /** Dark gap between two panels. */
  const gap = (points: XYZ[], r = 0.0045): Part => ({ geo: pipe(points, r, points.length > 2 ? 14 : 2, 5), color: C.ink, finish: "plain", shade: () => groove });
  return madeOf("lacquer", [
    { geo: plate(cowl(), 1.18, 0.1, 10, 4), color: base },
    { geo: plate(tail(), 1.18, 0.075, 10, 4), color: base },
    // Roof with a raised middle and a gutter around it.
    { geo: pillow(2.06, 0.17, 1.36, 0.32, 0.78, 28, 12), color: roof, finish: "canvas", at: [-0.16, 2.17, 0] },
    { geo: pillow(1.72, 0.13, 1.02, 0.32, 0.78, 28, 12), color: C.white, finish: "canvas", at: [-0.16, 2.215, 0] },
    // Lid of the bonnet.
    ...both((s) => [gap([[0.5, 0.957, s * 0.33], [0.62, 0.96, s * 0.33], [0.82, 0.9, s * 0.33], [1.01, 0.851, s * 0.33], [1.1675, 0.785, s * 0.3], [1.287, 0.701, s * 0.26]])]),
    gap([[0.5, 0.957, -0.33], [0.5, 0.957, 0.33]]), gap([[1.287, 0.701, -0.26], [1.287, 0.701, 0.26]]),
    ...both((s) => [
      { geo: chunk(0.5, 0.1, 0.1, 0.03), color: base, at: [0.19, 0.39, s * 0.52] },
      { geo: chunk(0.66, 0.05, 0.02, 0.01), color: stripe, at: [-0.5, 0.665, s * 0.571], turn: [0, 0, 0.012] },
      { geo: chunk(0.4, 0.05, 0.02, 0.01), color: stripe, at: [0.62, 0.74, s * 0.571], turn: [0, 0, -0.1] },
      // Gaps between the panels at the sides and a flap for the charger.
      gap([[0.84, 0.64, s * 0.59], [0.84, 0.78, s * 0.59]]), gap([[1.17, 0.46, s * 0.59], [1.25, 0.46, s * 0.59]]),
      gap([[-0.25, 0.44, s * 0.59], [-0.25, 0.585, s * 0.59], [-0.1, 0.585, s * 0.59], [-0.1, 0.44, s * 0.59], [-0.25, 0.44, s * 0.59]]),
      { geo: chunk(0.03, 0.012, 0.01, 0.003), color: C.metal, finish: "metal", at: [-0.125, 0.51, s * 0.592] },
    ]),
    // Badge on the bonnet.
    { geo: turned([[0.066, -0.02], [0.062, 0.006], [0, 0.012]], 20), color: base === C.red ? C.yellow : C.red, at: [1.12, 0.838, 0], turn: [0, 0, -0.42] },
  ]);
}

/** Everything else except the wheels and the helm. */
function frameParts(): Part[] {
  const both = (f: (s: number) => Part[]) => [1, -1].flatMap(f);
  const parts: Part[] = [
    // Frame between the wheels and the floor for the feet.
    { geo: chunk(2.62, 0.2, 0.66, 0.04), color: C.ink, at: [-0.05, 0.34, 0] },
    { geo: chunk(0.7, 0.36, 0.62, 0.05), color: C.ink, at: [0.84, 0.48, 0] },
    { geo: chunk(0.7, 0.36, 0.62, 0.05), color: C.ink, at: [-0.78, 0.46, 0] },
    { geo: chunk(0.62, 0.08, 1.04, 0.02), color: "#2b4a43", finish: "rubber", at: [0.18, 0.42, 0] },
    ...[-0.02, 0.08, 0.18, 0.28].map((x): Part => ({ geo: chunk(0.03, 0.016, 0.9, 0.006), color: C.ink, finish: "rubber", at: [x, 0.463, 0] })),
    // Dashboard with shelves and a column for the helm.
    { geo: pillow(0.2, 0.17, 1.02, 0.36, 0.59, 28, 12), color: C.ink, at: [0.42, 0.9, 0] },
    { geo: chunk(0.05, 0.1, 0.3, 0.02), color: "#2b4a43", at: [0.325, 0.89, 0.24] },
    { geo: tube(0.022, 0.028, 0.42, 14), color: C.ink, at: [0.25, 0.955, -0.27], turn: [0, 0, HALF - 0.64] },
    { geo: chunk(0.05, 0.03, 0.1, 0.012), color: C.metal, at: [0.23, 0.468, -0.2], turn: [0, 0, 0.45] },
    { geo: chunk(0.05, 0.03, 0.07, 0.012), color: C.metalDark, at: [0.23, 0.468, -0.36], turn: [0, 0, 0.45] },
    // Bumpers.
    { geo: pillow(0.12, 0.13, 1.12, 0.43, 0.78, 28, 12), color: C.ink, finish: "rubber", at: [1.36, 0.4, 0] },
    { geo: pillow(0.12, 0.13, 1.12, 0.43, 0.78, 28, 12), color: C.ink, finish: "rubber", at: [-1.46, 0.41, 0] },
    { geo: chunk(0.02, 0.09, 0.26, 0.01), color: C.yellow, at: [-1.525, 0.42, 0.3] },
    // Bench: two cushions, two backs and a rail behind them.
    ...both((s) => [
      { geo: pillow(0.54, 0.17, 0.53, 0.43, 0.72, 28, 12), color: SEAT, finish: "padded", lay: ([x, , z]) => [z, x], at: [-0.33, 0.745, s * 0.268], turn: [0, 0, 0.05] },
      // Welt around the cushion.
      { geo: pipe(SEAM.map(([x, z]): XYZ => [x, 0, z]), 0.008, 32, 6, true), color: SEAT_DARK, finish: "leather", at: [-0.33, 0.752, s * 0.268], turn: [0, 0, 0.05] },
      { geo: pillow(0.15, 0.42, 0.53, 0.46, 0.65, 28, 12), color: SEAT, finish: "padded", lay: ([, y, z]) => [z, y], at: [-0.635, 1.06, s * 0.268], turn: [0, 0, 0.17] },
      { geo: chunk(0.012, 0.05, 0.3, 0.005), color: SEAT_DARK, finish: "leather", at: [-0.555, 1.13, s * 0.268], turn: [0, 0, 0.17] },
      // Arm rest.
      { geo: pipe([[-0.6, 0.76, s * 0.56], [-0.6, 0.98, s * 0.575], [-0.5, 1.02, s * 0.575], [-0.24, 1.0, s * 0.575], [-0.17, 0.9, s * 0.57], [-0.19, 0.7, s * 0.56]], 0.017, 22, 9), color: C.ink },
    ]),
    { geo: chunk(0.05, 0.44, 1.02, 0.02), color: C.ink, at: [-0.72, 1.03, 0], turn: [0, 0, 0.17] },
    // Place for the bag, its rack and a box for drinks.
    { geo: chunk(0.36, 0.03, 0.96, 0.012), color: C.ink, at: [-1.25, 0.566, 0] },
    { geo: pipe([[-0.9, 1.0, -0.5], [-1.03, 1.03, -0.42], [-1.05, 1.03, 0], [-1.03, 1.03, 0.42], [-0.9, 1.0, 0.5]], 0.016, 19, 9), color: C.ink },
    { geo: chunk(0.28, 0.24, 0.36, 0.04), color: C.teal, at: [-1.24, 0.7, 0.26] },
    { geo: chunk(0.3, 0.07, 0.38, 0.03), color: C.white, at: [-1.24, 0.85, 0.26] },
    { geo: pipe([[-1.24, 0.87, 0.12], [-1.24, 0.95, 0.16], [-1.24, 0.95, 0.36], [-1.24, 0.87, 0.4]], 0.011, 14, 9), color: C.ink },
  ];
  parts.push(
    ...both((s) => [
      // Lights.
      { geo: turned([[0.07, 0], [0.05, 0.022], [0, 0.03]], 20), color: "#fff3c9", at: [1.357, 0.665, s * 0.36], turn: [0, 0, -HALF + 0.36] },
      { geo: turned([[0.092, -0.04], [0.09, 0.012], [0.076, 0.02], [0.066, 0]], 20), color: C.ink, at: [1.352, 0.663, s * 0.36], turn: [0, 0, -HALF + 0.36] },
      { geo: chunk(0.02, 0.09, 0.05, 0.01), color: C.red, at: [-1.452, 0.475, s * 0.46] },
      // Posts of the roof.
      { geo: pipe([[0.52, 0.92, s * 0.5], [0.46, 1.2, s * 0.53], [0.32, 1.8, s * 0.55], [0.24, 2.13, s * 0.53]], 0.032, 11, 9), color: C.ink },
      { geo: pipe([[-0.86, 0.7, s * 0.5], [-0.9, 1.0, s * 0.53], [-0.95, 1.8, s * 0.55], [-0.93, 2.13, s * 0.53]], 0.032, 11, 9), color: C.ink },
      // Mirror.
      { geo: pipe([[0.41, 1.42, s * 0.54], [0.43, 1.45, s * 0.64], [0.42, 1.5, s * 0.67]], 0.009, 8, 9), color: C.ink },
      { geo: pillow(0.05, 0.13, 0.1, 0.72, 0.78, 16, 8), color: C.ink, at: [0.42, 1.55, s * 0.68] },
      { geo: pillow(0.02, 0.1, 0.076, 0.72, 0.78, 16, 8), color: C.glass, at: [0.396, 1.55, s * 0.68] },
    ]),
    // Frame of the windscreen.
    { geo: pipe([[0.3, 1.88, -0.55], [0.3, 1.88, 0.55]], 0.014, 2, 9), color: C.ink },
    { geo: blob(2), color: C.white, at: [1.125, 0.849, 0], scale: [0.028, 0.014, 0.028], turn: [0, 0, -0.42] },
  );
  return parts;
}

/** Puts the bag where it belongs behind the seats. */
function stowed(parts: Part[]): Part[] {
  const lean = new THREE.Matrix4().makeRotationZ(-0.1).scale(new THREE.Vector3(0.9, 0.9, 0.9)).setPosition(BAG_AT[0] - 0.04, 0.58, -BAG_AT[1]);
  return parts.map((p) => {
    const own = p.matrix ?? new THREE.Matrix4().compose(
      new THREE.Vector3(...(p.at ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.turn ?? [0, 0, 0]))),
      typeof p.scale === "number" ? new THREE.Vector3().setScalar(p.scale) : new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
    );
    return { ...p, matrix: own.clone().premultiply(lean) };
  });
}

/** What the player may paint is made on its own, the rest only once. */
const kept = keeper();
const cartBody = (bag: Dye, paint: Dye): THREE.BufferGeometry =>
  gather([
    kept("paint", paint, () => build(paintedParts(paint))),
    kept("frame", 0, () => build([...frameParts(), ...stowed(clubParts())])),
    kept("bag", bag, () => build(stowed(bagParts(bag)))),
  ]);

/** Glass of the windscreen, drawn on its own because it is see-through. */
function cartGlass(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1.06, 0.92, 1, 1);
  return g.rotateY(HALF).rotateZ(0.23).translate(0.405, 1.42, 0);
}

/** Tyre with a tread, a rim with six holes, bolts and a cap. Turns around z. */
function cartWheel(): THREE.BufferGeometry {
  const parts: Part[] = [
    { geo: turned([[0.165, -0.085], [0.2, -0.098], [0.25, -0.092], [0.273, -0.07], [WHEEL, -0.045], [WHEEL, 0.045], [0.273, 0.07], [0.25, 0.092], [0.2, 0.098], [0.165, 0.085]], 36), color: C.ink, finish: "rubber", turn: [HALF, 0, 0],
      // Rings on the walls, grooves around the tread.
      lay: ([x, y, z]) => [Math.abs(Math.atan2(x, z)) * WHEEL, Math.hypot(x, z) + Math.abs(y)] },
  ];
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2;
    parts.push({ geo: chunk(0.012, 0.022, 0.12, 0.004), color: "#2b4a43", finish: "rubber", at: [Math.cos(a) * WHEEL * 0.985, Math.sin(a) * WHEEL * 0.985, 0], turn: [0, 0, a] });
  }
  for (const s of [1, -1]) {
    const face: XYZ = [s * HALF, 0, 0];
    parts.push(
      { geo: turned([[0.172, 0.09], [0.166, 0.1], [0.155, 0.09], [0.146, 0.07], [0.06, 0.082], [0, 0.082]], 26), color: C.white, finish: "lacquer", turn: face },
      { geo: turned([[0.05, 0.08], [0.046, 0.104], [0.03, 0.112], [0, 0.114]], 16), color: C.yellow, finish: "lacquer", turn: face },
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      parts.push(
        { geo: turned([[0.021, 0], [0.021, 0.004], [0, 0.004]], 12), color: C.metalDark, at: [Math.cos(a) * 0.107, Math.sin(a) * 0.107, s * 0.0745], turn: face },
        { geo: tube(0.007, 0.007, 0.012, 6), color: C.metalDark, at: [Math.cos(a + 0.52) * 0.068, Math.sin(a + 0.52) * 0.068, s * 0.084], turn: face },
      );
    }
  }
  return build(parts);
}

/** Lies in the plane of x and y, the driver looks at it from +z. */
function steeringWheel(): THREE.BufferGeometry {
  const { r } = HELM;
  return build([
    { geo: new THREE.TorusGeometry(r, 0.018, 10, 36), color: C.ink, finish: "leather" },
    ...[HALF, HALF + 2.2, HALF - 2.2].map((a): Part => ({ geo: chunk(r, 0.026, 0.014, 0.006), color: C.metalDark, at: [(Math.cos(a) * r) / 2, (Math.sin(a) * r) / 2, 0], turn: [0, 0, a] })),
    { geo: turned([[0.042, 0], [0.032, 0.02], [0, 0.024]], 14), color: C.red, turn: [HALF, 0, 0] },
  ]);
}

/** Lamps in front and behind when they are on, a little larger than the glass they cover. */
const cartLights = (): THREE.BufferGeometry =>
  build([1, -1].flatMap((s): Part[] => [
    { geo: turned([[0.074, 0.004], [0.054, 0.028], [0, 0.036]], 16), color: "#fff0c0", at: [1.357, 0.665, s * 0.36], turn: [0, 0, -HALF + 0.36] },
    { geo: chunk(0.024, 0.096, 0.056, 0.01), color: "#ff4a30", at: [-1.453, 0.475, s * 0.46] },
  ]));

/** Places of all corners of the large parts of the body and of four discs. */
function shadowOutline(body: THREE.BufferGeometry): THREE.BufferGeometry {
  const large = outlineOf(body);
  const count = Math.min(large.drawRange.count, large.index?.count ?? large.getAttribute("position").count);
  const from = large.getAttribute("position");
  const places: number[] = [];
  for (let i = 0; i < count; i++) {
    const k = large.index ? large.index.getX(i) : i;
    places.push(from.getX(k), from.getY(k), from.getZ(k));
  }
  for (const [x, z] of WHEELS) places.push(...new THREE.CylinderGeometry(WHEEL, WHEEL, 0.18, 28).rotateX(Math.PI / 2).translate(x, WHEEL, z).toNonIndexed().getAttribute("position").array);
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(places, 3));
  return out;
}

/** All models the cart is made of. */
export function cartModels({ bag, cart }: Pick<Outfit, "bag" | "cart"> = CLASSIC) {
  const body = fromShelf("cart", () => cartBody(DYES[bag.dye], DYES[cart.dye]), `${bag.dye} ${cart.dye}`);
  return {
    body, shade: fromShelf("cart shade", () => shadowOutline(body)), wheel: fromShelf("cart wheel", cartWheel),
    helm: fromShelf("cart helm", steeringWheel), glass: fromShelf("cart glass", cartGlass), lights: fromShelf("cart lights", cartLights),
  };
}

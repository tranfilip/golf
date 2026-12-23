/** The golf cart: rounded body with wheel arches, seats, helm, roof on posts and a bag full of clubs. Front towards +x. */
import * as THREE from "three";
import { C } from "@/game/palette";
import { coverParts, headParts, hoselParts, type Head } from "./clubheads";
import { blob, build, pillow, pipe, plate, slab, tube, turned, type Part, type XYZ } from "./shapes";

const HALF = Math.PI / 2;
/** Outer radius of a tyre and the places of the wheels: forwards, to the right. */
export const WHEEL = 0.28;
export const WHEELS = [[0.84, 0.5], [0.84, -0.5], [-0.78, 0.5], [-0.78, -0.5]] as const;
/** Middle of the steering wheel, its axis leans towards the driver. */
export const HELM = { at: [0.1, 1.07, -0.27] as XYZ, lean: 0.9, r: 0.165 };
const ARCH = 0.35;
/** Middle of the bag: forwards, to the left. */
const BAG_AT = [-1.24, 0.2] as const;
const SEAT = "#c9793f";
const SEAT_DARK = "#a85f2e";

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

/** Bag with pockets, straps and clubs, bottom at the origin, a little inclined towards the cart. */
export function bagParts(): Part[] {
  const parts: Part[] = [
    { geo: turned([[0, 0], [0.135, 0], [0.15, 0.03], [0.15, 0.1], [0.142, 0.14], [0.148, 0.5], [0.158, 0.86]], 18), color: C.red, soft: true },
    { geo: turned([[0.15, 0], [0.158, 0.02], [0.158, 0.09], [0.15, 0.11]], 18), color: C.ink, soft: true },
    { geo: turned([[0.156, 0.8], [0.172, 0.82], [0.174, 0.89], [0.16, 0.905], [0.142, 0.9], [0.14, 0.86], [0, 0.86]], 18), color: C.white, soft: true },
    // Dividers of the collar.
    { geo: slab(0.29, 0.03, 0.022, 0.01), color: C.ink, at: [0, 0.885, 0.03], smooth: true },
    { geo: slab(0.29, 0.03, 0.022, 0.01), color: C.ink, at: [0, 0.885, -0.055], smooth: true },
    // Pockets with zips.
    { geo: pillow(0.13, 0.34, 0.22, 0.4, 0.45, 16, 8), color: C.red, at: [-0.155, 0.3, 0], soft: true },
    { geo: pipe([[-0.217, 0.38, -0.085], [-0.222, 0.4, 0], [-0.217, 0.38, 0.085]], 0.006, 6, 5), color: C.white, smooth: true },
    { geo: pillow(0.09, 0.2, 0.18, 0.4, 0.45, 14, 6), color: "#c43a22", at: [-0.155, 0.6, 0], soft: true },
    { geo: pillow(0.2, 0.36, 0.09, 0.4, 0.45, 14, 6), color: "#c43a22", at: [-0.02, 0.4, -0.15], soft: true },
    { geo: pipe([[0.0, 0.78, 0.165], [-0.02, 0.62, 0.235], [-0.02, 0.4, 0.235], [0.0, 0.26, 0.15]], 0.014, 10, 6), color: C.ink, smooth: true },
    { geo: turned([[0.1505, 0.47], [0.156, 0.475], [0.156, 0.5], [0.151, 0.505]], 18), color: C.yellow, soft: true },
  ];
  /** Heads stand up, so everything is turned upside down. */
  const club = (head: Head | "cover", x: number, z: number, h: number, turn: number, color: string = C.teal, trim: string = C.white) => {
    const lean: XYZ = [z * 0.5, turn, -x * 0.5];
    const top: XYZ = [x * (1 + h * 0.5), 0.88 + h, z * (1 + h * 0.5)];
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...top), new THREE.Quaternion().setFromEuler(new THREE.Euler(...lean)), new THREE.Vector3(1.12, 1.12, 1.12));
    parts.push({ geo: tube(0.0085, 0.0085, h + 0.06, 6), color: C.metal, at: [x * (1 + h * 0.25), 0.86 + h / 2, z * (1 + h * 0.25)], turn: [lean[0], 0, lean[2]], smooth: true });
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

/** Everything except the wheels and the helm. */
export function cartBody(): THREE.BufferGeometry {
  const both = (f: (s: number) => Part[]) => [1, -1].flatMap(f);
  const parts: Part[] = [
    // Frame between the wheels and the floor for the feet.
    { geo: slab(2.62, 0.2, 0.66, 0.04), color: C.ink, at: [-0.05, 0.34, 0], smooth: true },
    { geo: slab(0.7, 0.36, 0.62, 0.05), color: C.ink, at: [0.84, 0.48, 0], smooth: true },
    { geo: slab(0.7, 0.36, 0.62, 0.05), color: C.ink, at: [-0.78, 0.46, 0], smooth: true },
    { geo: slab(0.62, 0.08, 1.04, 0.02), color: "#2b4a43", at: [0.18, 0.42, 0], smooth: true },
    ...[-0.02, 0.08, 0.18, 0.28].map((x): Part => ({ geo: slab(0.03, 0.016, 0.9, 0.006), color: C.ink, at: [x, 0.463, 0], smooth: true })),
    { geo: plate(cowl(), 1.14, 0.035, 9, 2), color: C.white, soft: true },
    { geo: plate(tail(), 1.14, 0.035, 9, 2), color: C.white, soft: true },
    // Dashboard with shelves and a column for the helm.
    { geo: pillow(0.2, 0.17, 1.02, 0.25, 0.45, 20, 6), color: C.ink, at: [0.42, 0.9, 0], soft: true },
    { geo: slab(0.05, 0.1, 0.3, 0.02), color: "#2b4a43", at: [0.325, 0.89, 0.24], smooth: true },
    { geo: tube(0.022, 0.028, 0.42, 9), color: C.ink, at: [0.25, 0.955, -0.27], turn: [0, 0, HALF - 0.64], smooth: true },
    { geo: slab(0.05, 0.03, 0.1, 0.012), color: C.metal, at: [0.23, 0.468, -0.2], turn: [0, 0, 0.45], smooth: true },
    { geo: slab(0.05, 0.03, 0.07, 0.012), color: C.metalDark, at: [0.23, 0.468, -0.36], turn: [0, 0, 0.45], smooth: true },
    // Bumpers.
    { geo: pillow(0.12, 0.13, 1.12, 0.3, 0.6, 18, 6), color: C.ink, at: [1.36, 0.4, 0], soft: true },
    { geo: pillow(0.12, 0.13, 1.12, 0.3, 0.6, 18, 6), color: C.ink, at: [-1.46, 0.41, 0], soft: true },
    { geo: slab(0.02, 0.09, 0.26, 0.01), color: C.yellow, at: [-1.525, 0.42, 0.3], smooth: true },
    // Bench: two cushions, two backs and a rail behind them.
    ...both((s) => [
      { geo: pillow(0.54, 0.17, 0.53, 0.3, 0.55, 20, 8), color: SEAT, at: [-0.33, 0.745, s * 0.268], turn: [0, 0, 0.05], soft: true },
      { geo: pillow(0.15, 0.42, 0.53, 0.32, 0.5, 20, 8), color: SEAT, at: [-0.635, 1.06, s * 0.268], turn: [0, 0, 0.17], soft: true },
      { geo: slab(0.012, 0.05, 0.3, 0.005), color: SEAT_DARK, at: [-0.555, 1.13, s * 0.268], turn: [0, 0, 0.17], smooth: true },
      // Arm rest.
      { geo: pipe([[-0.6, 0.76, s * 0.56], [-0.6, 0.98, s * 0.575], [-0.5, 1.02, s * 0.575], [-0.24, 1.0, s * 0.575], [-0.17, 0.9, s * 0.57], [-0.19, 0.7, s * 0.56]], 0.017, 16, 7), color: C.ink, smooth: true },
    ]),
    { geo: slab(0.05, 0.44, 1.02, 0.02), color: C.ink, at: [-0.72, 1.03, 0], turn: [0, 0, 0.17], smooth: true },
    // Roof with a raised middle and a gutter around it.
    { geo: pillow(2.02, 0.13, 1.32, 0.22, 0.6, 32, 8), color: C.yellow, at: [-0.16, 2.17, 0], soft: true },
    { geo: pillow(1.7, 0.1, 1.02, 0.22, 0.6, 28, 6), color: C.white, at: [-0.16, 2.215, 0], soft: true },
    // Bag, its rack and a box for drinks.
    { geo: slab(0.36, 0.03, 0.96, 0.012), color: C.ink, at: [-1.25, 0.566, 0], smooth: true },
    { geo: pipe([[-0.9, 1.0, -0.5], [-1.03, 1.03, -0.42], [-1.05, 1.03, 0], [-1.03, 1.03, 0.42], [-0.9, 1.0, 0.5]], 0.016, 14, 6), color: C.ink, smooth: true },
    { geo: slab(0.28, 0.24, 0.36, 0.04, 2), color: C.teal, at: [-1.24, 0.7, 0.26], smooth: true },
    { geo: slab(0.3, 0.07, 0.38, 0.03, 2), color: C.white, at: [-1.24, 0.85, 0.26], smooth: true },
    { geo: pipe([[-1.24, 0.87, 0.12], [-1.24, 0.95, 0.16], [-1.24, 0.95, 0.36], [-1.24, 0.87, 0.4]], 0.011, 10, 6), color: C.ink, smooth: true },
  ];
  parts.push(
    ...both((s) => [
      // Sills, stripes and lights.
      { geo: slab(0.5, 0.1, 0.1, 0.03), color: C.white, at: [0.19, 0.39, s * 0.52], smooth: true },
      { geo: slab(0.66, 0.05, 0.02, 0.01), color: C.teal, at: [-0.5, 0.665, s * 0.571], turn: [0, 0, 0.012], smooth: true },
      { geo: slab(0.4, 0.05, 0.02, 0.01), color: C.teal, at: [0.62, 0.74, s * 0.571], turn: [0, 0, -0.1], smooth: true },
      { geo: turned([[0.07, 0], [0.05, 0.022], [0, 0.03]], 16), color: "#fff3c9", at: [1.357, 0.665, s * 0.36], turn: [0, 0, -HALF + 0.36], soft: true },
      { geo: turned([[0.092, -0.04], [0.09, 0.012], [0.076, 0.02], [0.066, 0]], 16), color: C.ink, at: [1.352, 0.663, s * 0.36], turn: [0, 0, -HALF + 0.36], soft: true },
      { geo: slab(0.02, 0.09, 0.05, 0.01), color: C.red, at: [-1.452, 0.475, s * 0.46], smooth: true },
      // Posts of the roof.
      { geo: pipe([[0.52, 0.92, s * 0.5], [0.46, 1.2, s * 0.53], [0.32, 1.8, s * 0.55], [0.24, 2.13, s * 0.53]], 0.021, 10, 7), color: C.ink, smooth: true },
      { geo: pipe([[-0.86, 0.7, s * 0.5], [-0.9, 1.0, s * 0.53], [-0.95, 1.8, s * 0.55], [-0.93, 2.13, s * 0.53]], 0.021, 10, 7), color: C.ink, smooth: true },
      // Mirror.
      { geo: pipe([[0.41, 1.42, s * 0.54], [0.43, 1.45, s * 0.64], [0.42, 1.5, s * 0.67]], 0.009, 6, 5), color: C.ink, smooth: true },
      { geo: pillow(0.05, 0.13, 0.1, 0.5, 0.6, 12, 6), color: C.ink, at: [0.42, 1.55, s * 0.68], soft: true },
      { geo: pillow(0.02, 0.1, 0.076, 0.5, 0.6, 12, 6), color: C.glass, at: [0.396, 1.55, s * 0.68], soft: true },
    ]),
    // Frame of the windscreen.
    { geo: pipe([[0.3, 1.88, -0.55], [0.3, 1.88, 0.55]], 0.014, 2, 6), color: C.ink, smooth: true },
    // Badge on the bonnet.
    { geo: turned([[0.066, -0.02], [0.062, 0.006], [0, 0.012]], 18), color: C.red, at: [1.12, 0.838, 0], turn: [0, 0, -0.42], soft: true },
    { geo: blob(1), color: C.white, at: [1.125, 0.849, 0], scale: [0.028, 0.014, 0.028], turn: [0, 0, -0.42], smooth: true },
  );
  const lean = new THREE.Matrix4().makeRotationZ(-0.1).scale(new THREE.Vector3(0.9, 0.9, 0.9)).setPosition(BAG_AT[0] - 0.04, 0.58, -BAG_AT[1]);
  for (const p of bagParts()) {
    const own = p.matrix ?? new THREE.Matrix4().compose(
      new THREE.Vector3(...(p.at ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.turn ?? [0, 0, 0]))),
      typeof p.scale === "number" ? new THREE.Vector3().setScalar(p.scale) : new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
    );
    parts.push({ ...p, matrix: own.clone().premultiply(lean) });
  }
  return build(parts);
}

/** Glass of the windscreen, drawn on its own because it is see-through. */
export function cartGlass(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1.06, 0.92, 1, 1);
  return g.rotateY(HALF).rotateZ(0.23).translate(0.405, 1.42, 0);
}

/** Tyre with a tread, a rim with six holes, bolts and a cap. Turns around z. */
export function cartWheel(): THREE.BufferGeometry {
  const parts: Part[] = [
    { geo: turned([[0.165, -0.085], [0.2, -0.098], [0.25, -0.092], [0.273, -0.07], [WHEEL, -0.045], [WHEEL, 0.045], [0.273, 0.07], [0.25, 0.092], [0.2, 0.098], [0.165, 0.085]], 30), color: C.ink, turn: [HALF, 0, 0], soft: true },
  ];
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2;
    parts.push({ geo: slab(0.012, 0.022, 0.12, 0.004), color: "#2b4a43", at: [Math.cos(a) * WHEEL * 0.985, Math.sin(a) * WHEEL * 0.985, 0], turn: [0, 0, a], smooth: true });
  }
  for (const s of [1, -1]) {
    const face: XYZ = [s * HALF, 0, 0];
    parts.push(
      { geo: turned([[0.172, 0.09], [0.166, 0.1], [0.155, 0.09], [0.146, 0.07], [0.06, 0.082], [0, 0.082]], 26), color: C.white, turn: face, soft: true },
      { geo: turned([[0.05, 0.08], [0.046, 0.104], [0.03, 0.112], [0, 0.114]], 16), color: C.yellow, turn: face, soft: true },
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      parts.push(
        { geo: turned([[0.021, 0], [0.021, 0.004], [0, 0.004]], 10), color: C.metalDark, at: [Math.cos(a) * 0.107, Math.sin(a) * 0.107, s * 0.0745], turn: face, soft: true },
        { geo: tube(0.007, 0.007, 0.012, 6), color: C.metalDark, at: [Math.cos(a + 0.52) * 0.068, Math.sin(a + 0.52) * 0.068, s * 0.084], turn: face, smooth: true },
      );
    }
  }
  return build(parts);
}

/** Lies in the plane of x and y, the driver looks at it from +z. */
export function steeringWheel(): THREE.BufferGeometry {
  const { r } = HELM;
  return build([
    { geo: new THREE.TorusGeometry(r, 0.018, 8, 26), color: C.ink, smooth: true },
    ...[HALF, HALF + 2.2, HALF - 2.2].map((a): Part => ({ geo: slab(r, 0.026, 0.014, 0.006), color: C.metalDark, at: [(Math.cos(a) * r) / 2, (Math.sin(a) * r) / 2, 0], turn: [0, 0, a], smooth: true })),
    { geo: turned([[0.042, 0], [0.032, 0.02], [0, 0.024]], 14), color: C.red, turn: [HALF, 0, 0], soft: true },
  ]);
}

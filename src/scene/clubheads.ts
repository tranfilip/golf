/**
 * Club heads, the same ones in the hands of the golfer and in the bag. The shaft ends at the origin and comes from above,
 * leaning by the lie towards −z. The sole lies at y = 0, the toe looks to +z and the face to +x.
 */
import * as THREE from "three";
import { clubById, type ClubId } from "@/game/clubs";
import { C } from "@/game/palette";
import { blob, chunk, tube, type Part, type XYZ } from "./shapes";

export const HEADS = ["driver", "wood", "hybrid", "iron", "wedge", "putter"] as const;
export type Head = (typeof HEADS)[number];
export const headOf = (club: ClubId): Head => {
  const { kind } = clubById(club);
  return kind !== "wood" ? kind : club === "driver" || club === "hybrid" ? club : "wood";
};

const RAD = Math.PI / 180;
/** Lofts of the faces in degrees, as on real clubs. How high a ball flies is up to the game, see clubs.ts. */
const LOFTS: Record<ClubId, number> = {
  driver: 10, wood3: 15, wood5: 18, hybrid: 21, iron4: 23, iron5: 26, iron6: 29.5, iron7: 33.5, iron8: 37.5, iron9: 42,
  pw: 46, gw: 50, sw: 55, lw: 60, putter: 3,
};
/** Club that each model is made after. All others with the same head make do with it, a little smaller or turned to their own loft. */
const MODEL: Record<Head, ClubId> = { driver: "driver", wood: "wood3", hybrid: "hybrid", iron: "iron7", wedge: "sw", putter: "putter" };
/** How far the blade of an iron turns from the loft of its model, in radians. Woods stay as they are. */
export const loftTurn = (club: ClubId): number => {
  const head = headOf(club);
  return head === "iron" || head === "wedge" ? (LOFTS[club] - LOFTS[MODEL[head]]) * RAD : 0;
};
/** The fairway woods get smaller with their number. */
export const sizeOf = (club: ClubId): number => (club === "wood5" ? 0.92 : 1);
/** Between the shaft and the upright while the sole lies flat. The golfer has his own for every club, these are for the necks and the bag. */
export const LIE: Record<Head, number> = { driver: 0.86, wood: 0.83, hybrid: 0.8, iron: 0.75, wedge: 0.69, putter: 0.49 };
/** Height of the axis around which blades turn, inside the neck. */
export const PIVOT = 0.012;

/** Skin over rings with the same number of points, from the first to the last. A single point closes an end. */
function skin(rings: XYZ[][]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let k = 0; k < rings.length - 1; k++) {
    const [a, b] = [rings[k], rings[k + 1]];
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (a.length > 1) pos.push(...a[i], ...a[j], ...b[b.length > 1 ? j : 0]);
      if (b.length > 1) pos.push(...a[a.length > 1 ? i : 0], ...b[j], ...b[i]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
/** Flat strips, each from its four corners: painted lines and grooves cost two triangles that way. */
function strips(list: [XYZ, XYZ, XYZ, XYZ][]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(list.flatMap(([a, b, c, d]) => [...a, ...b, ...c, ...a, ...c, ...d]), 3));
  return g;
}
/** Place in the middle of the shaft, so many metres from its end. */
const along = (head: Head, far: number): XYZ => [0, Math.cos(LIE[head]) * far, -Math.sin(LIE[head]) * far];
/** Where the neck grows out of a wood: a cone that comes out of the heel. */
const collar = (head: Head, wide: number): Part =>
  ({ geo: tube(0.0148, wide, 0.038, 14), color: C.black, finish: "plastic", at: along(head, 0.03), turn: [-LIE[head], 0, 0] });
/** The same for a blade: the bend between it and the neck. */
const elbow = (head: Head): Part => ({ geo: blob(1), color: C.steel, finish: "metal", at: along(head, 0.021), scale: 0.0144 });

/** Cuts through a wood from the face to the back: place between the two, half its width, how far it moves to the toe, crown and sole, all as shares. */
const CUTS: [at: number, wide: number, toe: number, top: number, low: number][] = [
  [0.012, 0.47, 0, 0.66, 0.24], [0.03, 0.79, 0, 0.83, 0.1], [0.075, 0.89, 0, 0.91, 0.035], [0.21, 0.985, 0, 0.985, 0], [0.41, 1, 0.01, 1, 0.004],
  [0.63, 0.9, 0.035, 0.91, 0.05], [0.82, 0.69, 0.06, 0.75, 0.13], [0.94, 0.42, 0.08, 0.6, 0.23],
];
const AROUND = 24;
type Wood = { head: "driver" | "wood" | "hybrid"; /** From heel to toe, from the face to the back, from the sole to the crown. */ long: number; deep: number; high: number; sole: string };

/** Driver, fairway woods and hybrid: shaped like a pear, the crown round and low at the back, in front a face that leans back by the loft. */
function wood({ head, long, deep, high, sole }: Wood): Part[] {
  const [front, waist, middle] = [0.021, 0.42 * high, long / 2 - 0.027];
  const lean = Math.tan(LOFTS[MODEL[head]] * RAD);
  const spot = (at: number, y: number, z: number): XYZ => [front - at * deep - lean * (y - waist) * Math.max(0, 1 - at / 0.4), y, z];
  const ring = ([at, wide, toe, top, low]: (typeof CUTS)[number]): XYZ[] =>
    Array.from({ length: AROUND }, (_, i) => {
      const a = (i / AROUND) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const y = waist + (s > 0 ? (top * high - waist) * s ** 0.92 : (waist - low * high) * -(Math.abs(s) ** 0.75));
      return spot(at, y, middle + toe * long + Math.sign(c) * Math.abs(c) ** 0.9 * wide * (long / 2));
    });
  const rings = CUTS.map(ring);
  const lines = [-0.5, -0.25, 0, 0.25, 0.5].flatMap((k) => [-1, 1].map((s): [XYZ, XYZ, XYZ, XYZ] => {
    const y = high * (0.45 + 0.42 * k);
    const [from, to, h] = [long * 0.09, long * (0.3 - 0.22 * k * k), 0.0011];
    const at = (z: number, up: number): XYZ => {
      const [x, , w] = spot(0.012 + 0.018 * Math.max(0, z / (long * 0.4) - 0.5), y + up, middle + s * z);
      return [x + 0.0012, y + up, w];
    };
    const [a, b] = s > 0 ? [to, from] : [from, to];
    return [at(a, -h), at(b, -h), at(b, h), at(a, h)];
  }));
  /** The mark lies on the crown between two of the cuts. */
  const crown = (k: number, side: number): XYZ => {
    const [x, y] = [0, 1].map((c) => rings[2][AROUND / 4][c] * (1 - k) + rings[3][AROUND / 4][c] * k);
    return [x, y + 0.0006, middle + side];
  };
  return [
    { geo: skin([...rings.slice(1), [[front - deep, waist, middle + long * 0.08]]]), color: ([, y]) => (y < waist ? sole : C.black), finish: "plastic" },
    { geo: skin([[spot(0, waist, middle)], rings[0], rings[1]]), color: C.metalDark, finish: "metal" },
    { geo: strips(lines), color: C.black, finish: "plastic" },
    collar(head, head === "driver" ? 0.021 : 0.018),
    // Aiming mark on the crown.
    { geo: strips([[crown(0.05, -0.0042), crown(0.95, -0.0008), crown(0.95, 0.0008), crown(0.05, 0.0042)]]), color: C.white, finish: "plastic" },
  ];
}

/** Cuts through a blade from the heel to the toe: place, length of the face and height of the sole above the ground. */
type Cut = [z: number, face: number, low: number];
const IRON: Cut[] = [[-0.011, 0.02, 0.006], [0.002, 0.034, 0.002], [0.022, 0.041, 0], [0.045, 0.051, 0], [0.067, 0.061, 0.0005], [0.084, 0.067, 0.003], [0.094, 0.061, 0.009], [0.0995, 0.043, 0.019]];
const WEDGE: Cut[] = [[-0.011, 0.024, 0.006], [0.002, 0.04, 0.002], [0.022, 0.05, 0], [0.045, 0.063, 0], [0.067, 0.076, 0.0005], [0.085, 0.083, 0.003], [0.096, 0.075, 0.009], [0.102, 0.053, 0.019]];

/** Irons and wedges: a flat blade with grooves, thin at the top line, with a muscle at the back and a sole that gets wider with the loft. */
function blade(club: ClubId): Part[] {
  const head = headOf(club) as "iron" | "wedge";
  const loft = LOFTS[MODEL[head]] * RAD;
  const cuts = head === "iron" ? IRON : WEDGE;
  const [sole, edge] = head === "iron" ? [0.021, 0.0062] : [0.031, 0.006];
  const [sin, cos] = [Math.sin(loft), Math.cos(loft)];
  /** Place on the face `up` along it and `off` behind it. */
  const on = (up: number, off: number, low: number, z: number): XYZ => [0.0125 - sin * up - cos * off, low + 0.0035 + cos * up - sin * off, z];
  const ring = ([z, face, low]: Cut): XYZ[] => {
    // Heel and toe are thinner than the middle.
    const w = sole * (z < 0 || z > 0.09 ? 0.72 : z > 0.08 ? 0.9 : 1);
    return [
      on(0, 0, low, z), on(face - 0.0015, 0, low, z), on(face, 0.0018, low, z), on(face - 0.0005, edge, low, z), on(face * 0.56, edge, low, z),
      on(face * 0.42, edge + 0.0045, low, z), [0.0125 - w - sin * 0.016, low + 0.0085, z], [0.0125 - w, low + 0.001, z], [0.0085, low, z],
    ];
  };
  const rings = cuts.map(ring);
  const middle = (r: XYZ[], z: number): XYZ => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length, z];
  const last = cuts[cuts.length - 1][0];
  const tall = (z: number) => {
    const i = Math.max(1, cuts.findIndex((c) => c[0] >= z));
    const [a, b] = [cuts[i - 1], cuts[i]];
    return a[1] + ((b[1] - a[1]) * (z - a[0])) / (b[0] - a[0]);
  };
  const grooves = Array.from({ length: head === "iron" ? 7 : 9 }, (_, k): [XYZ, XYZ, XYZ, XYZ] => {
    const up = 0.008 + k * 0.0062;
    let from = 0.022;
    while (tall(from) < up + 0.007) from += 0.002;
    const at = (z: number, u: number) => on(u, -0.0007, 0, z);
    return [at(0.08, up - 0.0011), at(from, up - 0.0011), at(from, up + 0.0011), at(0.08, up + 0.0011)];
  });
  const turned = (g: THREE.BufferGeometry) => g.translate(0, -PIVOT, 0).rotateZ(loftTurn(club)).translate(0, PIVOT, 0);
  return [
    { geo: turned(skin([[middle(rings[0], cuts[0][0] - 0.004)], ...rings, [middle(rings[rings.length - 1], last + 0.0025)]])), color: C.steel, finish: "metal" },
    { geo: turned(strips(grooves)), color: C.metalDark, finish: "metal" },
    elbow(head),
  ];
}

/** A narrow blade with a straight face, behind it a low step that carries the aiming line. */
function putter(): Part[] {
  const front = 0.018;
  const ring = ([z, k, low]: [number, number, number]): XYZ[] =>
    ([[0, 0.003], [0, 0.026], [0.002, 0.029], [0.0115, 0.029], [0.0135, 0.027], [0.0145, 0.0125], [0.037, 0.0105], [0.042, 0.006], [0.038, 0.0005], [0.003, 0]] as const)
      .map(([back, y]): XYZ => [front - 0.0015 * (1 - k) - back * k, low + (y - 0.0145) * (0.4 + 0.6 * k) + 0.0145 * (0.4 + 0.6 * k), z]);
  const rings = ([[-0.031, 0.5, 0.004], [-0.027, 0.86, 0.001], [-0.02, 1, 0], [0.086, 1, 0], [0.093, 0.86, 0.001], [0.097, 0.5, 0.004]] as [number, number, number][]).map(ring);
  const end = (z: number): XYZ => [front - 0.011, 0.012, z];
  const step = (x: number, y: number): boolean => x < front - 0.0146 && y > 0.0098;
  return [
    { geo: skin([[end(-0.032)], ...rings, [end(0.098)]]), color: ([x, y], [, up]) => (up > 0.8 && step(x, y) ? C.ink : C.steel), finish: "metal" },
    { geo: strips([[[front + 0.0007, 0.0055, 0.074], [front + 0.0007, 0.0055, -0.008], [front + 0.0007, 0.0235, -0.008], [front + 0.0007, 0.0235, 0.074]]]), color: C.metalDark, finish: "metal" },
    // Aiming line, over the step and the top edge.
    { geo: chunk(0.025, 0.003, 0.0042, 0.001), color: C.white, finish: "plastic", at: [front - 0.027, 0.0118, 0.033], turn: [0, 0, 0.09] },
    { geo: chunk(0.0095, 0.003, 0.0042, 0.001), color: C.ink, finish: "plastic", at: [front - 0.0068, 0.0286, 0.033] },
    elbow("putter"),
  ];
}

/** The head of a club. The golfer holds one model for each kind of head and turns it to the loft of the club. */
export const headParts = (club: ClubId): Part[] => {
  switch (headOf(club)) {
    case "driver":
      // Matt black all around.
      return wood({ head: "driver", long: 0.176, deep: 0.152, high: 0.084, sole: C.black });
    case "wood":
      return wood({ head: "wood", long: 0.148, deep: 0.114, high: 0.056, sole: C.metalDark });
    case "hybrid":
      return wood({ head: "hybrid", long: 0.126, deep: 0.074, high: 0.053, sole: C.metalDark });
    case "putter":
      return putter();
    default:
      return blade(club);
  }
};
export const modelParts = (head: Head): Part[] => headParts(MODEL[head]);
/** From the end of the shaft to the middle of the face: towards the target and towards the toe. */
export const SWEET: Record<Head, [number, number]> = { driver: [0.021, 0.061], wood: [0.021, 0.047], hybrid: [0.02, 0.036], iron: [0.006, 0.052], wedge: [0.002, 0.052], putter: [0.018, 0.033] };

/** The shaft itself ends this far inside the neck, so that it does not come out of the heel. */
export const SOCKET = 0.028;
/** Neck between the shaft and any head. It goes with the shaft, which comes at an angle. */
export const hoselParts = (): Part[] => [
  { geo: tube(0.0112, 0.0138, 0.069, 14), color: C.steel, finish: "metal", at: [0, 0.0545, 0] },
  { geo: tube(0.0125, 0.0122, 0.022, 14), color: C.ink, at: [0, 0.097, 0] },
];

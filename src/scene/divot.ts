/**
 * What a club throws up where it meets the ground: how much of it, how fast and what stays behind. Only numbers and
 * models, Strike.tsx lets them fly.
 */
import * as THREE from "three";
import { clubById, type ClubId } from "@/game/clubs";
import { clamp, hash2, smoothstep } from "@/game/geom";
import type { Theme } from "@/game/course/types";
import { tonesOf } from "@/game/look";
import { C, rgb } from "@/game/palette";
import { Surf, type SurfId } from "@/game/surface";
import { blob, build, leaf, lumpy, outline, plate, type Part, type XYZ } from "./shapes";

// ---- how much of everything -------------------------------------------------------

/** Pieces a fast computer throws up with one full stroke. Lower levels of detail have a share of them, see quality.ts. */
const FULL = { sand: 150, dust: 16, soil: 28, blades: 24, drops: 16 } as const;
/** With less than this a stroke would look like a mistake, so no device gets fewer. */
const LEAST = { sand: 56, dust: 8, soil: 11, blades: 11, drops: 7 } as const;
/** Places for all of them at once. */
export const ROOM = { crumbs: FULL.sand + FULL.drops, blades: 60, dust: FULL.dust } as const;
/** Pieces of turf and marks in the ground that stay until the hole is finished. After that the oldest one goes. */
export const KEPT = { many: 12, few: 6 } as const;
/** Smaller pieces of turf that come off with the large one. They do not stay. */
export const SCRAPS = 3;

export type Blow = {
  lie: SurfId;
  club: ClubId;
  /** 1 is a full stroke. */
  power: number;
  /** How wet the ground is, from 0 to 1. */
  wet: number;
  /** The ball stands on a tee. */
  teed: boolean;
};
export type Spray = {
  sand: number; dust: number; soil: number; blades: number; drops: number;
  /** Metres from one end of the piece of turf to the other, 0 when none comes off. */
  turf: number;
  scraps: number;
  /** What stays in the ground and how long it is, in metres. */
  mark: "dent" | "scar" | null;
  long: number;
};

/** Kind of ground a club can bite into: shares of the soil, of the blades and size of the turf. */
const BITE: Partial<Record<SurfId, readonly [soil: number, blades: number, turf: number]>> = {
  [Surf.Fairway]: [1, 0.7, 1],
  [Surf.Fringe]: [0.8, 0.7, 0.8],
  [Surf.Tee]: [0.8, 0.7, 0.8],
  [Surf.Semi]: [0.75, 1.3, 0.95],
  // Long grass holds the soil back and gets cut itself.
  [Surf.Rough]: [0.4, 2.3, 0.82],
  [Surf.Field]: [0.5, 2.1, 0.75],
  // Hardly anything gets through to the soil.
  [Surf.Tall]: [0.25, 2.6, 0.66],
  [Surf.Wetland]: [0.6, 2, 0.8],
  [Surf.Forest]: [1, 1.2, 0.7],
};

/** Woods sweep the ball off the ground, only irons and wedges go down into it. */
const digs = (club: ClubId): boolean => ["iron", "wedge"].includes(clubById(club).kind);
/** How deep a club goes down, from 0 to 1. A soft chip only brushes the grass. */
const depth = (power: number): number => smoothstep((power - 0.12) / 0.5);
/** Whether a stroke is hard enough to tear out a piece of turf. */
const tears = (club: ClubId, power: number): boolean => digs(club) && depth(power) > 0.2;
/** Woods knock the tee out of the ground, irons take it along with the turf around it. A chip only tips it over. */
export const throwsTee = (club: ClubId, power: number): boolean => clubById(club).kind === "wood" || tears(club, power);

/** @param share of the pieces this device can bear, from 0 to 1 */
export function sprayOf({ lie, club, power, wet, teed }: Blow, share: number): Spray {
  const none: Spray = { sand: 0, dust: 0, soil: 0, blades: 0, drops: 0, turf: 0, scraps: 0, mark: null, long: 0 };
  if (clubById(club).kind === "putter") return none;
  const hard = clamp(power, 0, 1);
  const count = (what: keyof typeof FULL, part: number) => {
    const n = FULL[what] * part;
    return Math.round(Math.max(Math.min(n, LEAST[what] * part), n * share));
  };
  const drops = wet > 0.05 && lie !== Surf.Path ? count("drops", (0.4 + 0.6 * wet) * (0.5 + 0.5 * hard)) : 0;
  if (lie === Surf.Bunker)
    // Wet sand comes out in fewer and heavier lumps and hardly any of it turns to dust.
    return { ...none, sand: count("sand", (0.55 + 0.45 * hard) * (1 - 0.25 * wet)), dust: count("dust", (0.6 + 0.4 * hard) * (1 - 0.8 * wet)), drops, mark: "dent", long: 0.56 + 0.24 * hard };
  // The club only scratches the ice.
  if (lie === Surf.Ice) return { ...none, drops: count("drops", 0.4 + 0.6 * hard) };
  if (lie === Surf.Path) return { ...none, sand: count("sand", 0.12), dust: count("dust", 0.35 * (1 - wet)) };
  const bite = BITE[lie];
  if (!bite) return none;
  const [soil, blades, turf] = bite;
  const most = ROOM.blades / FULL.blades;
  if (!digs(club)) return { ...none, blades: count("blades", Math.min(most, blades * (teed ? 0.7 : 0.85) * (0.5 + 0.5 * hard))), soil: teed ? 0 : count("soil", 0.15 * soil), drops };
  const deep = depth(hard);
  const off = tears(club, hard);
  return {
    ...none,
    soil: count("soil", soil * (0.3 + 0.7 * deep)),
    blades: count("blades", Math.min(most, blades * (0.5 + 0.5 * deep))),
    drops,
    turf: off ? turf * (0.27 + 0.2 * deep) : 0,
    scraps: off ? (share < 0.6 ? 1 : 2) : 0,
    mark: off ? "scar" : null,
    long: turf * (0.32 + 0.22 * deep),
  };
}

// ---- colours -----------------------------------------------------------------------

/** Whatever flies up has the tones of the ground it comes from. */
const GROUND = tonesOf(undefined);
export const SAND = [GROUND.sand, GROUND.sand, GROUND.beach, GROUND.sand2, GROUND.beach, "#dcb97a"] as const;
/** Sand that has soaked up the rain. */
export const WET_SAND = ["#b9a271", "#a68e5f", "#947c51", "#c2ad7d"] as const;
export const SOIL = [C.soil, C.soilDark, C.soilLight] as const;
export const DROPS = [C.foam, C.sky, "#d8f4f6"] as const;
export const GRAVEL = [GROUND.path, GROUND.pathEdge, GROUND.sandShade] as const;
/** Darker and brighter than the lawn they come from, or nobody would see them in front of it. */
const GRASS = [GROUND.fairway, GROUND.rough, GROUND.fairwayRim, "#3f8838"] as const;
/** Turf first, then the blades. */
export const TURF: Partial<Record<SurfId, readonly string[]>> = {
  [Surf.Fairway]: GRASS,
  [Surf.Fringe]: [GROUND.fringe, GROUND.rough, GROUND.fairwayRim, "#3f8838"],
  [Surf.Tee]: [GROUND.tee, GROUND.rough, GROUND.teeRim, "#3f8838"],
  [Surf.Semi]: [GROUND.semi, GROUND.rough, GROUND.fairway, GROUND.rough3],
  [Surf.Rough]: ["#6aa845", GROUND.semi, GROUND.rough3, GROUND.fairway, "#357c3a"],
  [Surf.Field]: [GROUND.field, GROUND.outer, "#c9a94c"],
  [Surf.Tall]: ["#959b48", "#c9b26c", "#b39850", GROUND.rough3, "#d8c68c"],
  [Surf.Wetland]: [GROUND.wetland, GROUND.reed, GROUND.rough3],
  [Surf.Forest]: [GROUND.forest, GROUND.rough3, GROUND.outer2],
};
/** On a course in winter it is snow that flies up. */
export const SNOW = ["#ffffff", "#e6f0f7", "#f4f9fd", "#cfdfea"] as const;
export const turfOf = (lie: SurfId, winter = false): readonly string[] => (winter ? SNOW : (TURF[lie] ?? GRASS));
/** What comes out of a bunker, on a heap and on a volcano it is black. */
export const sandOf = (theme: Theme | undefined): readonly string[] => {
  const { sand, sand2, sandShade } = tonesOf(theme);
  return theme === "heap" || theme === "volcano" ? [sand, sand2, sandShade] : SAND;
};

// ---- models ------------------------------------------------------------------------

/** Crumb of sand or soil, also a drop. White, its colour comes with every single one. */
export const crumb = (): THREE.BufferGeometry => build([{ geo: lumpy(blob(1), 0.17, 5), color: C.white }]);
/** Blade of grass around its middle, one unit long. */
export const blade = (): THREE.BufferGeometry => build([{ geo: leaf(0.24, 1, 0.09).translate(0, -0.45, 0), color: C.white }]);

/** Torn edge of a piece of turf, one unit long and half as wide. It has been cut out towards +x. */
const TORN: [number, number][] = [
  [-0.5, -0.07], [-0.4, -0.2], [-0.16, -0.18], [0.06, -0.27], [0.3, -0.21], [0.42, -0.26], [0.5, -0.02], [0.38, 0.13], [0.24, 0.26], [0.02, 0.2], [-0.18, 0.26], [-0.36, 0.15],
];
/** Turf bends like a rag, its ends hang down. */
const hang = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - 0.42 * p.getX(i) ** 2 + 0.16 * p.getX(i) * p.getZ(i));
  return g;
};
const slab = (thick: number, size: number, y: number) => hang(plate(outline(TORN.map(([x, z]) => [x * size, z * size]), 0.06), thick, thick * 0.32, 2, 1).rotateX(-Math.PI / 2).translate(0, y, 0));

/** Upper half of a piece of turf: short grass with a few longer blades. White, too. */
export function turfTop(): THREE.BufferGeometry {
  const parts: Part[] = [{ geo: slab(0.11, 1, 0.055), color: "#f4f4f4" }];
  for (let i = 0; i < 13; i++) {
    const [a, b, c] = [hash2(i, 1, 57), hash2(i, 2, 57), hash2(i, 3, 57)];
    const [x, z] = [(a - 0.5) * 0.86, (b - 0.5) * 0.36];
    parts.push({ geo: leaf(0.075, 0.16 + 0.14 * c, 0.03), color: i % 3 ? "#ffffff" : "#c9d2b8", at: [x, 0.07 - 0.42 * x * x, z], turn: [(b - 0.5) * 1.5, c * 6, (0.5 - a) * 1.3] });
  }
  return build(parts);
}
/** Lower half: soil with a few lumps that hang on the roots. */
export function turfRoots(): THREE.BufferGeometry {
  const tones = [C.soilDark, C.soil, C.soilLight] as const;
  const parts: Part[] = [{ geo: slab(0.12, 0.95, -0.05), color: tones }];
  for (let i = 0; i < 8; i++) {
    const [a, b, c] = [hash2(i, 4, 57), hash2(i, 5, 57), hash2(i, 6, 57)];
    const [x, z] = [(a - 0.5) * 0.7, (b - 0.5) * 0.3];
    const s = 0.05 + 0.05 * c;
    parts.push({ geo: blob(1), color: tones, at: [x, -0.11 - 0.42 * x * x, z], scale: [s * 1.3, s * 0.8, s] });
  }
  return build(parts);
}

/** Ring of a mark: share of the way to the edge, height, colour and how solid it is. */
type Ring = readonly [r: number, h: number, color: string, solid: number];
/**
 * Mark on the ground. It cannot go down into the ground, so its rim stands up a little and the middle lies as deep as
 * the grass around it. One unit long, longer than wide and with an uneven edge. The far end lies at +x.
 */
function hollow(rings: readonly Ring[], wide: number, ragged: number, ahead: number, seed: number): THREE.BufferGeometry {
  const sides = 26;
  const [pos, col, index]: number[][] = [[], [], []];
  const put = ([r, h, color, solid]: Ring, k: number) => {
    const a = (k / sides) * Math.PI * 2;
    const rag = 1 + ragged * r * (hash2(k % sides, 7, seed) - 0.5) * 2;
    pos.push(Math.cos(a) * r * rag * 0.5, h * (1 + ahead * Math.cos(a)), Math.sin(a) * r * rag * 0.5 * wide);
    const grain = 0.94 + 0.12 * hash2(k % sides, Math.round(r * 50), seed);
    col.push(...rgb(color).map((v) => v * grain), solid);
  };
  put(rings[0], 0);
  for (let j = 1; j < rings.length; j++) for (let k = 0; k < sides; k++) put(rings[j], k);
  const at = (j: number, k: number) => (j ? 1 + (j - 1) * sides + (k % sides) : 0);
  for (let j = 1; j < rings.length; j++)
    for (let k = 0; k < sides; k++) {
      if (j > 1) index.push(at(j - 1, k), at(j - 1, k + 1), at(j, k));
      index.push(at(j, k), at(j - 1, k + 1), at(j, k + 1));
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Hole that a piece of turf has left behind. */
export const scar = (): THREE.BufferGeometry =>
  hollow([[0, 0, C.soilDark, 1], [0.45, 0.002, C.soilDark, 1], [0.7, 0.018, C.soil, 1], [0.86, 0.052, C.soilLight, 1], [0.95, 0.05, C.soil, 0.9], [1.12, 0, C.soil, 0]], 0.5, 0.17, 0.25, 61);
/** Sand that never sees the sun is still damp. */
const DEEP = "#c4985c";
/** Shallow dent in the sand with a low wall around it, the most of it in front. */
export const dent = (): THREE.BufferGeometry =>
  hollow([[0, 0, DEEP, 1], [0.26, 0.003, DEEP, 1], [0.5, 0.034, C.sandShade, 1], [0.66, 0.088, C.sand2, 1], [0.77, 0.094, C.beach, 1], [0.93, 0.04, C.sand, 0.9], [1.18, 0, C.sand, 0]], 0.66, 0.1, 0.4, 67);

// ---- how it flies --------------------------------------------------------------------

const GRAVITY = 9.81;
/** Everything in the air at one moment is `age` seconds under way. */
export type Flight = { x: number; y: number; z: number; vx: number; vy: number; vz: number; /** How much the air brakes it, in 1/s. */ drag: number; /** Speed of the air. */ wx: number; wy: number };
/** Place after `age` seconds, worked out at once, so that it does not matter how many pictures there have been. */
export function flyTo(f: Flight, age: number, out: XYZ): XYZ {
  const e = (1 - Math.exp(-f.drag * age)) / f.drag;
  const sink = GRAVITY / f.drag;
  out[0] = f.x + f.wx * age + (f.vx - f.wx) * e;
  out[1] = f.y + f.wy * age + (f.vy - f.wy) * e;
  out[2] = f.z - sink * age + (f.vz + sink) * e;
  return out;
}
const spot: XYZ = [0, 0, 0];
/** Seconds until something comes down on the ground, at most `limit`. */
export function landing(f: Flight, floor: (x: number, y: number) => number, limit = 3): number {
  const step = 1 / 30;
  let t = step;
  for (; t < limit; t += step) {
    flyTo(f, t, spot);
    if (spot[2] <= floor(spot[0], spot[1])) break;
  }
  let [a, b] = [t - step, t];
  for (let i = 0; i < 6; i++) {
    const m = (a + b) / 2;
    flyTo(f, m, spot);
    if (spot[2] <= floor(spot[0], spot[1])) b = m;
    else a = m;
  }
  return b;
}

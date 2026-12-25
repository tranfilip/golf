/** Room that every kind of thing takes on the ground, measured on the models and rounded up. */
import type { Decor, Plant, Spot } from "./decor.ts";
import type { House } from "./clubhouse.ts";
import type { Pier } from "./jetty.ts";
import { block, BRIDGE_RAMP, disc, slab, type Solid } from "./solids.ts";
import type { Bridge, Panel } from "./world.ts";

/** A round thing of size 1: radius and height. `deep` is how far it reaches down into the water. */
type Round = { r: number; to: number; deep?: number };
/** Extent forwards and to the left, seen along `turn`. */
type Long = { f: readonly [number, number]; l: readonly [number, number]; r: number; to: number; deep?: number };

/** Things on the bottom end below the surface. */
const UNDER = -0.05;
const DEEP = 9;

export const THINGS = {
  marker: { r: 0.18, to: 0.31 },
  sign: { f: [-1.12, 1.12], l: [-0.48, 0.52], r: 0.1, to: 2.1 },
  washer: { r: 0.49, to: 1.43 },
  bench: { f: [-1, 1], l: [-0.32, 0.54], r: 0.05, to: 1.16 },
  bin: { r: 0.39, to: 1.04 },
  post: { r: 0.3, to: 1.08 },
  rake: { f: [-0.92, 0.92], l: [-0.35, 0.35], r: 0.02, to: 0.16 },
  stake: { r: 0.09, to: 0.94 },
  lantern: { f: [-0.36, 0.81], l: [-0.34, 0.34], r: 0.2, to: 2.78 },
  stone0: { f: [-0.82, 1.22], l: [-0.94, 0.76], r: 0.3, to: 0.72 },
  stone1: { f: [-0.86, 0.62], l: [-0.56, 0.7], r: 0.2, to: 0.42 },
  crate0: { r: 0.41, to: 0.88 },
  crate1: { r: 0.51, to: 0.7 },
  crate2: { f: [-0.61, 0.98], l: [-1.31, 0.41], r: 0.05, to: 1.03 },
  slab: { f: [-1.43, 1.96], l: [-1.35, 1.21], r: 0.3, to: 0.56, deep: 1.5 },
  boat: { f: [-1.4, 1.52], l: [-0.68, 0.68], r: 0.2, to: 0.62, deep: 0.4 },
  sunken0: { f: [-1.36, 2.31], l: [-1.38, 1.4], r: 0.3, to: UNDER, deep: DEEP },
  sunken1: { f: [-0.4, 0.8], l: [-0.67, 0.39], r: 0.2, to: UNDER, deep: DEEP },
  sunken2: { f: [-0.17, 0.51], l: [-0.59, 0.66], r: 0.2, to: UNDER, deep: DEEP },
  sunken3: { r: 0.52, to: UNDER, deep: DEEP },
} satisfies Record<string, Round | Long>;
export type Thing = keyof typeof THINGS;

/** Plants of size 1: how far leaves and petals reach and how high. */
export const PLANTS: Record<Plant["kind"], Round> = {
  tuft: { r: 0.24, to: 0.42 },
  tall: { r: 0.34, to: 0.78 },
  flower: { r: 0.37, to: 0.48 },
  reed: { r: 0.42, to: 1.6 },
  lily: { r: 0.43, to: 0.25 },
  fern: { r: 0.46, to: 0.4 },
  shroom: { r: 0.29, to: 0.27 },
};
/** One clump of long grass. */
export const CLUMP: Round = { r: 0.48, to: 0.62 };

export function thingAt(kind: Thing, { x, y, turn, s }: Spot): Solid {
  const t: Round | Long = THINGS[kind];
  const from = -(t.deep ?? 0) * s;
  const to = t.to > 0 ? t.to * s : t.to;
  if ("f" in t) return slab(x, y, turn, [t.f[0] * s, t.f[1] * s], [t.l[0] * s, t.l[1] * s], t.r * s, to, from);
  return disc(x, y, t.r * s, to, from);
}
export const plantAt = (p: Pick<Plant, "kind" | "x" | "y" | "s">): Solid => disc(p.x, p.y, PLANTS[p.kind].r * p.s, PLANTS[p.kind].to * p.s);
export const clumpAt = (x: number, y: number, s: number): Solid => disc(x, y, CLUMP.r * s, CLUMP.to * s);

/** The board of the sign is painted on the long side of its model. */
export const signTurn = (s: Spot): Spot => ({ ...s, turn: s.turn + Math.PI / 2 });

/** Clubhouse with its terrace, parasols and flags. */
export const houseSolid = (h: House): Solid => slab(h.x, h.y, h.yaw, [-6.1, 9.6], [-11.45, 11.2], 0.5, 7.8);
/** Walls of a building from the map with the eaves that hang over them. */
export const buildingSolid = (b: { r: number[]; h: number }): Solid => block(b.r, 0.6, b.h + 4.5);

/** Half of the thickness and the height of fences, walls and hedges. */
export const FENCES = { fence: { half: 0.09, to: 1.12 }, wall: { half: 0.22, to: 1.2 }, hedge: { half: 0.5, to: 1.45 } } as const;
export const fenceSolid = ({ k, x, y, yaw, len, rise }: Pick<Panel, "k" | "x" | "y" | "yaw" | "len" | "rise">): Solid => {
  const { half, to } = FENCES[k];
  return slab(x, y, yaw, [-len / 2 - 0.05, len / 2 + 0.05], [-half, half], 0.04, to + Math.abs(rise) / 2, -Math.abs(rise) / 2);
};

const slope = (b: Bridge) => (b.flat ? 0 : BRIDGE_RAMP);
/** All of a bridge from one end to the other. */
export const bridgeSolid = (b: Bridge): Solid => {
  const [f, l] = [b.len / 2 + slope(b) + (b.road ? 0.35 : 0.1), b.w / 2 + (b.road ? 0.98 : 0.71)];
  return slab(b.x, b.y, b.yaw, [-f, f], [-l, l], 0.05, 1.4, -DEEP);
};
/** Its two railings, whoever crosses it goes between them. */
export const railings = (b: Bridge): Solid[] =>
  [1, -1].map((k) => {
    const [f, l0, l1] = [b.len / 2 + (b.road ? 0.33 : 0.02), b.w / 2 + (b.road ? 0.27 : 0.36), b.w / 2 + (b.road ? 0.95 : 0.71)];
    return slab(b.x, b.y, b.yaw, [-f, f], k > 0 ? [l0, l1] : [-l1, -l0], 0.02, 1.4);
  });
export const pierSolid = (p: Pier): Solid => slab(p.x, p.y, p.yaw, [-0.5, p.len + 0.1], [-p.w / 2 - 0.25, p.w / 2 + 0.25], 0.05, 0.8, -DEEP);
export const viaductSolid = (p: Pier): Solid => slab(p.x, p.y, p.yaw, [-0.15, p.len + 0.15], [-Math.max(1.1, p.w / 2) - 0.2, Math.max(1.1, p.w / 2) + 0.2], 0.05, 2, -DEEP);

/** Everything somebody has put up or that lies around, without plants, bridges and jetties. */
export function furniture(d: Decor): { kind: Thing; at: Spot }[] {
  const all = (kind: Thing, list: readonly Spot[]) => list.map((at) => ({ kind, at }));
  return [
    ...all("marker", d.teeMarkers), ...all("sign", d.sign ? [signTurn(d.sign)] : []), ...all("washer", d.washer ? [d.washer] : []),
    ...all("bench", d.benches), ...all("bin", d.bins), ...all("post", d.posts), ...all("rake", d.rakes),
    ...all("stake", [...d.stakes.out, ...d.stakes.wet]), ...all("lantern", d.lanterns),
    ...d.rocks.map((at) => ({ kind: `stone${at.kind}` as const, at })), ...d.crates.map((at) => ({ kind: `crate${at.kind}` as const, at })),
    ...all("slab", d.slabs), ...all("boat", d.boats),
  ];
}

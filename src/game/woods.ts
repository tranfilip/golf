/** Kinds of trees and how much room they take. Their models are in scene/treemodels.ts. */
import { hash2, noise2 } from "./geom.ts";
import { bridgeSolid, buildingSolid, houseSolid } from "./footprints.ts";
import { disc, Solids, type Solid } from "./solids.ts";
import { isOpen, Surf } from "./surface.ts";
import type { HoleWorld, Tree } from "./world.ts";

export type LookName = "spruce" | "fir" | "pine" | "round" | "oak" | "maple" | "cherry" | "poplar" | "willow" | "birch" | "olive" | "bush" | "blossom" | "gorse" | "burnt" | "palm";

/** For a tree of size 1: radius of the crown, height at which it begins, radius of everything below and height of the tip. */
export const TREE_SIZE: Record<LookName, { wide: number; base: number; trunk: number; top: number }> = {
  spruce: { wide: 2.47, base: 1.25, trunk: 0.57, top: 9.7 },
  fir: { wide: 2.22, base: 0.78, trunk: 0.5, top: 7.2 },
  pine: { wide: 2.52, base: 4.4, trunk: 0.54, top: 9 },
  round: { wide: 3.12, base: 3.1, trunk: 0.65, top: 8.5 },
  oak: { wide: 3.52, base: 2.5, trunk: 0.84, top: 8.1 },
  maple: { wide: 2.48, base: 3.5, trunk: 0.52, top: 7.8 },
  cherry: { wide: 2.72, base: 2.3, trunk: 0.62, top: 6.8 },
  poplar: { wide: 1.5, base: 2.6, trunk: 0.48, top: 10.5 },
  willow: { wide: 2.98, base: 1.3, trunk: 0.68, top: 7.3 },
  birch: { wide: 1.76, base: 3.6, trunk: 0.36, top: 8.6 },
  olive: { wide: 2.72, base: 1.7, trunk: 0.62, top: 5.9 },
  bush: { wide: 1.78, base: 0, trunk: 0, top: 1.7 },
  blossom: { wide: 1.62, base: 0, trunk: 0, top: 1.75 },
  gorse: { wide: 1.78, base: 0, trunk: 0, top: 1.75 },
  burnt: { wide: 1.72, base: 2.4, trunk: 0.5, top: 7.2 },
  palm: { wide: 2.95, base: 4.3, trunk: 0.72, top: 7.9 },
};

/** Ground up to this height belongs to the coast of a volcano, and only there its trees have come back. */
const COAST = 7.2;
/** So close to the crater, as shares of the way to the foot of the mountain, nothing grows any more. */
const BARREN = 0.42;
/** Whether the ground at a place is too hot for any tree. */
export function isBarren({ course }: HoleWorld, x: number, y: number): boolean {
  const peak = course.hills?.peak;
  return !!peak && Math.hypot(x - peak.x, y - peak.y) < peak.rim + (peak.foot - peak.rim) * BARREN;
}

/** The map knows spruce, broadleaf, birch and bush. The rest of the variety is ours. */
export function lookOf(world: HoleWorld, t: Pick<Tree, "x" | "y" | "kind">): LookName {
  const h = hash2(Math.round(t.x * 3), Math.round(t.y * 3), 71);
  const stand = noise2(t.x / 38, t.y / 38, 72);
  const { theme } = world.course;
  // Nothing that would have lost its leaves grows where it is always winter.
  if (theme === "winter") return t.kind === 3 ? "bush" : stand > 0.35 && h < 0.5 ? "pine" : h < 0.62 ? "spruce" : "fir";
  if (theme === "volcano") return t.kind === 3 ? "bush" : world.base(t.x, t.y) < COAST ? "palm" : "burnt";
  // Orchards in the sky: cherries in bloom, birches and pines that the wind has bent.
  if (theme === "sky") return t.kind === 3 ? (h < 0.5 ? "blossom" : "bush") : t.kind === 0 ? "pine" : t.kind === 2 ? "birch" : stand > 0 || h < 0.35 ? "cherry" : h < 0.7 ? "round" : "maple";
  if (theme === "maquis") return t.kind === 3 ? (h < 0.6 ? "bush" : "blossom") : t.kind === 0 ? "pine" : stand > 0.3 || h < 0.3 ? "olive" : "oak";
  if (theme === "links" || theme === "cliffs") return t.kind === 3 ? (h < 0.6 ? "gorse" : "bush") : t.kind === 0 ? "pine" : t.kind === 2 && theme === "links" ? "birch" : h < 0.5 ? "round" : "oak";
  if (t.kind === 0) return stand > 0.25 ? (h < 0.75 ? "pine" : "spruce") : h < 0.68 ? "spruce" : "fir";
  if (t.kind === 2) return "birch";
  if (t.kind === 3) return h < 0.36 ? "blossom" : "bush";
  if (world.inside(t.x, t.y) && world.waterDistance(t.x, t.y) < 8 && h < 0.5) return "willow";
  if (stand > 0.45 && h < 0.7) return "poplar";
  return h < 0.4 ? "round" : h < 0.74 ? "oak" : h < 0.84 ? "maple" : h < 0.94 && theme !== "vines" ? "cherry" : "poplar";
}

/** Crown and trunk of a tree. */
export function treeSolids(look: LookName, x: number, y: number, s: number): Solid[] {
  const { wide, base, trunk, top } = TREE_SIZE[look];
  const crown = disc(x, y, wide * s, top * s, base * s);
  return base ? [crown, disc(x, y, trunk * s, base * s)] : [crown];
}

/** Woods on the hills around, far beyond the playable part, on real land where the map has them. Only for the eye, but they keep off roads, houses and each other like all the others. */
export function horizon(world: HoleWorld): Tree[] {
  const out: Tree[] = [];
  // There is nothing but clouds.
  if (world.airy) return out;
  const [x0, y0, x1, y1] = world.view;
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const r0 = Math.min(x1 - x0, y1 - y0) / 2;
  const taken = new Solids();
  for (const t of world.trees) taken.add(...treeSolids(t.look, t.x, t.y, t.s));
  taken.add(...world.course.buildings.map(buildingSolid), ...world.bridges.map(bridgeSolid));
  if (world.house) taken.add(houseSolid(world.house));
  taken.add(...world.marks.flatMap((m) => m.solids));
  const { land } = world;
  const { horizon: share = 1 } = world.rules ?? {};
  // Real woods cover only a part of the country, so it takes more tries to fill them.
  for (let i = 0; i < (land ? 9000 : 2600) && out.length < 620 * share; i++) {
    const a = hash2(i, 1, 81) * 6.283;
    const r = r0 * 0.9 + hash2(i, 2, 81) ** 1.4 * 520;
    const [x, y] = [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    if ((land ? land.cover(x, y) !== 1 : noise2(x / 95, y / 95, 82) < 0.08) || world.lineDistance(x, y) < 150 || isBarren(world, x, y)) continue;
    const pick = hash2(i, 3, 81);
    // Where hardly any trees grow, they stand scattered over all the hills.
    if (hash2(i, 5, 81) > share) continue;
    const kind = noise2(x / 140, y / 140, 83) > 0 ? 0 : pick < 0.8 ? 1 : 2;
    const [look, s] = [lookOf(world, { x, y, kind }), 1 + hash2(i, 4, 81) * 0.7];
    const room = TREE_SIZE[look].wide * s + 0.3;
    if (!isOpen(world.exactSurface(x, y)) || world.playDistance(x, y, room) < room || world.firmDistance(x, y) < 2) continue;
    const parts = treeSolids(look, x, y, s);
    if (!parts.every((p) => taken.fits(p))) continue;
    taken.add(...parts);
    out.push({ x, y, z: world.height(x, y), kind, s, look });
  }
  return out;
}

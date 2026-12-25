/** Finds room for trees: none of them may touch another one, a wall or any ground that is played or driven on. */
import { bridgeSolid, buildingSolid, fenceSolid, houseSolid, pierSolid } from "./footprints.ts";
import { boxesTouch, ringBox } from "./geom.ts";
import { disc, Solids, type Solid } from "./solids.ts";
import { TREE_SIZE, treeSolids } from "./woods.ts";
import type { HoleWorld, Tree } from "./world.ts";

/** Between trunks and low crowns there is always enough room for somebody on foot. That is also why no place is ever fenced in. */
export const LANE = 1.35;
/** Whatever is higher than this, the cart drives below. */
export const HEADROOM = 2.45;
/** A tree is made smaller down to this share of its size, and never smaller than `SMALLEST`. Otherwise it goes. */
const SHARES = [1, 0.9, 0.8, 0.7, 0.6];
const SMALLEST = 0.5;
/** How far a tree may be moved to stay as large as it is. */
const MOVES = [1.2, 2.4, 3.6];
const WAYS = Array.from({ length: 8 }, (_, i) => [Math.cos(i * 0.7854), Math.sin(i * 0.7854)] as const);

/** Free space between a crown and the edge of everything that is not meant for trees. Along paths the cart needs a little more than its wheels. */
const EDGE = { path: 0.8, green: 1.6, tee: 1.6, bunker: 0.9, fairway: 0.3 } as const;

export class Planter {
  private readonly solids = new Solids();
  private readonly world: HoleWorld;

  /** @param clear places that have to stay empty */
  constructor(world: HoleWorld, clear: readonly Solid[] = []) {
    this.world = world;
    for (const b of world.course.buildings) if (boxesTouch(ringBox(b.r), world.view)) this.solids.add(buildingSolid(b));
    if (world.house) this.solids.add(houseSolid(world.house));
    this.solids.add(...world.marks.flatMap((m) => m.solids), ...world.fences.map(fenceSolid));
    this.solids.add(...world.bridges.map(bridgeSolid), ...(world.piers ?? []).map(pierSolid), ...clear);
  }

  /** How wide a crown can be here before it reaches over something it must not touch. */
  private room(x: number, y: number): number {
    const { world } = this;
    let r = world.pathDistance(x, y) - EDGE.path;
    for (const k of ["green", "tee", "bunker", "fairway"] as const) {
      if (r <= 0) return 0;
      r = Math.min(r, world.distanceTo(k, x, y) - EDGE[k]);
    }
    return r;
  }

  private fits(t: Tree, x: number, y: number, s: number): boolean {
    const { world, solids } = this;
    const { base, trunk } = TREE_SIZE[t.look];
    if (world.firmDistance(x, y) < (trunk || 0.8) * s + 0.25) return false;
    const inPlay = world.inside(x, y);
    return treeSolids(t.look, x, y, s).every((c) => solids.fits(c, 0) && (!inPlay || c.from > HEADROOM || (base * s > HEADROOM && c.from > 0) || this.passable(c)));
  }

  /** Whether somebody can still get by between this and its low neighbours. */
  private passable(n: Solid): boolean {
    for (const s of this.solids.around(n.x, n.y, n.reach + LANE)) {
      if (s.from > HEADROOM || s.core.length > 2) continue;
      if (Math.hypot(s.x - n.x, s.y - n.y) < s.r + n.r + LANE) return false;
    }
    return true;
  }

  /** The tree as it can stand here, maybe smaller or a few steps aside. Null when there is no room for it at all. */
  plant(t: Tree): Tree | null {
    let best: Tree | null = null;
    let value = 0;
    const attempt = (x: number, y: number, moved: number) => {
      const room = this.room(x, y);
      const { wide } = TREE_SIZE[t.look];
      for (const share of SHARES) {
        const s = t.s * share;
        const worth = share - moved * 0.09;
        if (s < SMALLEST || worth <= value) return;
        if (wide * s > room || !this.fits(t, x, y, s)) continue;
        value = worth;
        best = { ...t, x, y, s };
        return;
      }
    };
    attempt(t.x, t.y, 0);
    for (const d of MOVES) {
      if (value >= 1 - d * 0.09) break;
      for (const [c, s] of WAYS) attempt(t.x + c * d, t.y + s * d, d);
    }
    if (best) this.solids.add(...treeSolids(t.look, (best as Tree).x, (best as Tree).y, (best as Tree).s));
    return best;
  }

  /** All that find a place. Trees choose before bushes. */
  all(trees: readonly Tree[]): Tree[] {
    const order = [...trees.filter((t) => t.kind !== 3), ...trees.filter((t) => t.kind === 3)];
    return order.map((t) => this.plant(t)).filter((t) => t !== null);
  }
}

export const emptyCircle = (x: number, y: number, r: number): Solid => disc(x, y, r, 99);

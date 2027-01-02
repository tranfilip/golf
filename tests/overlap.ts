/**
 * Does anything on a hole stand in anything else? Looks at the finished hole from outside: every shape is compared with
 * the areas and paths of the map themselves, not with the lookups that were used to put the things down.
 */
import type { Landmark } from "../src/game/course/types.ts";
import type { Decor } from "../src/game/decor.ts";
import { bridgeSolid, buildingSolid, clumpAt, furniture, houseSolid, pierSolid, plantAt, thingAt, viaductSolid } from "../src/game/footprints.ts";
import { boxesTouch, dist, distToSegment, inArea, ringBox, type Box, type Vec2 } from "../src/game/geom.ts";
import { landmarkSolids } from "../src/game/landmarks.ts";
import { gapBetween, passes, Solids, type Solid } from "../src/game/solids.ts";
import { treeSolids } from "../src/game/woods.ts";
import type { HoleWorld, Tree } from "../src/game/world.ts";

const PLAYED = ["path", "tee", "fairway", "green", "bunker"] as const;
type Item = { name: string; solid: Solid; /** Parts of one and the same thing may touch. */ of: number };

/** Every single thing on a hole with the room it takes. */
export function everything(world: HoleWorld, decor: Decor): Item[] {
  const items: Item[] = [];
  let of = 0;
  const put = (name: string, ...solids: Solid[]) => {
    of++;
    for (const solid of solids) items.push({ name, solid, of });
  };
  const tree = (t: Tree) => put(t.look, ...treeSolids(t.look, t.x, t.y, t.s));
  world.trees.forEach(tree);
  world.far.forEach(tree);
  // Two buildings of the map may share a wall, they count as one.
  put("building", ...world.course.buildings.filter((b) => boxesTouch(ringBox(b.r), world.view)).map(buildingSolid));
  if (world.house) put("clubhouse", houseSolid(world.house));
  // The walls of a castle and of a gorge and rows of vines are built from pieces that touch each other. Blocks of basalt that lie about are not.
  const built = ({ k, l, w }: Landmark) => k === "wall" || k === "tower" || k === "gate" || k === "vines" || (k === "basalt" && l > 2 * w);
  put("landmark", ...world.marks.filter((m) => built(m.at)).flatMap((m) => landmarkSolids(m.at)));
  for (const { at } of world.marks) if (!built(at)) put(at.k, ...landmarkSolids(at));
  for (const b of world.bridges) put("bridge", bridgeSolid(b));
  for (const p of world.piers) put("jetty", pierSolid(p));
  put("viaduct", ...decor.viaducts.map(viaductSolid));
  for (const { kind, at } of furniture(decor)) put(kind, thingAt(kind, at));
  for (const s of decor.sunken) put(`sunken${s.kind}`, thingAt(`sunken${s.kind}`, s));
  for (const p of decor.plants) put(p.kind, plantAt(p));
  for (let i = 0; i < decor.tufts.length; i += 5) put("grass", clumpAt(decor.tufts[i], decor.tufts[i + 1], decor.tufts[i + 2]));
  return items;
}

const at = ({ name, solid }: Item) => `${name} at ${solid.x.toFixed(1)}, ${solid.y.toFixed(1)}`;

/** Two things in one place. */
export function collisions(items: Item[]): string[] {
  const found: string[] = [];
  const all = new Solids(3);
  const owner = new Map<Solid, Item>();
  for (const item of items) {
    const { solid } = item;
    for (const s of all.around(solid.x, solid.y, solid.reach)) {
      const other = owner.get(s)!;
      if (other.of === item.of || passes(s, solid) || dist([s.x, s.y], [solid.x, solid.y]) > s.reach + solid.reach) continue;
      const gap = gapBetween(s, solid);
      // Numbers of some lists are kept with less precision, that is not worth a word.
      if (gap < -0.002) found.push(`${at(item)} and ${at(other)} by ${(-gap).toFixed(2)} m`);
    }
    all.add(solid);
    owner.set(solid, item);
  }
  return found;
}

/** Points all over a thing, 25 cm apart at its outline. */
function cover({ x, y, core, r }: Solid): Vec2[] {
  const out: Vec2[] = [[x, y]];
  const ring = (px: number, py: number) => {
    const n = Math.max(6, Math.ceil((r * 6.283) / 0.25));
    for (let i = 0; i < n; i++) out.push([px + Math.cos((i / n) * 6.283) * r, py + Math.sin((i / n) * 6.283) * r]);
  };
  if (core.length === 2) ring(x, y);
  for (let i = 0, j = core.length - 2; core.length > 2 && i < core.length; j = i, i += 2) {
    ring(core[i], core[i + 1]);
    const [dx, dy] = [core[i] - core[j], core[i + 1] - core[j + 1]];
    const l = Math.hypot(dx, dy) || 1;
    for (let d = 0; d < l; d += 0.25)
      for (const k of [r, -r]) out.push([core[j] + (dx * d - dy * k) / l, core[j + 1] + (dy * d + dx * k) / l]);
  }
  return out;
}

const SQUARE = 24;
/** The stretches of all paths, sorted into squares of the map. A path is long, but what stands next to it only needs the few metres there. */
function stretches(world: HoleWorld): (box: Box) => Map<number, number[]> {
  const squares = new Map<string, [path: number, at: number][]>();
  world.paths.forEach(({ line: { p, w } }, path) => {
    for (let i = 2; i < p.length; i += 2) {
      const [x0, x1] = [Math.min(p[i - 2], p[i]) - w / 2, Math.max(p[i - 2], p[i]) + w / 2].map((v) => Math.floor(v / SQUARE));
      const [y0, y1] = [Math.min(p[i - 1], p[i + 1]) - w / 2, Math.max(p[i - 1], p[i + 1]) + w / 2].map((v) => Math.floor(v / SQUARE));
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++) {
          const key = `${x} ${y}`;
          if (!squares.has(key)) squares.set(key, []);
          squares.get(key)!.push([path, i]);
        }
    }
  });
  return (box) => {
    const found = new Map<number, number[]>();
    const [x0, y0, x1, y1] = box.map((v) => Math.floor(v / SQUARE));
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (const [path, at] of squares.get(`${x} ${y}`) ?? []) {
          const list = found.get(path);
          if (!list) found.set(path, [at]);
          else if (!list.includes(at)) list.push(at);
        }
    return found;
  };
}

/** Things that reach into a path, a tee, a fairway, a green or a bunker. Only the markers belong on their tee. */
export function trespassers(world: HoleWorld, items: Item[]): string[] {
  const found: string[] = [];
  const areas = world.shapes.filter((s) => (PLAYED as readonly string[]).includes(s.area.k));
  const tees = areas.filter((s) => s.area.k === "tee");
  const pathsIn = stretches(world);
  const onPath = (x: number, y: number, path: number, parts: number[], more = 0) => {
    const { p, w } = world.paths[path].line;
    return parts.some((i) => distToSegment(x, y, p[i - 2], p[i - 1], p[i], p[i + 1]) < w / 2 + more);
  };
  for (const item of items) {
    const { solid, name } = item;
    // Bridges carry a path, railways and houses are where the map has them.
    if (name === "bridge" || name === "viaduct" || name === "building") continue;
    // The cart drives through under the arch of a gate.
    if (solid.from > 3) continue;
    const box = [solid.x - solid.reach, solid.y - solid.reach, solid.x + solid.reach, solid.y + solid.reach] as Box;
    const onTee = name === "marker" && tees.some((s) => inArea(solid.x, solid.y, s.area.r));
    const near = areas.filter((s) => boxesTouch(s.box, box) && !(name === "marker" && (onTee || s.area.k === "tee")));
    const paths = [...pathsIn(box)].filter(([path, parts]) => onPath(solid.x, solid.y, path, parts, solid.reach));
    if (!near.length && !paths.length) continue;
    const points = cover(solid);
    for (const s of near) if (points.some(([x, y]) => inArea(x, y, s.area.r))) found.push(`${at(item)} on a ${s.area.k}`);
    for (const [path, parts] of paths) if (points.some(([x, y]) => onPath(x, y, path, parts))) found.push(`${at(item)} on a path`);
  }
  return found;
}

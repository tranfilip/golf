/**
 * Low-poly ground of one hole. Points are laid along the edges of greens, bunkers,
 * fairways and water first, the gaps are filled with a jittered grid that gets
 * coarser with the distance, and a Delaunay triangulation joins them. Every
 * corner then takes the colour of the ground around it, so that one tone runs softly into the next.
 *
 * Mown grass, sand and banks are drawn by the shader, with all their stripes and grains, from maps of distances to their
 * edges, so their outlines and rims stay smooth however coarse the triangles are.
 * Under water the ground goes on as a bed that can be seen through the surface. The water reaches a little way up the
 * land: where exactly it ends is decided by the shader, pixel by pixel, so no bank ever shows the edges of the triangles.
 *
 * The result is already in the Three.js frame: x east, y up, z south.
 */
import Delaunator from "delaunator";
import { clamp, distToPath, distToSegment, hash2, inArea, inRing, lerp, noise2, resample, ringArea, ringBox, ringCentroid, rng, roundCorners, smoothstep, type Box, type Vec2 } from "./geom.ts";
import type { Area, AreaKind, Theme } from "./course/types.ts";
import { capOf, curveOf, FRAY, MARGIN, sections, UNEVEN, type Section, type ShoreMap } from "./edges.ts";
import { reliefOf } from "./land.ts";
import { tonesOf, type Tone } from "./look.ts";
import { C, mix, rgb, shade, type RGB } from "./palette.ts";
import { CUP_RADIUS } from "./physics.ts";
import { Surf, type SurfId } from "./surface.ts";
import { CLIFF, type HoleWorld } from "./world.ts";

/** Triangles that share their corners, with normals that run smoothly from one to the next. */
export type SoftMesh = { position: Float32Array; normal: Float32Array; color: Float32Array; index: Uint32Array };
/** All that takes long to work out, in plain arrays. It can be prepared elsewhere, see `terrainOf`. */
export type TerrainData = {
  /**
   * `tint` holds two numbers for each corner: how light the ground is, and how it lies in the land, from -1 in a hollow to 0.5 on a crest.
   * `lane` is how many metres to the left of the line of the hole it lies, the stripes of the mower run along that line.
   */
  land: SoftMesh & { tint: Float32Array; lane: Float32Array };
  /** Bottom of ponds, rivers and brooks. */
  bed: SoftMesh;
  /** `wet` holds two numbers for each corner: 0 at the bank to 1 on open water, where waves move it, -1 on land, and the depth in metres. Faces of the land next to it are part of it too. */
  water: SoftMesh & { wet: Float32Array };
  /** Distance to the bank on a one metre grid, for the foam and the beach. */
  shore: ShoreMap;
  /** Distances to the edges of fairways, greens, bunkers and tees on the same grid. */
  turf: Uint8Array;
  /** `edge` holds two numbers for each corner: metres to the edge of the strip and how uneven that edge is. */
  ribbons: SoftMesh & { edge: Float32Array };
  /** What islands in the air look like from below. Every face has corners of its own. */
  under?: SoftMesh;
  facets: Facets;
};
export type Terrain = TerrainData & {
  /** Height of the drawn facets, which differ slightly from the smooth ground. */
  heightAt(x: number, y: number): number;
  /** Same with the strips of paths on top, that is where a ball lies. */
  topAt(x: number, y: number): number;
  /** Where feet and wheels stand: on the ground, on a path, on the deck of a bridge or on the bottom of the shallows. */
  floorAt(x: number, y: number): number;
  /** Ground under the water, elsewhere the ground itself. */
  bedAt(x: number, y: number): number;
};
/**
 * Corners and triangles of the ground, and which of them touch each square of a grid.
 * `start` tells for every square where its part of `ids` begins.
 */
export type Facets = {
  xy: Float64Array; tri: Uint32Array; z: Float32Array; depth: Float32Array;
  x: number; y: number; w: number; h: number; start: Int32Array; ids: Int32Array;
};

/** What lies under the mown grass and the sand, which the shader paints on top. */
function paints(theme: Theme | undefined) {
  const t = tonesOf(theme);
  const row = (...keys: Tone[]) => keys.map((k) => rgb(t[k]));
  const special: Partial<Record<SurfId, RGB[]>> = { [Surf.Forest]: row("forest", "forest2"), [Surf.Wetland]: row("wetland"), [Surf.Field]: row("field") };
  return {
    special, grass: row("rough", "rough2", "rough3"), outer: row("outer", "outer2"), hill: row("hill", "hill2"),
    sand: row("beach", "sand", "sand2"), rock: row("cliff", "cliff2", "cliff3"), ash: row("soil", "soilDark", "soilLight"), burnt: rgb("#7d4331"),
    /** Bottom of the water: sand near the bank, then slabs of stone and dark weed. */
    bed: row("bed", "bed2", "bed3"),
    ribbon: { path: rgb(t.path), road: rgb(t.road), rail: rgb(t.rail), stream: rgb(t.water) },
    edge: { path: rgb(t.pathEdge), road: rgb(t.roadEdge), rail: rgb(t.rail), stream: rgb(t.water) },
  };
}
const MOWN: ReadonlySet<SurfId> = new Set([Surf.Semi, Surf.Fairway, Surf.Fringe, Surf.Green, Surf.Tee, Surf.Bunker]);
const STEEL = rgb(C.metalDark);
/** Height of the woods on the hills around a real course, in metres. */
const CANOPY = 9;
/** Corners of the hole that is really cut out of the green. The cup in it has as many. */
export const CUP_CORNERS = 32;

/** Points with a minimum distance that depends on where they are. A point far away keeps a wide gap, for that it looks into the wide cells. */
class PointSet {
  readonly xy: number[] = [];
  private readonly grids = [{ cell: 4, lists: new Map<number, number[]>() }, { cell: 64, lists: new Map<number, number[]>() }];

  private key(cx: number, cy: number) {
    return (cx + 32768) * 65536 + cy + 32768;
  }

  add(x: number, y: number, gap: number): boolean {
    const { cell, lists } = this.grids[gap > 40 ? 1 : 0];
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    const n = Math.ceil(gap / cell);
    const g2 = gap * gap;
    for (let i = cx - n; i <= cx + n; i++)
      for (let j = cy - n; j <= cy + n; j++) {
        const list = lists.get(this.key(i, j));
        if (!list) continue;
        for (const k of list) if ((this.xy[k] - x) ** 2 + (this.xy[k + 1] - y) ** 2 < g2) return false;
      }
    for (const grid of this.grids) {
      const k = this.key(Math.floor(x / grid.cell), Math.floor(y / grid.cell));
      const list = grid.lists.get(k);
      if (list) list.push(this.xy.length);
      else grid.lists.set(k, [this.xy.length]);
    }
    this.xy.push(x, y);
    return true;
  }
}

function layPoints(world: HoleWorld): number[] {
  const pts = new PointSet();
  const [x0, y0, x1, y1] = world.view;
  const inView = (x: number, y: number) => x > x0 && x < x1 && y > y0 && y < y1;
  const detail = (x: number, y: number) => 1 + smoothstep((world.lineDistance(x, y) - 60) / 120) * 3;

  /** Points `offset` metres outside (or inside, when negative) of an outline. */
  const contour = (k: AreaKind, step: number, offset: number, only: (a: Area) => boolean = () => true) => {
    for (const s of world.shapes) {
      if (s.area.k !== k || !only(s.area)) continue;
      s.area.r.forEach((ring, index) => {
        const p = resample(ring, step, true);
        let area = 0;
        for (let i = 0, j = p.length - 1; i < p.length; j = i++) area += p[j][0] * p[i][1] - p[i][0] * p[j][1];
        const out = (area > 0 ? 1 : -1) * (index === 0 ? 1 : -1);
        p.forEach((q, i) => {
          if (!inView(q[0], q[1])) return;
          const a = p[(i + p.length - 1) % p.length];
          const b = p[(i + 1) % p.length];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const x = q[0] + ((b[1] - a[1]) / len) * offset * out;
          const y = q[1] - ((b[0] - a[0]) / len) * offset * out;
          if (offset !== 0 && distToPath(x, y, ring, true) < Math.abs(offset) * 0.8) return;
          const f = detail(q[0], q[1]);
          if (f > 1.6 && i % Math.round(f) !== 0) return;
          pts.add(x, y, step * 0.6 * f);
        });
      });
    }
  };

  // The cup comes first: its middle, its edge, and two rings that keep long thin faces away from it.
  const [px, py] = world.hole.pin;
  pts.add(px, py, 0.01);
  for (const [r, n] of [[CUP_RADIUS, CUP_CORNERS], [0.42, 16], [1.2, 12]])
    for (let i = 0; i < n; i++) pts.add(px + Math.cos((i / n) * 6.2832) * r, py + Math.sin((i / n) * 6.2832) * r, 0.01);
  contour("green", 2.2, 0);
  contour("green", 2.6, 1.6);
  contour("bunker", 1.8, 0);
  contour("bunker", 2.2, -1.1);
  contour("water", 3.2, 0);
  // The bed of the water. Below an island in the air there is none.
  contour("water", 3.4, -1.4, (a) => !world.airy || a.z === undefined);
  contour("water", 4.5, 2.4);
  if (world.ledge) {
    // The foot of the cliffs, half of their height and their upper edge.
    const steep = (a: Area) => a.z !== undefined;
    contour("sand", 3.6, 0, steep);
    contour("sand", 4.5, 2.4, steep);
    contour("sand", 5, CLIFF, steep);
    contour("water", 5, CLIFF, steep);
  }
  contour("sand", 6, 0);
  for (const s of world.streams)
    resample(s.line.p, 1.7, false).forEach((q, i, all) => {
      if (!inView(q[0], q[1])) return;
      const f = detail(q[0], q[1]);
      if (f > 1.5 && i % 2 === 1) return;
      const a = all[Math.max(0, i - 1)];
      const b = all[Math.min(all.length - 1, i + 1)];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / len;
      const ny = (b[0] - a[0]) / len;
      for (const o of [s.line.w / 2, -s.line.w / 2, 0]) pts.add(q[0] + nx * o, q[1] + ny * o, 1);
    });
  contour("tee", 2.5, 0);
  contour("tee", 3, 1.4);
  contour("fairway", 3.6, 0);
  contour("fairway", 4.6, 3);
  contour("wetland", 7, 0);
  contour("forest", 8, 0);
  contour("scrub", 8, 0);
  contour("field", 12, 0);
  for (const r of world.outline)
    for (const [x, y] of resample(r, 9, true)) if (inView(x, y) && world.lineDistance(x, y) < 130) pts.add(x, y, 5);

  // Fill the rest.
  const rand = rng(77);
  const fill = (step: number, use: (x: number, y: number) => boolean, box = world.view) => {
    for (let x = box[0]; x < box[2]; x += step)
      for (let y = box[1]; y < box[3]; y += step) {
        const px = x + rand() * step;
        const py = y + rand() * step;
        if (use(px, py) && !(world.airy && step < 27 && world.seaDistance(px, py) < 0)) pts.add(px, py, step * 0.62);
      }
  };
  const own = world.green;
  for (const s of world.shapes) {
    const near = s === own || world.lineDistance(s.cx, s.cy) < 70;
    if (s.area.k === "green") fill(near ? 2.8 : 5, (x, y) => inArea(x, y, s.area.r), s.box);
    if (s.area.k === "bunker" && near) fill(2.8, (x, y) => inArea(x, y, s.area.r), s.box);
    // The bottom of the water shows, so it gets some shape as well.
    if (s.area.k === "water") fill(4.6, (x, y) => inView(x, y) && world.lineDistance(x, y) < 75 && inArea(x, y, s.area.r), overlap(s.box, world.box));
    if (s.area.k === "fairway" && near)
      fill(6.5, (x, y) => inView(x, y) && inArea(x, y, s.area.r) && world.lineDistance(x, y) < 90, s.box);
  }
  fill(8, (x, y) => world.lineDistance(x, y) < 50, world.box);
  fill(13, (x, y) => world.lineDistance(x, y) < 105);
  fill(27, (x, y) => world.lineDistance(x, y) < 200);
  fill(48, () => true);

  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const r0 = Math.hypot(x1 - x0, y1 - y0) / 2;
  if (world.course.land) {
    layCountry(world, pts, cx, cy, r0);
    return pts.xy;
  }
  if (world.airy) {
    layIslands(world, pts);
    return pts.xy;
  }
  // Two wide rings of hills behind everything.
  for (const [r, n] of [[r0 + 110, 30], [r0 + 300, 26], [r0 + 520, 24], [r0 + 1300, 18]] as const)
    for (let i = 0; i < n; i++) {
      const a = ((i + rand() * 0.6) / n) * Math.PI * 2;
      pts.add(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 20);
    }
  // A mountain has to keep its shape and its crater, wherever it is seen from.
  const peak = world.course.hills?.peak;
  if (peak)
    for (const [r, n] of [[0, 1], [peak.rim * 0.5, 14], [peak.rim * 0.92, 30], [peak.rim * 1.25, 36], [peak.rim * 1.6, 40], [peak.rim * 2, 36], [peak.rim * 2.6, 34], [peak.foot * 0.75, 30], [peak.foot, 30], [peak.foot * 1.3, 28]] as const)
      for (let i = 0; i < n; i++) {
        const a = ((i + (r % 2 ? 0.5 : 0)) / n) * Math.PI * 2;
        const [x, y] = [peak.x + Math.cos(a) * r, peak.y + Math.sin(a) * r];
        if (!inView(x, y) && !seasOf(world).some((s) => inArea(x, y, s.r))) pts.add(x, y, 8);
      }
  // The coast goes on out there, and the sea reaches further than all the hills.
  for (const { r } of seasOf(world)) {
    for (const ring of r)
      for (const [i, q] of resample(ring, 24, true).entries()) {
        const far = Math.hypot(q[0] - cx, q[1] - cy) - r0;
        if (inView(q[0], q[1]) || far > 1200 || (far > 400 && i % 3)) continue;
        pts.add(q[0], q[1], 15);
        if (world.ledge)
          for (let k = 0; k < 8; k++) {
            const [x, y] = [q[0] + Math.cos(k * 0.785) * (CLIFF + 2), q[1] + Math.sin(k * 0.785) * (CLIFF + 2)];
            if (!inArea(x, y, r) && distToPath(x, y, ring, true) > CLIFF && pts.add(x, y, 15)) break;
          }
      }
    for (let i = 0; i < 24; i++) {
      const [x, y] = [cx + Math.cos(i * 0.2618) * (r0 + 2200), cy + Math.sin(i * 0.2618) * (r0 + 2200)];
      if (inArea(x, y, r)) pts.add(x, y, 20);
    }
  }
  return pts.xy;
}

/** The other islands of a course in the air, where they reach out of the picture around the hole. */
function layIslands(world: HoleWorld, pts: PointSet): void {
  const out = (x: number, y: number) => !inBox([x, y], world.view);
  for (const { r } of seasOf(world))
    for (const ring of r.slice(1)) {
      for (const [x, y] of resample(ring, 9, true)) if (out(x, y)) pts.add(x, y, 5);
      const b = ringBox(ring);
      for (let x = b[0]; x < b[2]; x += 22) for (let y = b[1]; y < b[3]; y += 22) if (out(x, y) && inRing(x, y, ring) && distToPath(x, y, ring, true) > 7) pts.add(x, y, 12);
    }
}

/** Metres from the edge of the hole in which the points of the country are still close to each other, and how the gaps grow behind that. */
const WIDE = { gap: 46, grow: 0.115 };
/**
 * The real country around a hole up to where its map ends: rings of points with gaps that grow with the distance. In each
 * field between two rings stands the one point that differs the most from the ground around it, so that ridges and valleys
 * survive although there are few points.
 */
function layCountry(world: HoleWorld, pts: PointSet, cx: number, cy: number, r0: number): void {
  const land = reliefOf(world.course.land!);
  const end = land.reach - Math.hypot(cx, cy) - 60;
  const gapAt = (r: number) => Math.max(WIDE.gap, r * WIDE.grow);
  // The banks first. Above a cliff the upper edge follows a few steps behind.
  for (const water of watersOf(world))
    for (const ring of water.r) {
      let last = -Infinity;
      let along = 0;
      let before: Vec2 | null = null;
      for (const q of resample(ring, 24, true)) {
        along += before ? Math.hypot(q[0] - before[0], q[1] - before[1]) : 0;
        before = q;
        const far = Math.hypot(q[0] - cx, q[1] - cy);
        if (inBox(q, world.view) || far > end) continue;
        const step = far < r0 + 400 ? 24 : gapAt(far) * 0.5;
        if (along - last < step - 1) continue;
        last = along;
        pts.add(q[0], q[1], step * 0.6);
        const back = Math.max(CLIFF + 2, step * 0.25);
        const high = levelOf(water, ...q) + 5;
        for (let k = 0; k < 8; k++) {
          const p: Vec2 = [q[0] + Math.cos(k * 0.785) * back, q[1] + Math.sin(k * 0.785) * back];
          if (land.height(...p) <= high || inArea(p[0], p[1], water.r) || distToPath(p[0], p[1], ring, true) <= back * 0.7) continue;
          pts.add(p[0], p[1], back * 0.8);
          break;
        }
      }
    }
  for (let r = r0 + 40; r < end; ) {
    const gap = gapAt(r);
    const n = Math.round((2 * Math.PI * r) / gap);
    for (let i = 0; i < n; i++) {
      const spots = Array.from({ length: 9 }, (_, k): Vec2 => {
        const a = ((i + 0.5 + ((k % 3) - 1) * 0.29) / n) * 2 * Math.PI;
        const d = r + gap * (0.5 + (Math.floor(k / 3) - 1) * 0.29);
        return [cx + Math.cos(a) * d, cy + Math.sin(a) * d];
      });
      const heights = spots.map(([x, y]) => land.height(x, y));
      const mean = heights.reduce((s, v) => s + v, 0) / 9;
      let best = 4;
      // Level ground gets its point anywhere, or the rings would show.
      heights.forEach((h, k) => Math.abs(h - mean) + hash2(k, i, 78) * gap * 0.012 > Math.abs(heights[best] - mean) + hash2(best, i, 78) * gap * 0.012 && (best = k));
      pts.add(...spots[best], gap * 0.45);
    }
    r += gap;
  }
  // The last ring is even, the map ends there.
  for (let i = 0; i < 64; i++) pts.add(cx + Math.cos((i / 64) * 2 * Math.PI) * end, cy + Math.sin((i / 64) * 2 * Math.PI) * end, 100);
}
const inBox = ([x, y]: Vec2, b: Box) => x > b[0] && x < b[2] && y > b[1] && y < b[3];

const overlap = (a: Box, b: Box): Box => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
/** The sea next to a hole, with everything that reaches further than the map. */
const seasOf = (world: HoleWorld): Area[] => world.shapes.filter((s) => s.area.k === "water" && s.area.z !== undefined).map((s) => s.area);

/** Water of the map that can be seen from far away, also where a hole does not reach. */
const watersOf = (world: HoleWorld): Area[] =>
  world.course.areas.filter((a) => a.k === "water" && (a.z !== undefined || Math.abs(ringArea(a.r[0])) > 500));
const levelOf = (a: Area, x: number, y: number): number => {
  if (!a.lie) return a.z ?? 0;
  const [cx, cy] = a.c ?? ringCentroid(a.r[0]);
  return a.lie[0] + (x - cx) * a.lie[1] + (y - cy) * a.lie[2];
};

/** No face may reach over a neck of water or across a bend of its bank: such edges get a corner in the middle. */
function splitAtBanks(world: HoleWorld, xy: number[]): Uint32Array {
  const away: number[] = [];
  for (let round = 0; ; round++) {
    const tri = new Delaunator(Float64Array.from(xy)).triangles;
    if (round === 3) return tri;
    for (let i = away.length; i < xy.length / 2; i++) away.push(world.lineDistance(xy[2 * i], xy[2 * i + 1]) < 230 ? Math.abs(world.waterDistance(xy[2 * i], xy[2 * i + 1])) : 99);
    const before = xy.length;
    for (let t = 0; t < tri.length; t++) {
      const [a, b] = [tri[t], tri[t % 3 === 2 ? t - 2 : t + 1]];
      // Every edge belongs to two faces that run along it in opposite directions.
      if (a > b || away[a] > 0.3 || away[b] > 0.3) continue;
      const [dx, dy] = [xy[2 * b] - xy[2 * a], xy[2 * b + 1] - xy[2 * a + 1]];
      if (dx * dx + dy * dy < 4) continue;
      const [x, y] = [xy[2 * a] + dx / 2, xy[2 * a + 1] + dy / 2];
      if (Math.abs(world.waterDistance(x, y)) > 0.6) xy.push(x, y);
    }
    if (xy.length === before) return tri;
  }
}

/** How far a face of real land may lie off the true height in its middle: next to the line of the hole, and `far` metres away from it. */
const EXACT = { near: 0.09, edge: 1.1, from: 40, far: 230 };
/** The gaps between the points are too wide for the bumps and banks of real land. Faces that lie too far off get one more point. */
function followLand(world: HoleWorld, xy: number[]): Uint32Array {
  const z: number[] = [];
  const [x0, y0, x1, y1] = world.view;
  for (let round = 0; ; round++) {
    const tri = splitAtBanks(world, xy);
    if (round === 4) return tri;
    for (let i = z.length; i < xy.length / 2; i++) z.push(world.height(xy[2 * i], xy[2 * i + 1]));
    const before = xy.length;
    for (let t = 0; t < tri.length; t += 3) {
      const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]];
      const [x, y] = [(xy[2 * a] + xy[2 * b] + xy[2 * c]) / 3, (xy[2 * a + 1] + xy[2 * b + 1] + xy[2 * c + 1]) / 3];
      if (x < x0 || y < y0 || x > x1 || y > y1) continue;
      const size = Math.abs((xy[2 * b] - xy[2 * a]) * (xy[2 * c + 1] - xy[2 * a + 1]) - (xy[2 * c] - xy[2 * a]) * (xy[2 * b + 1] - xy[2 * a + 1]));
      if (size < 5) continue;
      const off = Math.abs(world.height(x, y) - (z[a] + z[b] + z[c]) / 3);
      if (off < EXACT.near || off < EXACT.near + (EXACT.edge - EXACT.near) * smoothstep((world.lineDistance(x, y) - EXACT.from) / (EXACT.far - EXACT.from))) continue;
      // The banks of water and the edges of cliffs have points of their own.
      const wet = world.waterDistance(x, y);
      if (wet > -0.7 && wet < (world.ledge ? CLIFF + 1 : 0.5)) continue;
      xy.push(x, y);
    }
    if (xy.length === before) return tri;
  }
}

/** Collects triangles between points of the ground and what their corners look like. */
class Layer {
  readonly index: number[] = [];
  private readonly color: Float32Array;
  private readonly extra: Float32Array;
  private readonly share: Float32Array;

  constructor(private readonly n: number) {
    this.color = new Float32Array(n * 3);
    this.extra = new Float32Array(n * 2);
    this.share = new Float32Array(n);
  }

  /** Larger faces have more of a say in the colour of a corner. */
  add(corners: readonly [number, number, number], area: number, c: RGB, e0 = 0, e1 = 0): void {
    for (const v of corners) {
      this.index.push(v);
      this.share[v] += area;
      for (let k = 0; k < 3; k++) this.color[v * 3 + k] += c[k] * area;
      this.extra[v * 2] += e0 * area;
      this.extra[v * 2 + 1] += e1 * area;
    }
  }

  /** Mesh of the corners that are in use. `extra` are the means of what the faces have brought, or two numbers for each corner. */
  mesh(xy: ArrayLike<number>, height: ArrayLike<number>, own?: (v: number) => readonly [number, number]): SoftMesh & { extra: Float32Array; used: number[] } {
    const place = new Int32Array(this.n).fill(-1);
    const used: number[] = [];
    const index = Uint32Array.from(this.index, (v) => {
      if (place[v] < 0) place[v] = used.push(v) - 1;
      return place[v];
    });
    const position = new Float32Array(used.length * 3);
    const color = new Float32Array(used.length * 3);
    const extra = new Float32Array(used.length * 2);
    used.forEach((v, i) => {
      position.set([xy[2 * v], height[v], -xy[2 * v + 1]], i * 3);
      const s = this.share[v] || 1;
      color.set([this.color[v * 3] / s, this.color[v * 3 + 1] / s, this.color[v * 3 + 2] / s], i * 3);
      extra.set(own?.(v) ?? [this.extra[v * 2] / s, this.extra[v * 2 + 1] / s], i * 2);
    });
    return { position, normal: normals(position, index), color, index, extra, used };
  }
}

/** Light runs over the bank from one mesh to the other: corners that both of them have get the mean of all the faces around them. */
function joined(n: number, ...meshes: (SoftMesh & { used: number[] })[]): void {
  const sum = new Float32Array(n * 3);
  const uses = new Uint8Array(n);
  for (const { used, position, index } of meshes) {
    const own = slopes(position, index);
    used.forEach((v, i) => {
      uses[v]++;
      for (let k = 0; k < 3; k++) sum[v * 3 + k] += own[i * 3 + k];
    });
  }
  for (const { used, normal } of meshes)
    used.forEach((v, i) => {
      if (uses[v] < 2) return;
      const l = Math.hypot(sum[v * 3], sum[v * 3 + 1], sum[v * 3 + 2]) || 1;
      for (let k = 0; k < 3; k++) normal[i * 3 + k] = sum[v * 3 + k] / l;
    });
}

/** For each corner the way up from all faces around it, larger ones have more of a say. */
function slopes(position: Float32Array, index: Uint32Array): Float32Array {
  const out = new Float32Array(position.length);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const [ux, uy, uz] = [position[b] - position[a], position[b + 1] - position[a + 1], position[b + 2] - position[a + 2]];
    const [vx, vy, vz] = [position[c] - position[a], position[c + 1] - position[a + 1], position[c + 2] - position[a + 2]];
    let [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (y < 0) [x, y, z] = [-x, -y, -z];
    for (const o of [a, b, c]) {
      out[o] += x;
      out[o + 1] += y;
      out[o + 2] += z;
    }
  }
  return out;
}

/** One normal for each corner, the mean of the faces around it. They always point up. */
function normals(position: Float32Array, index: Uint32Array): Float32Array {
  const out = slopes(position, index);
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.sqrt(out[i] ** 2 + out[i + 1] ** 2 + out[i + 2] ** 2);
    if (l > 0) for (let k = 0; k < 3; k++) out[i + k] /= l;
    else out[i + 1] = 1;
  }
  return out;
}

/** Tone `t` of a row, 0 for the first and 1 for the last one, with everything between them. */
const toneAt = (tones: readonly RGB[], t: number): RGB => {
  const at = Math.max(0, Math.min(1, t)) * (tones.length - 1);
  const i = Math.min(tones.length - 1, Math.floor(at));
  return i === tones.length - 1 ? tones[i] : mix(tones[i], tones[i + 1], at - i);
};

export const buildTerrain = (world: HoleWorld): Terrain => terrainOf(world, planTerrain(world));

/**
 * How each corner lies in the land around it: -1 in a hollow, 0 on a plain or an even slope, 0.5 on a crest. The land next to
 * the hole is compared with some thirty metres around it, the hills behind it with some hundreds.
 */
function lieOfLand(xy: Float64Array, z: Float32Array, r0: number, cx: number, cy: number): (v: number) => number {
  const wide = xy.reduce((most, c, i) => Math.max(most, Math.abs(c - (i % 2 ? cy : cx))), 0);
  const views = [{ half: r0 + 160, cell: 9, high: 1.7 }, { half: wide, cell: Math.max(30, wide / 75), high: 0 }].map(({ half, cell, high }) => {
    const n = Math.ceil((2 * half) / cell) + 1;
    let sum: Float32Array = new Float32Array(n * n);
    let many: Float32Array = new Float32Array(n * n);
    for (let v = 0; v < z.length; v++) {
      const [i, j] = [Math.round((xy[2 * v] - cx + half) / cell), Math.round((xy[2 * v + 1] - cy + half) / cell)];
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      sum[j * n + i] += z[v];
      many[j * n + i]++;
    }
    // Every square counts once, however many corners there are in it.
    for (let k = 0; k < sum.length; k++) if (many[k]) [sum[k], many[k]] = [sum[k] / many[k], 1];
    // The mean of the squares around, taken twice: along the rows and along the columns.
    for (let pass = 0; pass < 4; pass++) [sum, many] = [sum, many].map((from) => blurred(from, n)) as [Float32Array, Float32Array];
    return { half, cell, n, high: high || cell * 0.16, mean: sum.map((s, k) => (many[k] > 0 ? s / many[k] : NaN)) };
  });
  return (v) => {
    const [x, y] = [xy[2 * v] - cx, xy[2 * v + 1] - cy];
    const seen = ({ half, cell, n, high, mean }: (typeof views)[number]) => {
      const [u, w] = [clamp((x + half) / cell, 0, n - 1.001), clamp((y + half) / cell, 0, n - 1.001)];
      const [i, j] = [Math.floor(u), Math.floor(w)];
      const at = (a: number, b: number) => mean[(j + b) * n + i + a];
      const m = lerp(lerp(at(0, 0), at(1, 0), u - i), lerp(at(0, 1), at(1, 1), u - i), w - j);
      return m === m ? Math.tanh((z[v] - m) / high) : 0;
    };
    const lies = lerp(seen(views[0]), seen(views[1]), smoothstep((Math.hypot(x, y) - r0) / 120));
    return lies > 0 ? lies / 2 : lies;
  };
}
/** The mean of each square and the three before and behind it in its row. The rows of what comes back are the columns of `from`. */
function blurred(from: Float32Array, n: number): Float32Array {
  const REACH = 3;
  const out = new Float32Array(from.length);
  for (let j = 0; j < n; j++) {
    let sum = 0;
    for (let i = -REACH; i < n; i++) {
      if (i + REACH < n) sum += from[j * n + i + REACH];
      if (i > REACH) sum -= from[j * n + i - REACH - 1];
      if (i >= 0) out[i * n + j] = sum;
    }
  }
  return out;
}

/** Works out the ground of a hole. */
export function planTerrain(world: HoleWorld): TerrainData {
  const points = layPoints(world);
  const tri = world.course.land ? followLand(world, points) : splitAtBanks(world, points);
  const xy = Float64Array.from(points);
  const n = xy.length / 2;
  const [x0, y0, x1, y1] = world.view;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const r0 = Math.hypot(x1 - x0, y1 - y0) / 2;
  const peak = 14 + world.course.relief * 14;

  const country = world.course.land ? reliefOf(world.course.land) : null;
  const seas = seasOf(world);
  const mountain = world.course.hills?.peak;
  /** Metres to the sea at any distance from the hole, negative in it. */
  const coast = (x: number, y: number): number => {
    let d = Infinity;
    for (const { r } of seas) {
      const edge = Math.min(...r.map((ring) => distToPath(x, y, ring, true)));
      d = Math.min(d, inArea(x, y, r) ? -edge : edge);
    }
    return d;
  };

  const waters = country ? watersOf(world).map((a) => ({ a, box: ringBox(a.r[0]) })) : [];
  /** Level of the water at a place in the country and metres to its bank, null on dry land. */
  const wetAt = (x: number, y: number): { level: number; off: number } | null => {
    for (const { a, box } of waters) {
      if (x < box[0] - 0.5 || y < box[1] - 0.5 || x > box[2] + 0.5 || y > box[3] + 0.5) continue;
      const off = Math.min(...a.r.map((ring) => distToPath(x, y, ring, true)));
      if (off < 0.5 || inArea(x, y, a.r)) return { level: levelOf(a, x, y), off };
    }
    return null;
  };

  const z = new Float32Array(n);
  const shoreAt = new Float32Array(n);
  const depth = new Float32Array(n);
  /** Metres to the nearest water where the shader has a map of the banks, elsewhere nothing. */
  const dryAt = new Float32Array(n).fill(NaN);
  /** Corners in the country around the hole: 1 on dry land, 2 in the water or on its bank. */
  const around = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const x = xy[2 * i];
    const y = xy[2 * i + 1];
    const far = Math.hypot(x - cx, y - cy) - r0;
    if (country && (x < x0 || y < y0 || x > x1 || y > y1)) {
      const wet = wetAt(x, y);
      around[i] = wet ? 2 : 1;
      if (wet) {
        z[i] = wet.level;
        shoreAt[i] = Math.min(20, wet.off);
        depth[i] = depthAt(shoreAt[i], x, y);
        // Woods stand on the ground there, closer to the hole they are made of trees.
      } else z[i] = country.height(x, y) + (country.cover(x, y) === 1 ? CANOPY * smoothstep((far - 250) / 350) : 0);
      continue;
    }
    const off = far > 60 && seas.length ? coast(x, y) : Infinity;
    if (world.airy && (far > 60 || world.seaDistance(x, y) < 1)) {
      // The land ends at its edge as high as it is, what comes below that is another mesh.
      z[i] = far > 60 ? world.base(x, y) : world.exactHeight(x, y);
    } else if (off < 0.5) {
      z[i] = seas[0].z!;
      shoreAt[i] = Math.max(0, Math.min(20, -off));
      depth[i] = depthAt(shoreAt[i], x, y);
    } else if (far > 60) {
      // Towards the sea the hills get lower.
      const swell = mountain ? 0 : smoothstep((far - 60) / 420) * smoothstep(off / 600);
      z[i] = world.base(x, y) + swell * peak * (0.55 + 0.75 * (noise2(x / 330, y / 330, 5) + 0.3)) - (far > 900 && !mountain ? 60 : 0);
    } else {
      z[i] = world.exactHeight(x, y);
      const dry = world.waterDistance(x, y);
      shoreAt[i] = Math.max(0, -Math.max(-20, dry));
      depth[i] = depthAt(shoreAt[i], x, y);
      if (x > x0 - MARGIN && y > y0 - MARGIN && x < x1 + MARGIN && y < y1 + MARGIN) dryAt[i] = Math.max(0, dry);
    }
  }

  const [land, bed, water] = [new Layer(n), new Layer(n), new Layer(n)];
  const paint = paints(world.course.theme);
  const [hx, hy] = world.hole.pin;
  const dunes = !!country && (world.course.theme === "links" || world.course.theme === "cliffs");
  /** Faces next to the hole, those of the hills behind it are never asked for a height. */
  const near: number[] = [];
  /** Which faces are nothing but air, 1 for each of them. */
  const air = new Uint8Array(tri.length / 3);
  /** Faces of the land that reach down to the water or into it. */
  const banks: [number, number, number][] = [];
  const reached = (a: number, b: number, c: number): boolean => {
    const least = Math.min(dryAt[a], dryAt[b], dryAt[c]);
    if (!(least < 2.5)) return false;
    // A bend of the bank may also come in over one of the sides.
    return least <= ASHORE || [[a, b], [b, c], [c, a]].some(([u, v]) => world.waterDistance((xy[2 * u] + xy[2 * v]) / 2, (xy[2 * u + 1] + xy[2 * v + 1]) / 2) < ASHORE);
  };

  for (let t = 0; t < tri.length; t += 3) {
    // Delaunator winds clockwise with y up; seen from above that faces the sky after z = -y.
    const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]];
    const mx = (xy[2 * a] + xy[2 * b] + xy[2 * c]) / 3;
    const my = (xy[2 * a + 1] + xy[2 * b + 1] + xy[2 * c + 1]) / 3;
    const area = Math.abs((xy[2 * b] - xy[2 * a]) * (xy[2 * c + 1] - xy[2 * a + 1]) - (xy[2 * c] - xy[2 * a]) * (xy[2 * b + 1] - xy[2 * a + 1]));
    const far = Math.hypot(mx - cx, my - cy) - r0;
    const h = hash2(Math.round(mx * 10), Math.round(my * 10), 3);
    let color: RGB;
    let surf: SurfId = Surf.Rough;
    let light = 1;
    // Water in the country is level: a face with a single corner on dry land belongs to the land.
    const outside = country && (around[a] || around[b] || around[c]);
    const flooded = outside && [a, b, c].every((v) => around[v] === 2 || (!around[v] && world.waterDistance(xy[2 * v], xy[2 * v + 1]) < 0.5));
    if (country ? flooded : far > 40 && seas.length && coast(mx, my) < 0) surf = Surf.Water;
    if (far > 40) {
      const wide = country ? 120 + far * 0.2 : 120;
      color = toneAt(world.airy ? paint.grass : paint.hill, noise2(mx / wide, my / wide, 33) + 0.5);
      light = 0.95 + h * 0.1;
      if (country) {
        const cover = surf === Surf.Water ? 0 : country.cover(mx, my);
        if (cover === 1) color = mix(shade(paint.special[Surf.Forest]![0], 0.78), color, 0.2);
        else if (cover === 2) color = paint.ribbon.stream;
      }
    } else {
      if (!outside) surf = world.exactSurface(mx, my);
      else if (!flooded && (surf = world.exactSurface(mx, my)) === Surf.Water) surf = Surf.Rough;
      // Slivers that cut across a bend of the bank belong to the land.
      if ((surf === Surf.Water || surf === Surf.Ice) && Math.max(shoreAt[a], shoreAt[b], shoreAt[c]) < 0.2 && world.waterDistance(mx, my) > -0.5) surf = Surf.Rough;
      // So does every face with a corner that stands dry: grass knows how to turn into sand below the water, the bottom does not know how to turn into grass.
      if ((surf === Surf.Water || surf === Surf.Ice) && Math.max(dryAt[a], dryAt[b], dryAt[c]) > ASHORE) surf = Surf.Rough;
      const open = surf === Surf.Bunker && world.distanceTo("bunker", mx, my) > 0;
      let tones = open ? paint.sand : (paint.special[surf] ?? paint.grass);
      // A little way under the grass already, there its edge is not yet to be seen.
      if (mountain && tones === paint.grass && !MOWN.has(surf) && world.ashAt(mx, my, 4) < 4) tones = paint.ash;
      if (tones === paint.grass && !world.outline.some((r) => inArea(mx, my, [r]))) tones = paint.outer;
      // Meadows change their tone in wide patches.
      color = toneAt(tones, noise2(mx / 26, my / 26, 31) * 0.8 + 0.5 + (h - 0.5) * 0.3);
      if (Math.hypot(mx - hx, my - hy) > 1.6) light = 1 + (hash2(Math.round(mx * 7), Math.round(my * 7), 9) - 0.5) * (MOWN.has(surf) ? 0.03 : 0.1);
    }
    if (world.airy && surf === Surf.Water && (far > 40 || world.seaDistance(mx, my) < 0)) {
      air[t / 3] = 1;
      if (far < 40) near.push(t);
      continue;
    }
    // The rim of the crater has burnt red, and the smoke has blackened the slopes below it.
    if (mountain && surf !== Surf.Water && !MOWN.has(surf)) {
      const up = Math.hypot(mx - mountain.x, my - mountain.y) + 22 * noise2(mx / 31, my / 31, 48);
      const bare = far > 40 ? 1 : 1 - smoothstep(world.ashAt(mx, my, 4) / 4);
      color = mix(color, toneAt(paint.ash, h), bare * (1 - smoothstep((up - mountain.foot * 0.55) / (mountain.foot * 0.4))));
      color = mix(color, paint.burnt, bare * 0.75 * smoothstep((up - mountain.rim * 0.62) / 14) * (1 - smoothstep((up - mountain.rim * 1.25) / 75)));
    }
    // Bare rock where the ground falls away to the sea. On dunes the slopes are a little darker than the crests and the hollows.
    const [fall, wide] = [Math.max(z[a], z[b], z[c]) - Math.min(z[a], z[b], z[c]), Math.sqrt(area)];
    if (dunes && !MOWN.has(surf)) light *= 1.03 - Math.min(0.2, (fall / wide) * 0.5);
    if (world.ledge && surf !== Surf.Water && fall > Math.max(3, wide * 0.7)) {
      color = toneAt(paint.rock, noise2(mx / 17, my / 17, 47) * 0.9 + 0.5 + (h - 0.5) * 0.5);
      light = 0.9 + h * 0.2;
    }
    // Delaunator's order looked at in the x/-y plane has to be flipped to face up.
    if (surf === Surf.Water || surf === Surf.Ice) {
      const deep = (depth[a] + depth[b] + depth[c]) / 3;
      const weed = smoothstep((noise2(mx / 9, my / 9, 35) + 0.15) / 0.5);
      const floor = mix(paint.bed[0], mix(paint.bed[1], paint.bed[2], weed), smoothstep((deep - 0.4) / 0.8));
      water.add([a, c, b], area, [1, 1, 1]);
      bed.add([a, c, b], area, shade(floor, 0.92 + h * 0.16));
      // Faces inside the edge of the cup are left out, the hole is a real hole.
    } else if (Math.hypot(mx - hx, my - hy) >= CUP_RADIUS * 0.97) {
      land.add([a, c, b], area, color, light);
      if (reached(a, b, c)) banks.push([a, c, b]);
    }
    if (far < 40) near.push(t);
  }

  const facets = sortFacets(xy, tri, z, depth, near);
  const heightAt = heightOn(facets, world);
  // The banks are bent and the faces are not. So the water goes on over all faces of the land that touch it, right on top of
  // them, and those that have a corner in the water go down to the bottom there.
  const surface = z.slice();
  const most = new Float32Array(n).fill(-Infinity);
  for (const f of banks) {
    water.add(f, 1, [1, 1, 1]);
    const level = Math.max(...f.map((v) => (dryAt[v] <= ASHORE ? z[v] : -Infinity)));
    for (const v of f) most[v] = Math.max(most[v], level + dryAt[v] * CLIMB);
  }
  for (let v = 0; v < n; v++) if (dryAt[v] > ASHORE && most[v] > -Infinity) surface[v] = Math.min(z[v], most[v]);
  const bottom = z.map((h, v) => h - depth[v]);
  const { extra: tint, ...above } = land.mesh(xy, bottom.map((h, v) => (dryAt[v] === dryAt[v] ? h : z[v])));
  const lies = lieOfLand(xy, z, r0, cx, cy);
  above.used.forEach((v, i) => (tint[i * 2 + 1] = lies(v)));
  const { extra: _, ...below } = bed.mesh(xy, bottom);
  joined(n, above, below);
  const { used: _land, ...ground } = above;
  const { used: _bed, ...floor } = below;
  const { extra: wet, used: _water, ...top } = water.mesh(xy, surface, (v) => [dryAt[v] > ASHORE ? -1 : Math.min(1, shoreAt[v] / 3), slopeAt(shoreAt[v])]);
  const { shore, turf } = world.edges.all();
  return { land: { ...ground, tint, lane: lanes(world, ground.position) }, bed: floor, water: { ...top, wet }, shore, turf, ribbons: ribbons(world, heightAt), ...(world.airy && { under: undersides(world, xy, z, tri, air) }), facets };
}

/** Earth below the grass at the edge of an island in the air, and how the rock goes on below that: metres down right behind the edge, how far in it gets that deep, and how much deeper for each metre from there. */
const HANG = { earth: 1.3, deep: 27, wide: 15, taper: 0.28 } as const;
/**
 * The lower side of islands in the air. The land is a map of heights and can only show what lies on top, so this is a second
 * one that hangs below it: thin at the edge, the deeper the further in, so that every island ends in a tip or a row of them.
 */
function undersides(world: HoleWorld, xy: Float64Array, z: Float32Array, tri: Uint32Array, air: Uint8Array): SoftMesh {
  const paint = paints(world.course.theme);
  /** Edges between land and air, in the direction in which the land lies to their left. */
  const sides = new Map<number, number>();
  const n = xy.length / 2;
  for (let t = 0; t < tri.length; t++) if (!air[Math.floor(t / 3)]) sides.set(tri[t] * n + tri[t % 3 === 2 ? t - 2 : t + 1], t);
  /** Both ends of such an edge, and the third corner of its face, which lies on the land. */
  const rim: [number, number, number][] = [];
  const [hx, hy] = world.hole.pin;
  for (const [key, t] of sides) {
    const [a, b] = [Math.floor(key / n), key % n];
    if (!sides.has(b * n + a) && Math.hypot(xy[2 * a] - hx, xy[2 * a + 1] - hy) > 1) rim.push([a, b, tri[3 * Math.floor(t / 3) + ((t + 2) % 3)]]);
  }
  const pos: number[] = [];
  const col: number[] = [];
  /** A face that is seen from outside or from below, and its tone. */
  const face = (p: readonly (readonly [number, number, number])[], out: readonly [number, number, number], c: RGB) => {
    const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = p;
    const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
    const way = (uy * vz - uz * vy) * out[0] + (uz * vx - ux * vz) * out[1] + (ux * vy - uy * vx) * out[2];
    for (const [x, y, h] of way < 0 ? [p[0], p[2], p[1]] : p) pos.push(x, h, -y);
    col.push(...c, ...c, ...c);
  };
  const pts = new PointSet();
  for (const [a] of rim) pts.add(xy[2 * a], xy[2 * a + 1], 0.01);
  const edges = pts.xy.length / 2;
  const seas = seasOf(world);
  const onLand = (x: number, y: number) => seas.every((s) => !inArea(x, y, s.r));
  // Squares with the pieces of the edge in them, to find the closest one.
  const SIDE = 24;
  const cells = new Map<number, number[]>();
  const cellOf = (x: number, y: number) => (Math.floor(x / SIDE) + 4096) * 8192 + Math.floor(y / SIDE) + 4096;
  rim.forEach(([a, b], i) => {
    for (const key of new Set([cellOf(xy[2 * a], xy[2 * a + 1]), cellOf(xy[2 * b], xy[2 * b + 1])])) cells.set(key, [...(cells.get(key) ?? []), i]);
  });
  /** Metres to the edge, no more than two squares away. */
  const inwards = (x: number, y: number): number => {
    let d = 2 * SIDE;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const k of cells.get(cellOf(x + i * SIDE, y + j * SIDE)) ?? []) {
      const [a, b] = rim[k];
      d = Math.min(d, distToSegment(x, y, xy[2 * a], xy[2 * a + 1], xy[2 * b], xy[2 * b + 1]));
    }
    return d;
  };
  const rand = rng(91);
  for (const [off, gap] of [[2.6, 2.6], [6.5, 4.2], [12, 6]] as const)
    for (const [a, b] of rim) {
      const [dx, dy] = [xy[2 * b] - xy[2 * a], xy[2 * b + 1] - xy[2 * a + 1]];
      const l = Math.hypot(dx, dy) || 1;
      for (const side of [1, -1]) {
        const [x, y] = [(xy[2 * a] + xy[2 * b]) / 2 - (dy / l) * off * side + rand() - 0.5, (xy[2 * a + 1] + xy[2 * b + 1]) / 2 + (dx / l) * off * side + rand() - 0.5];
        if (onLand(x, y) && inwards(x, y) > off * 0.7) pts.add(x, y, gap);
      }
    }
  const inner = [...new Set(rim.map(([a]) => cellOf(xy[2 * a], xy[2 * a + 1])))].flatMap((key) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => key + i * 8192 + j)));
  for (const key of new Set(inner)) {
    const [x0, y0] = [(Math.floor(key / 8192) - 4096) * SIDE, ((key % 8192) - 4096) * SIDE];
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const [x, y] = [x0 + (i + 0.15 + rand() * 0.7) * (SIDE / 2), y0 + (j + 0.15 + rand() * 0.7) * (SIDE / 2)];
      if (onLand(x, y) && inwards(x, y) > 14) pts.add(x, y, 8);
    }
  }
  const p = pts.xy;
  const low = Float32Array.from({ length: p.length / 2 }, (_, i) => {
    const [x, y] = [p[2 * i], p[2 * i + 1]];
    const d = i < edges ? 0 : inwards(x, y);
    const rough = 0.82 + 0.42 * noise2(x / 24, y / 24, 62) + 0.34 * noise2(x / 9, y / 9, 63);
    return world.base(x, y) - HANG.earth - (HANG.deep * (1 - Math.exp(-d / HANG.wide)) + HANG.taper * d) * rough;
  });
  // The earth first: a strip that hangs down from the grass and bulges a little.
  const at = new Map<string, number>();
  for (let i = 0; i < edges; i++) at.set(`${p[2 * i]} ${p[2 * i + 1]}`, i);
  const earth = [paint.ash[1], paint.ash[0], paint.ash[2]];
  for (const [a, b, c] of rim) {
    const [ax, ay, bx, by] = [xy[2 * a], xy[2 * a + 1], xy[2 * b], xy[2 * b + 1]];
    const l = Math.hypot(bx - ax, by - ay) || 1;
    const out = (xy[2 * c] - ax) * (by - ay) - (xy[2 * c + 1] - ay) * (bx - ax) > 0 ? -1 : 1;
    const way = [((by - ay) / l) * out, (-(bx - ax) / l) * out, 0] as const;
    const [la, lb] = [low[at.get(`${ax} ${ay}`)!], low[at.get(`${bx} ${by}`)!]];
    const tone = toneAt(earth, hash2(Math.round(ax * 9), Math.round(ay * 9), 64));
    const [pa, pb, qa, qb] = [[ax, ay, z[a]], [bx, by, z[b]], [ax, ay, la], [bx, by, lb]] as const;
    face([pa, pb, qb], way, tone);
    face([pa, qb, qa], way, tone);
  }
  const under = new Delaunator(Float64Array.from(p)).triangles;
  for (let t = 0; t < under.length; t += 3) {
    const [a, b, c] = [under[t], under[t + 1], under[t + 2]];
    const [mx, my] = [(p[2 * a] + p[2 * b] + p[2 * c]) / 3, (p[2 * a + 1] + p[2 * b + 1] + p[2 * c + 1]) / 3];
    // The edge of the land runs straight from corner to corner, so it may cut a little of the island off or add to it.
    if (!onLand(mx, my) && inwards(mx, my) > 1.3) continue;
    const layer = noise2((low[a] + low[b] + low[c]) / 9 + mx / 60, my / 60, 65);
    const tone = shade(toneAt(paint.rock, 0.5 + layer * 0.9 + (hash2(t, 1, 66) - 0.5) * 0.35), 0.94 + 0.12 * hash2(t, 2, 66));
    face([a, b, c].map((v) => [p[2 * v], p[2 * v + 1], low[v]] as const), [0, 0, -1], tone);
  }
  const position = Float32Array.from(pos);
  const normal = new Float32Array(position.length);
  for (let i = 0; i < position.length; i += 9) {
    const [ux, uy, uz] = [0, 1, 2].map((k) => position[i + 3 + k] - position[i + k]);
    const [vx, vy, vz] = [0, 1, 2].map((k) => position[i + 6 + k] - position[i + k]);
    const face = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...face) || 1;
    for (let k = 0; k < 9; k++) normal[i + k] = face[k % 3] / l;
  }
  return { position, normal, color: Float32Array.from(col), index: Uint32Array.from({ length: position.length / 3 }, (_, i) => i) };
}

/** Slope of the land up to which the water goes on over it. The faces of cliffs stay dry. */
const CLIMB = 0.9;
/** Corners up to this many metres from the water count as its bank, further away they stand on dry land. */
const ASHORE = 0.3;

/** How far a bend of the hole is stretched for the mower, in metres. */
const SWEEP = 45;
/** Metres from the line of the hole for every corner, positive to the left of it. Both ends of the line go on straight ahead. */
function lanes(world: HoleWorld, position: Float32Array): Float32Array {
  const p = roundCorners(world.hole.line.flat(), SWEEP, false, 1);
  const last = p.length - 4;
  return Float32Array.from({ length: position.length / 3 }, (_, v) => {
    const [x, y] = [position[v * 3], -position[v * 3 + 2]];
    let [near, side] = [Infinity, 0];
    for (let i = 0; i <= last; i += 2) {
      const [dx, dy] = [p[i + 2] - p[i], p[i + 3] - p[i + 1]];
      const l = Math.hypot(dx, dy) || 1;
      const [ox, oy] = [x - p[i], y - p[i + 1]];
      const along = Math.max(i ? 0 : -Infinity, Math.min(i < last ? l : Infinity, (ox * dx + oy * dy) / l));
      const d = Math.hypot(ox - (dx / l) * along, oy - (dy / l) * along);
      if (d < near) [near, side] = [d, dx * oy - dy * ox];
    }
    return side < 0 ? -near : near;
  });
}

const SQUARE = 8;
/** Notes for every square of a grid which of the faces `near` touch it. */
function sortFacets(xy: Float64Array, tri: Uint32Array, z: Float32Array, depth: Float32Array, near: readonly number[]): Facets {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const box = (t: number) => {
    const [a, b, c] = [tri[t] * 2, tri[t + 1] * 2, tri[t + 2] * 2];
    return [Math.min(xy[a], xy[b], xy[c]), Math.min(xy[a + 1], xy[b + 1], xy[c + 1]), Math.max(xy[a], xy[b], xy[c]), Math.max(xy[a + 1], xy[b + 1], xy[c + 1])].map((v) => Math.floor(v / SQUARE));
  };
  const boxes = near.map(box);
  for (const b of boxes) [x0, y0, x1, y1] = [Math.min(x0, b[0]), Math.min(y0, b[1]), Math.max(x1, b[2]), Math.max(y1, b[3])];
  const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
  const start = new Int32Array(w * h + 1);
  const each = (use: (square: number, face: number) => void) =>
    boxes.forEach((b, i) => {
      for (let v = b[1]; v <= b[3]; v++) for (let u = b[0]; u <= b[2]; u++) use((v - y0) * w + u - x0, near[i]);
    });
  each((s) => start[s + 1]++);
  for (let i = 0; i < w * h; i++) start[i + 1] += start[i];
  const ids = new Int32Array(start[w * h]);
  const next = start.slice();
  each((s, t) => (ids[next[s]++] = t));
  return { xy, tri, z, depth, x: x0, y: y0, w, h, start, ids };
}

/** Numbers of the corners, `at`, spread over the facet under a place. NaN where there is none. Asked dozens of times per frame, so it must not leave anything behind. */
function facet({ xy, tri, x: x0, y: y0, w, h, start, ids }: Facets, at: Float32Array, x: number, y: number): number {
  const i = Math.floor(x / SQUARE) - x0;
  const j = Math.floor(y / SQUARE) - y0;
  if (i < 0 || j < 0 || i >= w || j >= h) return NaN;
  const s = j * w + i;
  for (let k = start[s]; k < start[s + 1]; k++) {
    const t = ids[k];
    const a = tri[t] * 2;
    const b = tri[t + 1] * 2;
    const c = tri[t + 2] * 2;
    const d = (xy[b + 1] - xy[c + 1]) * (xy[a] - xy[c]) + (xy[c] - xy[b]) * (xy[a + 1] - xy[c + 1]);
    const u = ((xy[b + 1] - xy[c + 1]) * (x - xy[c]) + (xy[c] - xy[b]) * (y - xy[c + 1])) / d;
    const v = ((xy[c + 1] - xy[a + 1]) * (x - xy[c]) + (xy[a] - xy[c]) * (y - xy[c + 1])) / d;
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return u * at[a / 2] + v * at[b / 2] + (1 - u - v) * at[c / 2];
  }
  return NaN;
}
const heightOn = (facets: Facets, world: HoleWorld) => (x: number, y: number): number => {
  if (world.airy && world.beyond(x, y)) return world.clouds;
  const h = facet(facets, facets.z, x, y);
  return h === h ? h : world.height(x, y);
};

/** Puts the heights on top of ground that has been worked out before. */
export function terrainOf(world: HoleWorld, data: TerrainData): Terrain {
  const { facets } = data;
  const heightAt = heightOn(facets, world);
  const depthOn = (x: number, y: number): number => facet(facets, facets.depth, x, y) || 0;
  const bedAt = (x: number, y: number): number => heightAt(x, y) - (world.waterDistance(x, y) < 0 ? depthOn(x, y) : 0);

  const strips = world.paths.map(({ line, box }, rank) => ({ p: curveOf(line), box, lift: liftOf(line.k, rank), half: line.w / 2 }));
  /** Asked dozens of times per frame, so it must not leave anything behind. */
  const topAt = (x: number, y: number): number => {
    let lift = 0;
    for (let i = 0; i < strips.length; i++) {
      const { box, lift: high, half, p } = strips[i];
      const r = half + 0.2;
      if (high <= lift || x < box[0] - r || x > box[2] + r || y < box[1] - r || y > box[3] + r) continue;
      let near = r;
      for (let k = 2; k < p.length; k += 2) {
        const ax = p[k - 2];
        const ay = p[k - 1];
        const bx = p[k];
        const by = p[k + 1];
        if ((ax < bx ? ax : bx) - r > x || (ax > bx ? ax : bx) + r < x || (ay < by ? ay : by) - r > y || (ay > by ? ay : by) + r < y) continue;
        near = Math.min(near, distToSegment(x, y, ax, ay, bx, by));
      }
      if (near < r) lift = Math.max(lift, high * smoothstep((half + 0.12 - near) / 0.16));
    }
    return world.overDecks(x, y, heightAt(x, y) + lift);
  };
  const floorAt = (x: number, y: number): number => {
    const top = topAt(x, y);
    // Whoever has to step into the water stands on the bottom of the shallows. Ice carries everybody.
    return world.openWater(x, y) < 0 && top - heightAt(x, y) < 0.05 ? top - Math.min(0.3, depthOn(x, y)) : top;
  };
  return { ...data, heightAt, topAt, floorAt, bedAt };
}

/** Depth of the water `d` metres from the bank: nothing at first, then shallows, then down to three metres. The colour of the water follows it. */
const slopeAt = (d: number): number => (d <= 0 ? 0 : Math.max(Math.min(0.2, d * 0.4), 0.24 * smoothstep(d / 1.1) + 2.8 * (1 - Math.exp(-Math.max(0, d - 0.7) / 5))));

/** The same for the ground under it, which has humps and hollows further out. */
function depthAt(d: number, x: number, y: number): number {
  if (d <= 0) return 0;
  const humps = (noise2(x / 6, y / 6, 41) * 0.8 + (hash2(Math.round(x * 3), Math.round(y * 3), 43) - 0.5) * 0.7) * smoothstep((d - 1) / 4);
  return Math.max(Math.min(0.2, d * 0.4), slopeAt(d) + humps);
}

/** Overlapping strips would flicker, so each lies a hair above the one before. Roads cover the ends of footpaths. */
const liftOf = (kind: string, rank: number) => 0.1 + (kind === "road" ? 0.02 : 0) + (rank % 5) * 0.004;
/** Borders lie below all the surfaces, so that no line crosses a junction. */
const BORDER_DROP = 0.045;

/** Footpaths and roads: narrow strips laid on top of the ground, with a lighter border. */
function ribbons(world: HoleWorld, heightAt: (x: number, y: number) => number): TerrainData["ribbons"] {
  const pos: number[] = [];
  const col: number[] = [];
  const edge: number[] = [];
  const index: number[] = [];
  const [x0, y0, x1, y1] = world.view;
  const paint = paints(world.course.theme);
  const rails = world.course.lines.filter((l) => l.k === "rail");
  const lines = [...world.paths.map((p) => p.line), ...rails].map((l, rank) => ({ l, rank })).filter(({ l }) => {
    const b = ringBox(l.p);
    return b[0] < x1 && b[2] > x0 && b[1] < y1 && b[3] > y0;
  });
  /** A path ends at the edge of an island in the air, from there on the planks of a bridge go on. Neither of its sides falls down there. */
  const levelAt = (x: number, y: number) => (world.airy && world.beyond(x, y) ? world.exactHeight(x, y) : heightAt(x, y));
  const corner = (x: number, y: number, up: number, c: RGB, inside: number, uneven: number): number => {
    pos.push(x, levelAt(x, y) + up, -y);
    col.push(...c);
    edge.push(inside, uneven);
    return pos.length / 3 - 1;
  };
  lines.forEach(({ l, rank }) => {
    const rail = l.k === "rail";
    const half = l.w / 2;
    const lift = liftOf(l.k, rank);
    const inner = half - Math.min(0.32, l.w * 0.13);
    const uneven = UNEVEN[l.k];
    /** Bands along the line, each with places across it and one colour. */
    const bands = rail
      ? ([[-half, -0.82, paint.edge.rail], [-0.82, -0.62, STEEL], [-0.62, 0.62, paint.ribbon.rail], [0.62, 0.82, STEEL], [0.82, half, paint.edge.rail]] as const).map(([a, b, tone]) => ({ cuts: [a, b], tone, up: lift }))
      : [{ cuts: [-half - FRAY, 0, half + FRAY], tone: paint.edge[l.k], up: lift - BORDER_DROP }, { cuts: [-inner - FRAY, 0, inner + FRAY], tone: paint.ribbon[l.k], up: lift }];
    /** Metres to the edge of a band. Those of the railway have none that would have to be found. */
    const inside = (cuts: readonly number[], c: number) => (rail ? 9 : cuts[cuts.length - 1] - Math.abs(c));
    /** Half a disc that closes an open end. */
    const cap = (s: Section, f: number) => {
      for (const { cuts, tone, up } of bands) {
        const r = cuts[cuts.length - 1];
        const c = shade(tone, f);
        const middle = corner(s.x, s.y, up, c, r, uneven);
        const rim = capOf(s, r).map(([x, y]) => corner(x, y, up, c, 0, uneven));
        for (let k = 0; k < 12; k++) index.push(middle, rim[k], rim[k + 1]);
      }
    };
    let prev: number[][] | null = null;
    for (const s of sections(l, (x, y) => world.hasStrip(x, y) && !(world.airy && world.beyond(x, y)))) {
      if (!s) {
        prev = null;
        continue;
      }
      const { x, y, nx, ny } = s;
      const f = 0.985 + noise2(x / 7, y / 7, 37) * 0.03;
      if (s.out) cap(s, f);
      const cur = bands.map(({ cuts, tone, up }) => cuts.map((c) => corner(x + nx * c, y + ny * c, up, shade(tone, f), inside(cuts, c), uneven)));
      if (prev)
        for (const [n, to] of cur.entries()) {
          const from: number[] = prev[n];
          for (let k = 0; k < to.length - 1; k++) index.push(from[k], to[k + 1], from[k + 1], from[k], to[k], to[k + 1]);
        }
      prev = cur;
    }
  });
  const [position, faces] = [Float32Array.from(pos), Uint32Array.from(index)];
  return { position, normal: normals(position, faces), color: Float32Array.from(col), index: faces, edge: Float32Array.from(edge) };
}

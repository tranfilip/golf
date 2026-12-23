/**
 * Low-poly ground of one hole. Points are laid along the edges of greens, bunkers,
 * fairways and water first, the gaps are filled with a jittered grid that gets
 * coarser with the distance, and a Delaunay triangulation joins them. Every
 * triangle then takes the flat colour of the ground under its middle.
 *
 * Mown grass, sand and banks are drawn by the shader from maps of distances to their
 * edges, so their outlines and rims stay smooth however coarse the triangles are.
 * Under water the ground goes on as a bed that can be seen through the surface.
 *
 * The result is already in the Three.js frame: x east, y up, z south.
 */
import Delaunator from "delaunator";
import { distToPath, hash2, inArea, noise2, resample, ringBox, rng, smoothstep, type Vec2 } from "./geom.ts";
import { C, mix, rgb, shade, type RGB } from "./palette.ts";
import { CUP_RADIUS } from "./physics.ts";
import { Surf, type SurfId } from "./surface.ts";
import type { HoleWorld } from "./world.ts";

export type FlatMesh = { position: Float32Array; normal: Float32Array; color: Float32Array };
export type Terrain = {
  /** `tint` holds two numbers for each corner: how light the face is and how much of it fades into the haze. */
  land: FlatMesh & { tint: Float32Array };
  /** Bottom of ponds, rivers and brooks. */
  bed: FlatMesh;
  /** `wet` holds two numbers for each corner: 0 at the bank to 1 on open water, where waves move it, and the depth in metres. */
  water: FlatMesh & { wet: Float32Array };
  /** Distance to the bank on a one metre grid, for the foam and the beach. */
  shore: ShoreMap;
  /** Distances to the edges of fairways, greens, bunkers and tees on the same grid. */
  turf: Uint8Array;
  ribbons: FlatMesh;
  /** Height of the drawn facets, which differ slightly from the smooth ground. */
  heightAt(x: number, y: number): number;
  /** Same with the strips of paths on top, that is where a ball lies. */
  topAt(x: number, y: number): number;
  /** Where feet and wheels stand: on the ground, on a path, on the deck of a bridge or on the bottom of the shallows. */
  floorAt(x: number, y: number): number;
  /** Ground under the water, elsewhere the ground itself. */
  bedAt(x: number, y: number): number;
};

/** Bytes hold metres from the bank: (metres + 2) * SHORE_SCALE. Row 0 is the south edge. */
export type ShoreMap = { data: Uint8Array; w: number; h: number; x: number; y: number };
export const SHORE_SCALE = 25;
/** Bytes of the turf map hold signed metres from an edge, 128 lies right on it and less is inside. */
export const TURF_SCALE = 20;

const GRASS = [rgb(C.rough), rgb(C.rough2), rgb(C.rough3)];
/** What lies under the mown grass and the sand, which the shader paints on top. */
const TONES: Partial<Record<SurfId, RGB[]>> = {
  [Surf.Forest]: [rgb(C.forest), rgb(C.forest2)],
  [Surf.Wetland]: [rgb(C.wetland)],
  [Surf.Field]: [rgb(C.field)],
};
const MOWN: ReadonlySet<SurfId> = new Set([Surf.Semi, Surf.Fairway, Surf.Fringe, Surf.Green, Surf.Tee, Surf.Bunker]);
const OUTER = [rgb(C.outer), rgb(C.outer2)];
const HILL = [rgb(C.hill), rgb(C.hill2)];
/** Bottom of the water: sand near the bank, then slabs of stone and dark weed. */
const BED = [rgb(C.bed), rgb(C.bed2), rgb(C.bed3)];
const RIBBON = { path: rgb(C.path), road: rgb(C.road), rail: rgb(C.rail), stream: rgb(C.water) };
const EDGE = { path: rgb(C.pathEdge), road: rgb(C.roadEdge), rail: rgb(C.rail), stream: rgb(C.water) };
const STEEL = rgb(C.metalDark);
/** Corners of the hole that is really cut out of the green. */
const CUP_CORNERS = 20;

/** Points with a minimum distance that depends on where they are. */
class PointSet {
  readonly xy: number[] = [];
  private readonly grid = new Map<number, number[]>();
  private static readonly CELL = 4;

  private key(cx: number, cy: number) {
    return (cx + 32768) * 65536 + cy + 32768;
  }

  add(x: number, y: number, gap: number): boolean {
    const cell = PointSet.CELL;
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    const n = Math.ceil(gap / cell);
    const g2 = gap * gap;
    for (let i = cx - n; i <= cx + n; i++)
      for (let j = cy - n; j <= cy + n; j++) {
        const list = this.grid.get(this.key(i, j));
        if (!list) continue;
        for (const k of list) if ((this.xy[k] - x) ** 2 + (this.xy[k + 1] - y) ** 2 < g2) return false;
      }
    const k = this.key(cx, cy);
    const list = this.grid.get(k);
    if (list) list.push(this.xy.length);
    else this.grid.set(k, [this.xy.length]);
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
  const contour = (k: string, step: number, offset: number) => {
    for (const s of world.shapes) {
      if (s.area.k !== k) continue;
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
  for (const [r, n] of [[CUP_RADIUS, CUP_CORNERS], [0.42, 12], [1.2, 9]])
    for (let i = 0; i < n; i++) pts.add(px + Math.cos((i / n) * 6.2832) * r, py + Math.sin((i / n) * 6.2832) * r, 0.01);
  contour("green", 2.2, 0);
  contour("green", 2.6, 1.6);
  contour("bunker", 1.8, 0);
  contour("bunker", 2.2, -1.1);
  contour("water", 3.2, 0);
  contour("water", 3.4, -1.4);
  contour("water", 4.5, 2.4);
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
        if (use(px, py)) pts.add(px, py, step * 0.62);
      }
  };
  const own = world.green;
  for (const s of world.shapes) {
    const near = s === own || world.lineDistance(s.cx, s.cy) < 70;
    if (s.area.k === "green") fill(near ? 2.8 : 5, (x, y) => inArea(x, y, s.area.r), s.box);
    if (s.area.k === "bunker" && near) fill(2.8, (x, y) => inArea(x, y, s.area.r), s.box);
    // The bottom of the water shows, so it gets some shape as well.
    if (s.area.k === "water") fill(4.6, (x, y) => inView(x, y) && world.lineDistance(x, y) < 75 && inArea(x, y, s.area.r), s.box);
    if (s.area.k === "fairway" && near)
      fill(6.5, (x, y) => inView(x, y) && inArea(x, y, s.area.r) && world.lineDistance(x, y) < 90, s.box);
  }
  fill(8, (x, y) => world.lineDistance(x, y) < 50, world.box);
  fill(13, (x, y) => world.lineDistance(x, y) < 105);
  fill(27, (x, y) => world.lineDistance(x, y) < 200);
  fill(48, () => true);

  // Two wide rings of hills behind everything.
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const r0 = Math.hypot(x1 - x0, y1 - y0) / 2;
  for (const [r, n] of [[r0 + 110, 30], [r0 + 300, 26], [r0 + 520, 24], [r0 + 1300, 18]] as const)
    for (let i = 0; i < n; i++) {
      const a = ((i + rand() * 0.6) / n) * Math.PI * 2;
      pts.add(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 20);
    }
  return pts.xy;
}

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

export function buildTerrain(world: HoleWorld): Terrain {
  const xy = layPoints(world);
  const tri = splitAtBanks(world, xy);
  const n = xy.length / 2;
  const [x0, y0, x1, y1] = world.view;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const r0 = Math.hypot(x1 - x0, y1 - y0) / 2;
  const peak = 14 + world.course.relief * 14;

  const z = new Float32Array(n);
  const shoreAt = new Float32Array(n);
  const depth = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = xy[2 * i];
    const y = xy[2 * i + 1];
    const far = Math.hypot(x - cx, y - cy) - r0;
    if (far > 60) {
      const swell = smoothstep((far - 60) / 420);
      z[i] = world.base(x, y) + swell * peak * (0.55 + 0.75 * (noise2(x / 330, y / 330, 5) + 0.3)) - (far > 900 ? 60 : 0);
    } else {
      z[i] = world.exactHeight(x, y);
      shoreAt[i] = Math.max(0, -Math.max(-20, world.waterDistance(x, y)));
      depth[i] = depthAt(shoreAt[i], x, y);
    }
  }

  const land: number[] = [];
  const landColor: number[] = [];
  const tint: number[] = [];
  const bed: number[] = [];
  const bedColor: number[] = [];
  const water: number[] = [];
  const waterColor: number[] = [];
  const wet: number[] = [];
  const [hx, hy] = world.hole.pin;
  const buckets = new Map<number, number[]>();
  const BUCKET = 8;
  const bucketKey = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;

  for (let t = 0; t < tri.length; t += 3) {
    // Delaunator winds clockwise with y up; seen from above that faces the sky after z = -y.
    const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]];
    const mx = (xy[2 * a] + xy[2 * b] + xy[2 * c]) / 3;
    const my = (xy[2 * a + 1] + xy[2 * b + 1] + xy[2 * c + 1]) / 3;
    const far = Math.hypot(mx - cx, my - cy) - r0;
    const h = hash2(Math.round(mx * 10), Math.round(my * 10), 3);
    let color: RGB;
    let surf: SurfId = Surf.Rough;
    let light = 1;
    let haze = 0;
    if (far > 40) {
      color = HILL[h < 0.5 ? 0 : 1];
      light = 0.95 + h * 0.1;
      haze = smoothstep(far / 700) * 0.72;
    } else {
      surf = world.exactSurface(mx, my);
      // Slivers that cut across a bend of the bank belong to the land.
      if (surf === Surf.Water && Math.max(shoreAt[a], shoreAt[b], shoreAt[c]) < 0.2 && world.waterDistance(mx, my) > -0.5) surf = Surf.Rough;
      let tones = TONES[surf] ?? GRASS;
      if (tones === GRASS && !world.outline.some((r) => inArea(mx, my, [r]))) tones = OUTER;
      // Meadows change their tone in patches, everything else face by face.
      const patch = tones === GRASS || tones === OUTER ? noise2(mx / 26, my / 26, 31) * 0.5 + 0.5 + (h - 0.5) * 0.42 : h;
      color = tones[Math.min(tones.length - 1, Math.max(0, Math.floor(patch * tones.length)))];
      if (Math.hypot(mx - hx, my - hy) > 1.6) light = 1 + (hash2(Math.round(mx * 7), Math.round(my * 7), 9) - 0.5) * (MOWN.has(surf) ? 0.035 : 0.1);
      // Faces away from the hole fade a little, the hole itself stands out.
      haze = smoothstep((world.lineDistance(mx, my) - 110) / 260) * 0.38;
    }
    // Faces inside the edge of the cup are left out, the hole is a real hole.
    const hole = Math.hypot(mx - hx, my - hy) < CUP_RADIUS * 0.97;
    // Delaunator's order looked at in the x/-y plane has to be flipped to face up.
    if (surf === Surf.Water) {
      const deep = (depth[a] + depth[b] + depth[c]) / 3;
      const floor = shade(BED[deep < 0.75 ? 0 : h < 0.62 ? 1 : 2], 0.9 + hash2(Math.round(mx * 7), Math.round(my * 7), 9) * 0.2);
      for (const v of [a, c, b]) {
        water.push(xy[2 * v], z[v], -xy[2 * v + 1]);
        waterColor.push(1, 1, 1);
        wet.push(Math.min(1, shoreAt[v] / 3), depth[v]);
        bed.push(xy[2 * v], z[v] - depth[v], -xy[2 * v + 1]);
        bedColor.push(...floor);
      }
    } else if (!hole)
      for (const v of [a, c, b]) {
        land.push(xy[2 * v], z[v], -xy[2 * v + 1]);
        landColor.push(...color);
        tint.push(light, haze);
      }
    if (far < 40) {
      const id = t;
      const bx0 = Math.floor(Math.min(xy[2 * a], xy[2 * b], xy[2 * c]) / BUCKET);
      const bx1 = Math.floor(Math.max(xy[2 * a], xy[2 * b], xy[2 * c]) / BUCKET);
      const by0 = Math.floor(Math.min(xy[2 * a + 1], xy[2 * b + 1], xy[2 * c + 1]) / BUCKET);
      const by1 = Math.floor(Math.max(xy[2 * a + 1], xy[2 * b + 1], xy[2 * c + 1]) / BUCKET);
      for (let i = bx0; i <= bx1; i++)
        for (let j = by0; j <= by1; j++) {
          const k = bucketKey(i, j);
          const list = buckets.get(k);
          if (list) list.push(id);
          else buckets.set(k, [id]);
        }
    }
  }

  /** Heights of the corners `at`, spread over the facet under a place. */
  const facet = (at: Float32Array, x: number, y: number): number | null => {
    const list = buckets.get(bucketKey(Math.floor(x / BUCKET), Math.floor(y / BUCKET)));
    if (list)
      for (const t of list) {
        const [a, b, c] = [tri[t] * 2, tri[t + 1] * 2, tri[t + 2] * 2];
        const d = (xy[b + 1] - xy[c + 1]) * (xy[a] - xy[c]) + (xy[c] - xy[b]) * (xy[a + 1] - xy[c + 1]);
        const u = ((xy[b + 1] - xy[c + 1]) * (x - xy[c]) + (xy[c] - xy[b]) * (y - xy[c + 1])) / d;
        const v = ((xy[c + 1] - xy[a + 1]) * (x - xy[c]) + (xy[a] - xy[c]) * (y - xy[c + 1])) / d;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return u * at[a / 2] + v * at[b / 2] + (1 - u - v) * at[c / 2];
      }
    return null;
  };
  const heightAt = (x: number, y: number): number => facet(z, x, y) ?? world.height(x, y);
  const bedAt = (x: number, y: number): number => heightAt(x, y) - (world.waterDistance(x, y) < 0 ? facet(depth, x, y) ?? 0 : 0);

  const strips = world.paths.map(({ line, box }, rank) => ({ line, box, lift: liftOf(line.k, rank), half: line.w / 2 }));
  const topAt = (x: number, y: number): number => {
    let lift = 0;
    for (const s of strips) {
      const [x0, y0, x1, y1] = s.box;
      const r = s.half + 0.2;
      if (s.lift <= lift || x < x0 - r || x > x1 + r || y < y0 - r || y > y1 + r) continue;
      lift = Math.max(lift, s.lift * smoothstep((s.half + 0.12 - distToPath(x, y, s.line.p, false)) / 0.16));
    }
    return world.overDecks(x, y, heightAt(x, y) + lift);
  };
  const floorAt = (x: number, y: number): number => {
    const top = topAt(x, y);
    // Whoever has to step into the water stands on the bottom of the shallows.
    return world.waterDistance(x, y) < 0 && top - heightAt(x, y) < 0.05 ? top - Math.min(0.3, facet(depth, x, y) ?? 0) : top;
  };

  const shore = shoreMap(world);
  return {
    land: { ...finish(land, landColor), tint: Float32Array.from(tint) },
    bed: finish(bed, bedColor),
    water: { ...finish(water, waterColor), wet: Float32Array.from(wet) },
    shore,
    turf: turfMap(world, shore),
    ribbons: ribbons(world, heightAt),
    heightAt, topAt, floorAt, bedAt,
  };
}

/** Depth of the water `d` metres from the bank, with humps and hollows further out. */
function depthAt(d: number, x: number, y: number): number {
  if (d < 0.05) return 0.1;
  const humps = (noise2(x / 6, y / 6, 41) * 0.8 + (hash2(Math.round(x * 3), Math.round(y * 3), 43) - 0.5) * 0.7) * smoothstep((d - 1) / 4);
  return Math.max(0.2, 0.32 * smoothstep(d / 0.7) + 2.7 * (1 - Math.exp(-Math.max(0, d - 0.5) / 5)) + humps);
}

/** Overlapping strips would flicker, so each lies a hair above the one before. Roads cover the ends of footpaths. */
const liftOf = (kind: string, rank: number) => 0.1 + (kind === "road" ? 0.02 : 0) + (rank % 5) * 0.004;
/** Borders lie below all the surfaces, so that no line crosses a junction. */
const BORDER_DROP = 0.045;

function shoreMap(world: HoleWorld): ShoreMap {
  const [x0, y0, x1, y1] = world.view;
  const x = Math.floor(x0) - 12;
  const y = Math.floor(y0) - 12;
  const w = Math.ceil(x1) + 12 - x;
  const h = Math.ceil(y1) + 12 - y;
  const data = new Uint8Array(w * h);
  // Two water areas that touch are one piece of water: no land behind the edge, no foam.
  const waters = world.shapes.filter((s) => s.area.k === "water").map((s) => s.box);
  const seam = (px: number, py: number, reach: number) => {
    let near = 0;
    for (const b of waters) if (px > b[0] - 3 && px < b[2] + 3 && py > b[1] - 3 && py < b[3] + 3) near++;
    if (near < 2) return false;
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2;
      if (world.exactSurface(px + Math.cos(a) * reach, py + Math.sin(a) * reach) !== Surf.Water) return false;
    }
    return true;
  };
  const at = (px: number, py: number) => {
    const d = world.waterDistance(px, py);
    if (d > -2.8 && d < 0.5 && seam(px, py, Math.abs(d) + 0.9)) return 255;
    return Math.max(0, Math.min(255, Math.round((2 - d) * SHORE_SCALE)));
  };
  const CELL = 8;
  // Whole blocks far from any bank need a single look only.
  for (let j = 0; j < h; j += CELL)
    for (let i = 0; i < w; i += CELL) {
      const d = world.waterDistance(x + i + CELL / 2, y + j + CELL / 2);
      const flat = d > 8.5 ? 0 : d < -14 ? 255 : -1;
      for (let v = j; v < Math.min(h, j + CELL); v++)
        for (let u = i; u < Math.min(w, i + CELL); u++)
          data[v * w + u] = flat >= 0 ? flat : at(x + u, y + v);
    }
  return { data, w, h, x, y };
}

/** Signed distances to the edges of everything that is mown or raked, four bytes for each metre of the shore map. */
function turfMap(world: HoleWorld, { w, h, x, y }: ShoreMap): Uint8Array {
  const data = new Uint8Array(w * h * 4).fill(255);
  const CELL = 8;
  const reach = 127 / TURF_SCALE;
  const byte = (d: number) => Math.max(0, Math.min(255, Math.round(128 + d * TURF_SCALE)));
  const at = [0, 0, 0, 0];
  for (let j = 0; j < h; j += CELL)
    for (let i = 0; i < w; i += CELL) {
      world.turfDistances(x + i + CELL / 2, y + j + CELL / 2, at);
      // Whole blocks far from any edge need a single look only.
      const even = at.every((d) => Math.abs(d) > reach + CELL * 0.71);
      if (even && at.every((d) => d > 0)) continue;
      for (let v = j; v < Math.min(h, j + CELL); v++)
        for (let u = i; u < Math.min(w, i + CELL); u++) {
          if (!even) world.turfDistances(x + u, y + v, at);
          for (let k = 0; k < 4; k++) data[(v * w + u) * 4 + k] = byte(at[k]);
        }
    }
  return data;
}

/** Footpaths and roads: narrow strips laid on top of the facets, with a lighter border. */
function ribbons(world: HoleWorld, heightAt: (x: number, y: number) => number): FlatMesh {
  const pos: number[] = [];
  const col: number[] = [];
  const [x0, y0, x1, y1] = world.view;
  const rails = world.course.lines.filter((l) => l.k === "rail");
  const lines = [...world.paths.map((p) => p.line), ...rails].map((l, rank) => ({ l, rank })).filter(({ l }) => {
    const b = ringBox(l.p);
    return b[0] < x1 && b[2] > x0 && b[1] < y1 && b[3] > y0;
  });
  lines.forEach(({ l, rank }) => {
    const pts = resample(l.p, l.k === "path" ? 2.4 : 3.6, false);
    const half = l.w / 2;
    const rail = l.k === "rail";
    const lift = liftOf(l.k, rank);
    const inner = half - Math.min(0.32, l.w * 0.13);
    const layers = rail
      ? [{ cuts: [-half, -0.82, -0.62, 0.62, 0.82, half], tones: [EDGE.rail, STEEL, RIBBON.rail, STEEL, EDGE.rail], up: lift }]
      : [{ cuts: [-half, 0, half], tones: [EDGE[l.k], EDGE[l.k]], up: lift - BORDER_DROP }, { cuts: [-inner, 0, inner], tones: [RIBBON[l.k], RIBBON[l.k]], up: lift }];
    const face = (corners: Vec2[], up: number, c: RGB) => {
      for (const q of corners) {
        pos.push(q[0], heightAt(q[0], q[1]) + up, -q[1]);
        col.push(...c);
      }
    };
    /** Half a disc that closes an open end; `way` leads out of the path. */
    const cap = (p: Vec2, way: Vec2) => {
      const turn = Math.atan2(way[1], way[0]) - Math.PI / 2;
      for (const { cuts, tones, up } of layers) {
        const r = cuts[cuts.length - 1];
        const at = (k: number): Vec2 => [p[0] + Math.cos(turn + (k / 6) * Math.PI) * r, p[1] + Math.sin(turn + (k / 6) * Math.PI) * r];
        for (let k = 0; k < 6; k++) face([p, at(k), at(k + 1)], up, tones[0]);
      }
    };
    let prev: Vec2[][] | null = null;
    pts.forEach((p, i) => {
      const off = p[0] < x0 || p[0] > x1 || p[1] < y0 || p[1] > y1 || world.lineDistance(p[0], p[1]) > 170;
      // Over water there are bridges, those of the railway included.
      if (off || (world.waterAreaDistance(p[0], p[1]) < 0 && (l.k === "rail" || world.deckAt(p[0], p[1]) !== null))) return void (prev = null);
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / len;
      const ny = (b[0] - a[0]) / len;
      if (!rail && i === 0) cap(p, [a[0] - b[0], a[1] - b[1]]);
      if (!rail && i === pts.length - 1) cap(p, [b[0] - a[0], b[1] - a[1]]);
      const cur = layers.map(({ cuts }) => cuts.map((c): Vec2 => [p[0] + nx * c, p[1] + ny * c]));
      if (prev) {
        const f = 0.97 + hash2(Math.round(p[0] * 5), Math.round(p[1] * 5)) * 0.05;
        for (const [n, { tones, up }] of layers.entries()) {
          const [from, to] = [prev[n], cur[n]];
          tones.forEach((tone, k) => face([from[k], to[k + 1], from[k + 1], from[k], to[k], to[k + 1]], up, n || rail ? shade(tone, f) : tone));
        }
      }
      prev = cur;
    });
  });
  return finish(pos, col);
}

/** Computes one normal per face, always pointing up. */
export function finish(pos: number[], col: number[]): FlatMesh {
  const position = Float32Array.from(pos);
  const normal = new Float32Array(position.length);
  for (let i = 0; i < position.length; i += 9) {
    const ux = position[i + 3] - position[i];
    const uy = position[i + 4] - position[i + 1];
    const uz = position[i + 5] - position[i + 2];
    const vx = position[i + 6] - position[i];
    const vy = position[i + 7] - position[i + 1];
    const vz = position[i + 8] - position[i + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    for (let k = 0; k < 9; k += 3) {
      normal[i + k] = nx / len;
      normal[i + k + 1] = ny / len;
      normal[i + k + 2] = nz / len;
    }
  }
  return { position, normal, color: Float32Array.from(col) };
}

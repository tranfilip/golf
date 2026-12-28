/**
 * Turns data/osm/<id>.geojson (raw OpenStreetMap features) and data/config/<id>.json
 * (hole order, par, manual estimates) into the course files the game loads:
 *
 *   public/courses/<id>.json        full geometry
 *   src/game/course/index.json      summary for the home screen
 *
 *   npm run courses:build
 *
 * Hole lines come from OSM (golf=hole). A hole in the config can pick its line with
 * "osm", either by name or by id ("way/123"), which is needed when a club has several
 * loops or a line for each tee. A list of them is one way: the line from the tee, then
 * the one that it runs into. Without that the ref counts, provided that every hole is
 * mapped. Otherwise the line in the config is used. A par in the config wins over OSM.
 * Greens, fairways, bunkers and tees that OSM lacks are drawn around the hole line, but
 * only for courses marked "estimated". Whatever is mapped stays as it is. "bunkers" in
 * the config are traced from pictures and replace the invented ones, an empty list says
 * that all of them are mapped. "greens" and "water" are traced as well and add to what is
 * mapped, "outline" adds the parts of the course that the mapped boundary leaves out.
 *
 * The land comes from data/dem, see lib-heights.ts: tees, greens and ponds are laid onto the measured heights. Where OSM has
 * a coastline, the sea lies behind it at height zero, and "cliffs" says that the land breaks off there. Fences, the
 * clubhouse, the wider coast and the woods on the hills come from data/around. Nothing stands where the map has nothing.
 */
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import type { Area, AreaKind, CourseData, CourseLine, CourseSummary, Fence, HoleData, Landscape, Paving, Ring } from "../src/game/course/types.ts";
import { pavingOf } from "../src/game/course/types.ts";
import {
  boxesTouch, dist, distToLine, distToPath, inArea, inRing, lineLength, noise2, pointOnLine, resample, ringArea,
  ringBox, ringCentroid, rng, stringSeed, type Box, type Vec2,
} from "../src/game/geom.ts";
import type { Around } from "./fetch-around.ts";
import type { Heights } from "./fetch-dem.ts";
import { settle } from "./lib-heights.ts";
import { seaOf } from "./lib-land.ts";
import type { Feature, FeatureCollection, Pos, Tags } from "./lib-osm.ts";
import { summaryOf } from "./lib-summary.ts";
import { stamp } from "./stamp.ts";
import { houseSolid } from "../src/game/footprints.ts";
import { gapTo } from "../src/game/solids.ts";

type Par = 3 | 4 | 5;
/** Centre, both half axes in metres and the direction of the long one in degrees. */
type Oval = [x: number, y: number, rx: number, ry: number, angle: number];
type Config = {
  id: string;
  /** Courses abroad have none, they are shown as the town and the country. */
  name?: string;
  city: string;
  /** Two capital letters, "CZ", or a part of a country, "GB-SCT". */
  country: string;
  region: string; origin: Pos;
  /** Name of the golf course in OSM or a part of it. Pieces without a name go by id, "way/123". Without any, the boundary is drawn around the holes. */
  osmCourse?: string | string[];
  /** Another course of the same resort, whose data/osm file holds this one too. */
  source?: string;
  layout: "osm" | "estimated";
  /** Landscape other than the Czech one. */
  theme?: Landscape;
  /** The land breaks off at the coast, although the heights that were measured there look like a slope. */
  cliffs?: true;
  /** Flat country where whatever sticks out of the surface model are trees that the map lacks. */
  flat?: true;
  /** Building in OSM that is the clubhouse, where no tag says so, or its place in metres where the map lacks it. */
  clubhouse?: string | Vec2;
  /** Parts of the course that the boundary in OSM leaves out. One that reaches over the boundary is joined with it. */
  outline?: Vec2[][];
  /** Mostly spruces instead of broadleaved trees. */
  highland?: boolean;
  /** Traced shapes that OSM lacks. */
  bunkers?: Oval[];
  greens?: Oval[];
  water?: Vec2[][];
  /** `tee` picks a tee in front of the one where the line in OSM begins. */
  holes: { par?: Par; line?: Vec2[]; osm?: string | string[]; tee?: Vec2 }[];
};

/** Metres from the edge of the map to the end of the sea. */
const SEA_VIEW = 7800;
/** Metres in one floor of a house. Above the uppermost one is a little more wall. */
const FLOOR = 3;

const round1 = (v: number) => Math.round(v * 10) / 10;
const root = new URL("../", import.meta.url);

function areaKind(t: Tags): AreaKind | null {
  switch (t.golf) {
    case "fairway": case "driving_range": return "fairway";
    case "green": case "tee": case "bunker": return t.golf;
    case "water_hazard": case "lateral_water_hazard": return "water";
  }
  if (t.natural === "water" || t.landuse === "basin" || t.landuse === "reservoir") return "water";
  if (t.waterway === "riverbank" || t.waterway === "dock") return "water";
  if (t.natural === "wood" || t.landuse === "forest") return "forest";
  if (t.natural === "scrub") return "scrub";
  if (t.natural === "wetland") return "wetland";
  if (t.landuse === "farmland") return "field";
  if (t.amenity === "parking") return "parking";
  return null;
}

/** Height of a house: as mapped, by its floors, or else what is usual for one of its size. */
function tallness(t: Tags, area: number): number {
  const height = Number.parseFloat(t.height);
  if (height > 0) return height;
  const floors = Number.parseFloat(t["building:levels"]);
  if (floors > 0) return FLOOR * floors + 0.4;
  if (/^(garage|garages|shed|carport|roof|hut|kiosk|greenhouse|service)$/.test(t.building)) return 2.8;
  return 3.2 + Math.min(9, Math.sqrt(area) * 0.22);
}

/** What a way is made of: its surface as mapped, else its quality, else what is usual for one of its kind. */
function paving(t: Tags): Paving | null {
  const surface = (t.surface ?? "").split(/[;:]/)[0];
  if (/^(asphalt|chipseal|concrete|paved|paving_stones|sett|unhewn_cobblestone|cobblestone|bricks?|metal|rubber|tartan|acrylic)$/.test(surface)) return "hard";
  if (/^(gravel|fine_gravel|compacted|pebblestone|unpaved|stone|rock)$/.test(surface)) return "gravel";
  if (/^(dirt|ground|earth|mud|sand|woodchips)$/.test(surface)) return "dirt";
  if (/^(grass|grass_paver)$/.test(surface)) return "grass";
  if (surface === "wood") return "wood";
  if (t.tracktype) return t.tracktype === "grade1" ? "hard" : t.tracktype === "grade2" ? "gravel" : "dirt";
  return t.highway === "bridleway" || (t.highway === "path" && !t.golf) ? "dirt" : null;
}

function lineKind(t: Tags): Pick<CourseLine, "k" | "w" | "s"> | null {
  if (t.tunnel && t.tunnel !== "no") return null;
  if (t.waterway && /^(stream|ditch|canal|river|drain)$/.test(t.waterway)) return { k: "stream", w: 2.6 };
  if (t.railway) return { k: "rail", w: 3.4 };
  if (!t.highway) return null;
  if (/^(path|footway|track|cycleway|pedestrian|bridleway|steps)$/.test(t.highway)) return paved({ k: "path", w: 2.2 }, t);
  return paved({ k: "road", w: /^(service|living_street)$/.test(t.highway) ? 4 : 7 }, t);
}

/** Adds what the way is made of, unless it is the usual thing. */
function paved(line: Pick<CourseLine, "k" | "w">, t: Tags): Pick<CourseLine, "k" | "w" | "s"> {
  const s = paving(t);
  return s && s !== pavingOf(line) ? { ...line, s } : line;
}

/** Sutherland–Hodgman against an axis aligned box. */
function clipRing(ring: Vec2[], [x0, y0, x1, y1]: Box): Vec2[] {
  let pts = ring;
  const edges: [(p: Vec2) => boolean, (a: Vec2, b: Vec2) => Vec2][] = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  for (const [inside, cut] of edges) {
    const next: Vec2[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[i];
      if (inside(b)) {
        if (!inside(a)) next.push(cut(a, b));
        next.push(b);
      } else if (inside(a)) next.push(cut(a, b));
    }
    pts = next;
    if (!pts.length) break;
  }
  return pts;
}

/** Ramer–Douglas–Peucker. */
function simplify(pts: Vec2[], tol: number): Vec2[] {
  if (pts.length < 3) return pts;
  let worst = 0;
  let at = 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToPath(pts[i][0], pts[i][1], [a[0], a[1], b[0], b[1]], false);
    if (d > worst) [worst, at] = [d, i];
  }
  if (worst <= tol) return [a, b];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}
function simplifyRing(pts: Vec2[], tol: number): Vec2[] {
  if (pts.length < 6) return pts;
  const half = pts.length >> 1;
  const a = simplify(pts.slice(0, half + 1), tol);
  const b = simplify([...pts.slice(half), pts[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

const flat = (pts: readonly Vec2[]): Ring => pts.flatMap((p) => [round1(p[0]), round1(p[1])]);
/** The points of a ring. */
const points = (r: Ring): Vec2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]]);

/** Simplifies a coast, the more the further it is from the course. */
function thinOut(pts: Vec2[], [x0, y0, x1, y1]: Box): Vec2[] {
  const off = ([x, y]: Vec2) => Math.max(x0 - x, x - x1, y0 - y, y - y1, 0);
  const tolerance = (p: Vec2) => (off(p) < 1 ? 1 : 4 + off(p) * 0.006);
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length; ) {
    const tol = tolerance(pts[i]);
    let j = i + 1;
    while (j < pts.length && tolerance(pts[j]) < tol * 1.6 && tolerance(pts[j]) > tol / 1.6) j++;
    out.push(...simplify(pts.slice(i, j), tol));
    i = j;
  }
  return out;
}

/** Rounds the corners of a closed ring. */
function chaikin(pts: Vec2[], closed = true): Vec2[] {
  const out: Vec2[] = [];
  const n = pts.length;
  if (!closed) out.push(pts[0]);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

function blob(c: Vec2, rx: number, ry: number, angle: number, rand: () => number, wobble = 0.16): Vec2[] {
  const p1 = rand() * 6.28;
  const p2 = rand() * 6.28;
  return Array.from({ length: 18 }, (_, i) => {
    const t = (i / 18) * Math.PI * 2;
    const f = 1 + wobble * Math.sin(2 * t + p1) + wobble * 0.6 * Math.sin(3 * t + p2);
    const x = Math.cos(t) * rx * f;
    const y = Math.sin(t) * ry * f;
    return [c[0] + x * Math.cos(angle) - y * Math.sin(angle), c[1] + x * Math.sin(angle) + y * Math.cos(angle)];
  });
}

function teeBox(line: readonly Vec2[]): Vec2[] {
  const [a, b] = line;
  const len = dist(a, b);
  const u: Vec2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const at = (f: number, s: number): Vec2 => [a[0] + u[0] * f - u[1] * s, a[1] + u[1] * f + u[0] * s];
  return [at(-6, -4), at(5, -4), at(5, 4), at(-6, 4)];
}

/** Fairway, green and bunkers for a hole that OSM does not have. */
function drawHole(line: Vec2[], par: number, rand: () => number): { k: AreaKind; pts: Vec2[] }[] {
  const out: { k: AreaKind; pts: Vec2[] }[] = [];
  const smooth = chaikin(chaikin(line, false), false);
  const total = lineLength(smooth);
  const end = smooth[smooth.length - 1];
  const before = pointOnLine(smooth, total - 25);
  const angle = Math.atan2(end[1] - before[1], end[0] - before[0]);
  const side = (d: number, s: number): Vec2 => {
    const p = pointOnLine(smooth, d);
    const q = pointOnLine(smooth, Math.min(total, d + 2));
    const r = pointOnLine(smooth, Math.max(0, d - 2));
    const len = dist(q, r) || 1;
    return [p[0] - ((q[1] - r[1]) / len) * s, p[1] + ((q[0] - r[0]) / len) * s];
  };

  out.push({ k: "green", pts: blob(end, 14 + rand() * 4, 10.5 + rand() * 3, angle + (rand() - 0.5), rand) });

  const from = par === 3 ? total * 0.66 : Math.max(70, total * (par === 5 ? 0.2 : 0.27));
  const to = total - 19;
  const base = par === 3 ? 8 : 15 + rand() * 3;
  const seed = Math.floor(rand() * 1e6);
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  const steps = Math.max(4, Math.round((to - from) / 12));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cap = Math.min(1, 0.45 + Math.sin(Math.PI * Math.min(t * 5, (1 - t) * 5, 0.5)) * 0.55);
    const w = (k: number) => base * cap * (1 + 0.28 * noise2(i * 0.42 + k * 50, 0.5, seed));
    left.push(side(from + (to - from) * t, w(0)));
    right.push(side(from + (to - from) * t, -w(1)));
  }
  out.push({ k: "fairway", pts: chaikin([...left, ...right.reverse()]) });

  const greenside = par === 3 ? 2 : 1 + Math.round(rand());
  let s = rand() < 0.5 ? 1 : -1;
  for (let i = 0; i < greenside; i++, s = -s) {
    const c = side(total - 6 - rand() * 8, s * (19 + rand() * 3));
    out.push({ k: "bunker", pts: blob(c, 6.5 + rand() * 2.5, 3.8 + rand(), angle + s * 0.3, rand, 0.22) });
  }
  if (par > 3) {
    const landing = par === 5 && rand() < 0.6 ? [205, total - 95] : [200];
    for (const d of landing)
      if (d < total - 60) out.push({ k: "bunker", pts: blob(side(d + rand() * 14, s * (base + 5)), 7.5, 4.2, angle, rand, 0.22) });
  }
  return out;
}

/**
 * Two holes can end on one large green, each of them keeps its pin on its own side: near the end of its line.
 * With `ponds` the pin stays on the half of the green that is farther from the water.
 */
function pickPin(rings: Ring[], rand: () => number, side?: Vec2, ponds: Area[] = []): Vec2 {
  const [x0, y0, x1, y1] = ringBox(rings[0]);
  const spots: { p: Vec2; d: number }[] = [];
  for (let x = x0; x <= x1; x += 1)
    for (let y = y0; y <= y1; y += 1)
      if (inArea(x, y, rings) && (!side || dist([x, y], side) < 14)) spots.push({ p: [x, y], d: Math.min(...rings.map((r) => distToPath(x, y, r, true))) });
  const deepest = Math.max(...spots.map((s) => s.d));
  let good = spots.filter((s) => s.d >= Math.min(4.5, deepest * 0.75));
  const close = ponds.filter((a) => distToPath(...ringCentroid(rings[0]), a.r[0], true) < 60);
  if (close.length) {
    const dry = new Map(good.map((s) => [s, Math.min(20, ...close.map((a) => distToPath(...s.p, a.r[0], true)))]));
    const middle = [...dry.values()].sort((a, b) => a - b)[good.length >> 1];
    good = good.filter((s) => dry.get(s)! >= middle);
  }
  return good[Math.floor(rand() * good.length)].p;
}

function hull(pts: Vec2[]): Vec2[] {
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Vec2[]) => {
    const out: Vec2[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Outer edge of a ring joined with a patch that reaches over it in one place. A bay behind the patch is filled. */
function join(ring: Vec2[], patch: Vec2[]): Vec2[] {
  const dense = (r: Vec2[]) => resample(flat(r), 1, true);
  /** The stretches of a ring that lie outside of the other one. */
  const outside = (pts: Vec2[], other: Ring): Vec2[][] => {
    const n = pts.length;
    const out = pts.map((p) => !inRing(p[0], p[1], other));
    return out.flatMap((o, start) => {
      if (!o || out[(start + n - 1) % n]) return [];
      const row: Vec2[] = [];
      for (let i = start; out[i % n]; i++) row.push(pts[i % n]);
      return [row];
    });
  };
  const kept = outside(dense(ring), flat(patch)).reduce((a, b) => (b.length > a.length ? b : a));
  const [first, last] = [kept[0], kept[kept.length - 1]];
  const gap = (e: Vec2[]) => dist(last, e[0]) + dist(first, e[e.length - 1]);
  const edge = outside(dense(patch), flat(ring))
    .flatMap((e) => [e, [...e].reverse()])
    .reduce((a, b) => (gap(b) < gap(a) ? b : a));
  return simplifyRing([...kept, ...edge], 0.8);
}

/** Side of a square of the grid on which a boundary is drawn, and how far around the holes it runs. */
const CELL = 8;
const YARD = 62;
/** A beach below cliffs lies this high above the sea. */
const STRAND = 1;
/** Boundary around all the holes, for a course that has none in OSM. It never goes further than the beach. */
function drawOutline(lines: readonly Vec2[][], sea: readonly Area[]): Vec2[] {
  const [x0, y0, x1, y1] = ringBox(lines.flat(2));
  const n = (v: number) => Math.ceil((v + 2 * YARD) / CELL) + 3;
  const [w, h] = [n(x1 - x0), n(y1 - y0)];
  const at = (i: number, j: number): Vec2 => [x0 - YARD - CELL + i * CELL, y0 - YARD - CELL + j * CELL];
  const on = new Uint8Array(w * h);
  for (let j = 1; j < h - 1; j++)
    for (let i = 1; i < w - 1; i++) {
      const p = at(i, j);
      if (lines.some((l) => distToLine(p, l) < YARD) && !sea.some((a) => inArea(p[0], p[1], a.r))) on[j * w + i] = 1;
    }
  // Along the outer edge of the squares, with the course on the left. The first one from the south west has nothing below it.
  const first = on.indexOf(1);
  const is = (x: number, y: number) => on[y * w + x] === 1;
  const ring: Vec2[] = [];
  let [x, y, dx, dy] = [first % w, Math.floor(first / w), 1, 0];
  const [sx, sy] = [x, y];
  do {
    ring.push([at(x, y)[0] - CELL / 2, at(x, y)[1] - CELL / 2]);
    [x, y] = [x + dx, y + dy];
    // The squares ahead on the left and on the right of this corner.
    const left = is(x + (dx - dy - 1) / 2, y + (dy + dx - 1) / 2);
    const right = is(x + (dx + dy - 1) / 2, y + (dy - dx - 1) / 2);
    if (right) [dx, dy] = [dy, -dx];
    else if (!left) [dx, dy] = [-dy, dx];
  } while (x !== sx || y !== sy);
  return simplifyRing(chaikin(simplifyRing(ring, CELL * 0.8)), 1);
}

/** The mapped boundary sometimes cuts off a tee or a bend of a hole. The course reaches at least 12 m around the way. */
function widen(outline: Ring[], line: readonly Vec2[]): void {
  const pts = resample(line.flat(), 3, false);
  const inside = (p: Vec2) => outline.some((r) => inRing(p[0], p[1], r));
  const far = (p: Vec2) => !inside(p) && Math.min(...outline.map((r) => distToPath(p[0], p[1], r, true))) > 4;
  for (let i = 0; i < pts.length; i++) {
    if (inside(pts[i])) continue;
    let j = i;
    while (j + 1 < pts.length && !inside(pts[j + 1])) j++;
    const run = pts.slice(Math.max(0, i - 1), j + 2);
    if (run.some(far)) {
      const patch = hull(run.flatMap((p) => Array.from({ length: 16 }, (_, k): Vec2 => [
        p[0] + 12 * Math.cos((k * Math.PI) / 8), p[1] + 12 * Math.sin((k * Math.PI) / 8),
      ])));
      const at = run[0] && inside(run[0]) ? run[0] : run[run.length - 1];
      const k = outline.findIndex((r) => inRing(at[0], at[1], r));
      if (k < 0) throw new Error("a hole lies outside of the course");
      outline[k] = flat(join(points(outline[k]), patch));
    }
    i = j;
  }
}

/** Streams run in a pipe under the greens, even where OSM does not say so. */
function pipe(line: CourseLine, greens: Area[]): CourseLine[] {
  if (line.k !== "stream") return [line];
  const near = greens.filter((a) => boxesTouch(ringBox(a.r[0]), ringBox(line.p)));
  const under = (p: Vec2) => near.some((a) => inArea(p[0], p[1], a.r));
  const pts = resample(line.p, 1.5, false);
  if (!near.length || !pts.some(under)) return [line];
  const covered = (p: Vec2) => under(p) || near.some((a) => distToPath(p[0], p[1], a.r[0], true) < 6);
  const out: CourseLine[] = [];
  let run: Vec2[] = [];
  const close = () => {
    if (run.length > 3) out.push({ ...line, p: flat(simplify(run, 0.4)) });
    run = [];
  };
  for (const p of pts) covered(p) ? close() : run.push(p);
  close();
  return out;
}

type Walls = { id: string; r: Ring; h: number };
type Club = { at: Vec2; walls?: Walls };
/** The real clubhouse: the one that the config names, or else the one with the tag, the closest to the first tee if there are several. */
function clubOf(cfg: Config, around: Around, buildings: readonly Walls[], toLocal: (p: Pos) => Vec2, holes: readonly HoleData[]): Club | undefined {
  const wish = cfg.clubhouse;
  if (Array.isArray(wish)) return { at: wish };
  const tagged = wish ? [wish] : around.clubs.filter((f) => f.properties.golf === "clubhouse" || f.properties.building === "clubhouse").map((f) => f.id);
  const found = tagged.flatMap((id): Club[] => {
    const walls = buildings.find((b) => b.id === id);
    if (walls) return [{ at: ringCentroid(walls.r), walls }];
    const point = around.clubs.find((f) => f.id === id)?.geometry;
    if (point?.type !== "Point") return [];
    // A sign on the door: the house around it is meant.
    const at = toLocal(point.coordinates);
    const home = buildings.find((b) => inRing(...at, b.r) || distToPath(...at, b.r, true) < 6);
    return [home ? { at: ringCentroid(home.r), walls: home } : { at }];
  });
  if (wish && !found.length) throw new Error(`${cfg.id}: no building "${wish}" near the holes`);
  const far = (c: Club) => dist(c.at, holes[0].line[0]) + 0.25 * dist(c.at, holes[holes.length - 1].pin);
  return found.sort((a, b) => far(a) - far(b))[0];
}

/** Square metres up to which the clubhouse of the game can pass for the real one. */
const COSY = 420;
/** The clubhouse of the game in place of the real one, turned the same way with its terrace towards the course. Undefined where it does not fit. */
function standIn({ at, walls }: Club, course: readonly Vec2[], buildings: readonly Walls[], areas: readonly Area[], ways: readonly CourseLine[]): CourseData["clubhouse"] {
  if (walls && Math.abs(ringArea(walls.r)) > COSY) return undefined;
  const middle: Vec2 = [(course[0][0] + course[1][0]) / 2, (course[0][1] + course[1][1]) / 2];
  const towards = Math.atan2(middle[1] - at[1], middle[0] - at[0]);
  let yaw = towards;
  if (walls) {
    // Its longest wall gives the direction.
    const r = points(walls.r);
    const [a, b] = r.map((p, i) => [p, r[(i + 1) % r.length]] as const).reduce((s, t) => (dist(...t) > dist(...s) ? t : s));
    const along = Math.atan2(b[1] - a[1], b[0] - a[0]);
    yaw = [along + Math.PI / 2, along - Math.PI / 2].reduce((s, t) => (Math.cos(t - towards) > Math.cos(s - towards) ? t : s));
  }
  const house = { x: round1(at[0]), y: round1(at[1]), yaw: Math.round(yaw * 1000) / 1000 };
  const solid = houseSolid(house);
  const reached = (r: Ring, room: number, closed: boolean) => resample(r, 1, closed).some(([x, y]) => gapTo(solid, x, y) < room);
  const clash = buildings.some((b) => b !== walls && reached(b.r, 0.5, true)) || ways.some((l) => reached(l.p, l.w / 2 + 0.8, false)) ||
    areas.some((a) => ["green", "tee", "bunker", "fairway", "water"].includes(a.k) && (reached(a.r[0], 2, true) || inArea(...at, a.r)));
  return clash ? undefined : house;
}

/** Metres between two gates in a fence on the course, and how wide they are. */
const FENCE = 26;
const GATE = 5.4;
type Yard = { near(p: Vec2): number; keepOff: readonly Area[]; ways: readonly CourseLine[]; walls: readonly Walls[]; house?: CourseData["clubhouse"]; outline: readonly Ring[] };
/** A fence of the map without the parts that would stand in the way: across paths, on anything that is played on, in a house. On the course it has gates, so that nobody is ever shut in. */
function fenced({ properties: t, geometry: g }: Feature, toLocal: (p: Pos) => Vec2, { near, keepOff, ways, walls, house, outline }: Yard): Fence[] {
  const lines = g.type === "LineString" ? [g.coordinates] : g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates.flat() : [];
  const k = t.barrier === "hedge" ? "hedge" : /wall/.test(t.barrier) ? "wall" : "fence";
  const solid = house && houseSolid(house);
  const barred = (p: Vec2) =>
    near(p) > 190 || near(p) < 14 || (solid && gapTo(solid, ...p) < 1.5) ||
    keepOff.some((a) => inArea(...p, a.r) || a.r.some((r) => distToPath(...p, r, true) < (a.k === "green" || a.k === "tee" ? 6 : 3))) ||
    ways.some((l) => distToPath(...p, l.p, false) < l.w / 2 + 1.7) || walls.some((b) => inRing(...p, b.r) || distToPath(...p, b.r, true) < 0.7);
  const onCourse = (p: Vec2) => outline.some((r) => inRing(...p, r) || distToPath(...p, r, true) < 6);
  return lines.flatMap((l) => {
    const out: Fence[] = [];
    let run: Vec2[] = [];
    const close = () => {
      if (run.length > 3) out.push({ k, p: flat(simplify(run, 0.25)) });
      run = [];
    };
    const way = resample(flat(l.map(toLocal)), 1, false);
    way.forEach((p, i) => {
      if (barred(p) || (onCourse(p) && i % FENCE < GATE)) close();
      else run.push(p);
    });
    close();
    return out;
  });
}

/** Is there a mown strip along the way from the landing area to the green? */
function hasFairway(line: readonly Vec2[], fairways: Area[]): boolean {
  const total = lineLength(line);
  let hits = 0;
  let count = 0;
  for (let d = total * 0.3; d < total - 25; d += 10, count++) {
    const p = pointOnLine(line, d);
    if (fairways.some((a) => inArea(p[0], p[1], a.r) || distToPath(p[0], p[1], a.r[0], true) < 10)) hits++;
  }
  return hits > count * 0.3;
}

/** Where a line from another tee meets the main one, the way goes on along the main one. */
function follow(way: Vec2[], main: Vec2[]): Vec2[] {
  const end = way[way.length - 1];
  let at = 1;
  let gap = Infinity;
  for (let i = 1; i < main.length; i++) {
    const d = distToPath(end[0], end[1], [...main[i - 1], ...main[i]], false);
    if (d < gap - 0.01) [at, gap] = [i, d];
  }
  if (gap > 5) throw new Error(`a line ends ${Math.round(gap)} m away from the one that it should run into`);
  return [...way, ...main.slice(at).filter((p) => dist(p, end) > 1)];
}

function build(cfg: Config, src: FeatureCollection, dem: Heights, around: Around): CourseData {
  const [lon0, lat0] = cfg.origin;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const toLocal = (p: Pos): Vec2 => [(p[0] - lon0) * kx, (p[1] - lat0) * 111200];
  const rand = rng(stringSeed(cfg.id));

  const byId = new Map<string, { par?: Par; line: Vec2[] }>();
  for (const f of src.features)
    if (f.properties.golf === "hole" && f.geometry.type === "LineString") {
      const par = Number(f.properties.par);
      byId.set(f.id, {
        par: par === 3 || par === 4 || par === 5 ? par : undefined,
        line: simplify(f.geometry.coordinates.map(toLocal), 0.6),
      });
    }

  const all = cfg.holes.flatMap((h) => h.line ?? [h.osm ?? []].flat().flatMap((id) => byId.get(id)?.line ?? []));
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const frame: Box = [Math.min(...xs) - 330, Math.min(...ys) - 330, Math.max(...xs) + 330, Math.max(...ys) + 330];

  const rings = (pos: Pos[][]) => pos.map((r) => clipRing(r.slice(0, -1).map(toLocal), frame)).filter((r) => r.length > 2);
  const polygons = (f: Feature): Vec2[][][] =>
    f.geometry.type === "Polygon"
      ? [rings(f.geometry.coordinates)]
      : f.geometry.type === "MultiPolygon"
        ? f.geometry.coordinates.map(rings)
        : [];

  // The sea reaches to the horizon, all else only as far as it can be seen.
  const horizon: Box = [frame[0] - SEA_VIEW, frame[1] - SEA_VIEW, frame[2] + SEA_VIEW, frame[3] + SEA_VIEW];
  const sea = seaOf(around.coast ?? [], horizon).map((r): Area => ({ k: "water", r: r.map((q) => flat(thinOut(q, frame))).filter((q) => q.length >= 6), z: 0 }));

  const wanted = [cfg.osmCourse ?? []].flat();
  const course = src.features.filter(
    (f) => f.properties.leisure === "golf_course" && wanted.some((w) => f.id === w || f.properties.name?.includes(w)),
  );
  if (!course.length && wanted.length) throw new Error(`${cfg.id}: no golf course called "${cfg.osmCourse}" in the source data`);
  const outline = course.flatMap(polygons).filter((p) => p.length).map((p) => flat(simplifyRing(p[0], 0.8)));
  if (!wanted.length) {
    console.log(`${cfg.id}: no boundary in the source data, it is drawn around the holes`);
    outline.push(flat(drawOutline(cfg.holes.flatMap((h) => [h.osm ?? []].flat().flatMap((id) => (byId.has(id) ? [byId.get(id)!.line] : []))), sea)));
  }
  for (const part of cfg.outline ?? []) {
    const k = outline.findIndex((r) => part.some((p) => inRing(p[0], p[1], r)));
    if (k < 0) outline.push(flat(part));
    else outline[k] = flat(join(points(outline[k]), part));
  }

  const areas: Area[] = [];
  const rivers = new Set<Area>();
  const lines: CourseLine[] = [];
  const rows: { pts: Vec2[]; kind: number }[] = [];
  const singles: { p: Vec2; kind: number }[] = [];
  const buildings: { id: string; r: Ring; h: number }[] = [];
  /** Heather and gorse, bushes grow there. */
  const heaths: Vec2[][][] = [];
  /** Grass that is mapped as rough, and the heaths. Nothing here has to know about them, they only tell the game where the grass is tall. */
  const grasses: Area[] = [];
  const byRef = new Map<number, { par: number; line: Vec2[] }>();
  const byName = new Map<string, Vec2[]>();
  const conifer = (t: Tags) => (t.leaf_type === "needleleaved" ? 0 : 1);

  for (const f of src.features) {
    const t = f.properties;
    const g = f.geometry;
    if (g.type === "Point") {
      if (t.natural === "tree") singles.push({ p: toLocal(g.coordinates), kind: conifer(t) });
      continue;
    }
    if (g.type === "LineString") {
      const pts = simplify(g.coordinates.map(toLocal), 0.6);
      if (t.golf === "hole") {
        // Back tees often stand right on the mapped boundary, so look at the whole line.
        if (!pts.some((p) => outline.some((r) => inRing(p[0], p[1], r)))) continue;
        if (t.name) byName.set(t.name, pts);
        if (Number(t.ref) > 0 && [3, 4, 5].includes(Number(t.par))) byRef.set(Number(t.ref), { par: Number(t.par), line: pts });
      } else if (t.natural === "tree_row") rows.push({ pts, kind: conifer(t) });
      else {
        const kind = lineKind(t);
        if (kind) lines.push({ ...kind, p: flat(pts) });
      }
      continue;
    }
    for (const poly of polygons(f)) {
      if (!poly.length) continue;
      if (t.building) {
        const r = flat(simplifyRing(poly[0], 0.5));
        if (Math.abs(ringArea(r)) > 14) buildings.push({ id: f.id, r, h: tallness(t, Math.abs(ringArea(r))) });
        continue;
      }
      if (t.golf === "rough" || (cfg.theme && t.natural === "heath")) {
        if (t.golf !== "rough") heaths.push(poly);
        const r = poly.map((q) => flat(simplifyRing(q, 1.5))).filter((q) => q.length >= 6);
        if (r.length && Math.abs(ringArea(r[0])) > 60) grasses.push({ k: t.golf === "rough" ? "rough" : "heath", r });
        continue;
      }
      const k = areaKind(t) ?? (cfg.theme && /^(sand|beach)$/.test(t.natural ?? "") ? "sand" : null);
      if (!k) continue;
      // A range with holes on it is a whole practice ground, not one large fairway.
      if (t.golf === "driving_range" && cfg.holes.some((h) => h.line && inRing(...h.line[h.line.length - 1], flat(poly[0])))) continue;
      const tol = k === "green" || k === "bunker" || k === "tee" ? 0.25 : k === "fairway" || k === "water" ? 0.5 : 1.5;
      const area: Area = { k, r: poly.map((r) => flat(simplifyRing(r, tol))).filter((r) => r.length >= 6) };
      areas.push(area);
      if (/^(river|stream|canal)$/.test(t.water ?? "") || t.waterway === "riverbank") rivers.add(area);
    }
  }
  for (const pond of cfg.water ?? []) areas.push({ k: "water", r: [flat(chaikin(pond))] });
  // The mouth of a river is as high as the sea.
  const touches = (a: Area) => sea.some((s) => points(a.r[0]).some((p) => inArea(p[0], p[1], s.r) || s.r.some((r) => distToPath(p[0], p[1], r, true) < 3)));
  for (const a of areas) if (a.k === "water" && touches(a)) a.z = 0;
  // Large beaches by the sea lie below the cliffs.
  for (const a of areas) if (a.k === "sand" && cfg.cliffs && Math.abs(ringArea(a.r[0])) > 1500 && touches(a)) a.z = STRAND;
  areas.push(...sea);
  // The same pond is often mapped both as golf hazard and as water.
  const seen = new Set<string>();
  const unique = areas.filter((a) => {
    if (!a.r.length) return false;
    const c = ringCentroid(a.r[0]);
    const key = `${a.k}:${Math.round(c[0] / 2)}:${Math.round(c[1] / 2)}:${Math.round(Math.abs(ringArea(a.r[0])) / 20)}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });

  const named = cfg.holes.some((h) => h.osm);
  const complete = !named && cfg.holes.every((_, i) => byRef.has(i + 1));
  /** The mapped line of a hole, put together when it comes in pieces. */
  const mappedLine = (wish: string | string[]): { par?: Par; line?: Vec2[] } => {
    const parts = [wish].flat().map((id) => byId.get(id) ?? { par: undefined, line: byName.get(id) });
    const pieces = parts.flatMap((p) => (p.line ? [p.line] : []));
    return { par: parts.find((p) => p.par)?.par, line: pieces.length === parts.length ? pieces.reduce(follow) : undefined };
  };
  const plan = cfg.holes.map((h, i) => {
    const osm = h.osm ? mappedLine(h.osm) : complete ? byRef.get(i + 1)! : undefined;
    if (h.osm && !osm?.line) console.warn(`${cfg.id} hole ${i + 1}: "${h.osm}" is not in the source data, using the config`);
    const line = osm?.line ?? h.line;
    const par = complete ? osm!.par : (h.par ?? osm?.par);
    if (!line || !par) throw new Error(`${cfg.id} hole ${i + 1}: ${line ? "no par" : "no line"} in the source data nor in the config`);
    return { par: par as Par, line: h.tee ? [h.tee, ...line.slice(1)] : line, mapped: !!osm?.line };
  });
  console.log(`${cfg.id}: ${plan.filter((h) => h.mapped).length} of ${plan.length} hole lines taken from OpenStreetMap`);

  for (const [x, y, rx, ry, angle] of cfg.bunkers ?? [])
    unique.push({ k: "bunker", r: [flat(blob([x, y], rx, ry, (angle * Math.PI) / 180, rand, 0.14))] });
  for (const [x, y, rx, ry, angle] of cfg.greens ?? [])
    unique.push({ k: "green", r: [flat(blob([x, y], rx, ry, (angle * Math.PI) / 180, rand, 0.08))] });
  const drawn = new Set<Area>();
  const greenNear = (p: Vec2) => {
    let best: Area | undefined;
    let bestD = 30;
    for (const a of unique) {
      if (a.k !== "green") continue;
      const on = inArea(p[0], p[1], a.r);
      // A drawn green belongs to its hole, unless another line ends right on it too.
      if (drawn.has(a) && !on) continue;
      const d = on ? 0 : distToPath(p[0], p[1], a.r[0], true);
      if (d < bestD) [best, bestD] = [a, d];
    }
    return best;
  };

  const guessed = { line: [] as number[], green: [] as number[], fairway: [] as number[] };
  const fairways = unique.filter((a) => a.k === "fairway");
  const holes: HoleData[] = plan.map(({ par, line, mapped }, i) => {
    const end = line[line.length - 1];
    let green = greenNear(end);
    if (!mapped) guessed.line.push(i + 1);
    if (cfg.layout === "osm") {
      if (!green) throw new Error(`${cfg.id} hole ${i + 1}: no green near the end of the line`);
    } else {
      const draw = new Set<AreaKind>();
      if (!green) draw.add("green");
      if (par === 3 ? !green : !hasFairway(line, fairways)) draw.add("fairway");
      if (!green && !cfg.bunkers) draw.add("bunker");
      if (draw.has("green")) guessed.green.push(i + 1);
      if (draw.has("fairway") && par > 3) guessed.fairway.push(i + 1);
      if (draw.size)
        for (const s of drawHole(line, par, rand)) {
          if (!draw.has(s.k)) continue;
          const area: Area = { k: s.k, r: [flat(s.pts)] };
          unique.push(area);
          drawn.add(area);
          if (s.k === "green") green = area;
        }
    }
    const double = plan.filter((h) => greenNear(h.line[h.line.length - 1]) === green).length > 1;
    const pin = pickPin(green!.r, rand, double ? end : undefined, cfg.theme && unique.filter((a) => a.k === "water"));
    let start = line[0];
    let tee: Area | undefined;
    let teeD = 14;
    for (const a of unique) {
      if (a.k !== "tee") continue;
      const d = dist(ringCentroid(a.r[0]), start);
      if (d < teeD) [tee, teeD] = [a, d];
    }
    if (tee) start = ringCentroid(tee.r[0]);
    else unique.push({ k: "tee", r: [flat(teeBox(line))] });
    const full: Vec2[] = [start, ...line.slice(1, -1), pin].map((p) => [round1(p[0]), round1(p[1])]);
    return { n: i + 1, par, line: full, pin: full[full.length - 1], length: Math.round(lineLength(full)) };
  });

  for (const h of holes) widen(outline, h.line);
  const inPlay = unique.filter((a) => a.k === "green" && holes.some((h) => inArea(h.pin[0], h.pin[1], a.r)));
  lines.splice(0, lines.length, ...lines.flatMap((l) => pipe(l, inPlay)));

  const near = (p: Vec2) => Math.min(...holes.map((h) => distToLine(p, h.line)));

  const visible = (b: Box, d: number) =>
    holes.some((h) => boxesTouch([b[0] - d, b[1] - d, b[2] + d, b[3] + d], ringBox(h.line.flat())));
  const closeLine = (l: CourseLine) => {
    let any = false;
    for (let i = 0; i < l.p.length && !any; i += 2) any = near([l.p[i], l.p[i + 1]]) < 260;
    return any;
  };
  const shown = unique.filter((a) => visible(ringBox(a.r[0]), 260));
  const ways = lines.filter(closeLine);
  let closeBuildings = buildings.filter((b) => near(ringCentroid(b.r)) < 200);

  // The clubhouse of the game stands in for the real one where it fits. A larger one keeps its own walls.
  const club = clubOf(cfg, around, closeBuildings, toLocal, holes);
  const house = club && standIn(club, [holes[0].line[0], holes[holes.length - 1].pin], closeBuildings, shown, ways);
  if (house) closeBuildings = closeBuildings.filter((b) => b !== club.walls);

  const keepOff = shown.filter((a) => ["green", "tee", "bunker", "fairway", "water"].includes(a.k));
  const fences = around.barriers.flatMap((f) => fenced(f, toLocal, { near, keepOff, ways, walls: closeBuildings, house, outline }));

  // Trees. Forest interiors are filled only where a player can see them.
  const trees: { p: Vec2; kind: number; s: number }[] = [];
  const cells = new Map<string, Vec2[]>();
  const boxed = unique.map((a) => ({ ...a, box: ringBox(a.r[0]) }));
  const solid = boxed.filter((a) => ["fairway", "green", "tee", "bunker", "water", "parking", "sand"].includes(a.k));
  const wet = lines.filter((l) => l.k !== "rail");
  const blocked = (p: Vec2, gap: number) => {
    for (const a of solid) {
      const pad = a.k === "green" || a.k === "tee" ? gap + 5 : a.z !== undefined ? gap + 8 : gap;
      if (p[0] < a.box[0] - pad || p[0] > a.box[2] + pad || p[1] < a.box[1] - pad || p[1] > a.box[3] + pad) continue;
      if (inArea(p[0], p[1], a.r) || distToPath(p[0], p[1], a.r[0], true) < pad) return true;
    }
    return (
      wet.some((l) => distToPath(p[0], p[1], l.p, false) < l.w / 2 + 1.2) ||
      buildings.some((b) => inRing(p[0], p[1], b.r) || distToPath(p[0], p[1], b.r, true) < 2) ||
      fences.some((f) => distToPath(p[0], p[1], f.p, false) < 1.6)
    );
  };
  const place = (p: Vec2, kind: number, s: number, space: number, gap = 2.5, corridor = 9) => {
    const cx = Math.floor(p[0] / 10);
    const cy = Math.floor(p[1] / 10);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const q of cells.get(`${cx + i}:${cy + j}`) ?? []) if (dist(p, q) < space) return;
    if (holes.some((h) => distToLine(p, h.line) < corridor) || blocked(p, gap)) return;
    trees.push({ p, kind, s });
    const key = `${cx}:${cy}`;
    cells.set(key, [...(cells.get(key) ?? []), p]);
  };
  const size = () => 0.8 + rand() * 0.55;
  const highland = cfg.highland ?? false;

  for (const t of singles) if (near(t.p) < 170) place(t.p, t.kind, size(), 3, 0, 5);
  for (const r of rows)
    for (const p of resample(flat(r.pts), 8, false)) if (near(p) < 170) place(p, r.kind, size(), 4, 0.5, 5);
  for (const a of boxed) {
    if (a.k !== "forest" && a.k !== "scrub") continue;
    const step = a.k === "scrub" ? 9 : 8;
    for (let x = a.box[0]; x < a.box[2]; x += step)
      for (let y = a.box[1]; y < a.box[3]; y += step) {
        const p: Vec2 = [x + rand() * step, y + rand() * step];
        const d = near(p);
        const roll = rand();
        if (d > 170 || roll > (d < 75 ? 0.95 : 0.4)) continue;
        if (!inArea(p[0], p[1], a.r)) continue;
        const kind = a.k === "scrub" ? (rand() < 0.75 ? 3 : 1) : rand() < (highland ? 0.7 : 0.18) ? 0 : rand() < 0.2 ? 2 : 1;
        place(p, kind, size() * (d < 75 ? 1 : 1.35), 5, 3, cfg.layout === "estimated" ? 21 : 12);
      }
  }
  for (const poly of heaths) {
    const r = poly.map(flat);
    const [x0, y0, x1, y1] = ringBox(r[0]);
    for (let x = x0; x < x1; x += 8)
      for (let y = y0; y < y1; y += 8) {
        const p: Vec2 = [x + rand() * 8, y + rand() * 8];
        if (rand() < 0.42 * (0.6 + noise2(p[0] / 30, p[1] / 30, 7)) && near(p) < 170 && inArea(p[0], p[1], r)) place(p, 3, size(), 4, 3, 16);
      }
  }

  const estimated = [...new Set([...guessed.line, ...guessed.green, ...guessed.fairway])].sort((a, b) => a - b);
  console.log(
    `${cfg.id}: ${holes.length} holes, par ${holes.reduce((s, h) => s + h.par, 0)}, ` +
      `${holes.reduce((s, h) => s + h.length, 0)} m, ${trees.length} trees, ${closeBuildings.length} buildings, ${fences.length} fences, ` +
      (house ? "clubhouse of the game at the real place" : club?.walls ? `clubhouse with its own walls (${club.walls.id})` : "no clubhouse known"),
  );
  for (const [what, list] of Object.entries(guessed))
    if (list.length) console.log(`  estimated ${what}: ${list.length === holes.length ? "all holes" : list.join(", ")}`);
  const data: CourseData = {
    format: 1,
    id: cfg.id,
    name: cfg.name ?? cfg.city,
    city: cfg.city,
    country: cfg.country,
    region: cfg.region,
    layout: estimated.length ? "estimated" : "osm",
    estimated,
    origin: cfg.origin,
    attribution: src.attribution,
    source: `${src.source}, ${src.fetchedAt}`,
    relief: 0,
    outline,
    areas: [...shown, ...grasses.filter((a) => visible(ringBox(a.r[0]), 60))],
    lines: ways,
    trees: trees.flatMap((t) => [round1(t.p[0]), round1(t.p[1]), t.kind, Math.round(t.s * 100) / 100]),
    buildings: closeBuildings.map((b) => ({ r: b.r, h: round1(b.h) })),
    ...(fences.length && { fences }),
    ...(house && { clubhouse: house }),
    holes,
    ...(cfg.theme && { theme: cfg.theme }),
  };
  const { land, notes } = settle(dem, {
    frame, lines: holes.map((h) => h.line), areas: data.areas, buildings: data.buildings, trees: [...singles.map((t) => t.p), ...rows.flatMap((r) => resample(flat(r.pts), 8, false))],
    cover: { mid: around.mid, far: around.far }, cliffs: !!cfg.cliffs, flat: !!cfg.flat, rivers,
  });
  console.log(`  ${land.source}: holes between ${Math.round(notes.low)} and ${Math.round(notes.high)} m above the sea${notes.canopy === null ? "" : `, woods taken off as ${notes.canopy.toFixed(1)} m high`}${notes.rivers ? `, ${notes.rivers} rivers with a slope` : ""}${notes.young ? `, ${notes.young} of ${notes.ponds} ponds are younger than the model` : ""}`);
  return { ...data, land };
}

const read = async (p: string) => JSON.parse(await readFile(new URL(p, root), "utf8"));
await mkdir(new URL("public/courses/", root), { recursive: true });
const files = (await readdir(new URL("data/config/", root))).filter((f) => f.endsWith(".json"));
const configs: Config[] = await Promise.all(files.map((f) => read(`data/config/${f}`)));
for (const { id, country } of configs) if (!/^[A-Z]{2}(-[A-Z]{2,3})?$/.test(country)) throw new Error(`${id}: "country" has to be a code like "CZ" or "GB-SCT"`);
// The home screen shows the courses in this order: Czech ones first, then the countries as they stand here, any others by
// their code, and region by region. The Czech capital comes before everything else.
const COUNTRIES = ["CZ", "GB-SCT", "GB-NIR", "IE", "ES", "NZ", "US", "FR"];
const rankOf = (country: string) => (COUNTRIES.indexOf(country) + 1 || COUNTRIES.length + 1);
const regionOf = (c: Config) => (c.region === "Praha" ? "" : c.region);
const nameOf = (c: Config) => c.name ?? c.city;
configs.sort((a, b) => rankOf(a.country) - rankOf(b.country) || a.country.localeCompare(b.country) || regionOf(a).localeCompare(regionOf(b), "cs") || nameOf(a).localeCompare(nameOf(b), "cs"));
const index: CourseSummary[] = [];
for (const cfg of configs) {
  const { id } = cfg;
  const from = cfg.source ?? id;
  const course = build(cfg, await read(`data/osm/${from}.geojson`), await read(`data/dem/${from}.json`), await read(`data/around/${from}.json`));
  await writeFile(new URL(`public/courses/${id}.json`, root), JSON.stringify(course));
  index.push(summaryOf(course));
}
// The courses that the game has made up come from build-originals.ts and stay as they are.
const list = new URL("src/game/course/index.json", root);
index.push(...(JSON.parse(await readFile(list, "utf8")) as CourseSummary[]).filter((c) => c.series));
await writeFile(list, `${JSON.stringify(index, null, 2)}\n`);
await stamp();

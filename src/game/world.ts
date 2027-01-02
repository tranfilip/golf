/**
 * One playable hole cut out of the course data: ground type, heights, trees and
 * boundaries. No Three.js in here, so the rules can be tested in plain Node.
 *
 * Frame: x east, y north, z up, all in metres.
 */
import { pavingOf, type Area, type CourseData, type CourseLine, type FenceKind, type HoleData, type Landmark, type LandmarkKind, type Paving, type TreeKind } from "./course/types.ts";
import { boxesTouch, clamp, dist, distToLine, distToPath, distToSegment, hash2, inArea, inRing, lerp, long, noise2, resample, ringArea, ringBox, ringCentroid, rng, smoothstep, squareToSegment, stringSeed, type Box, type Vec2 } from "./geom.ts";
import { clubhouseOf, type House } from "./clubhouse.ts";
import { cushionAt, type Cushion } from "./cushions.ts";
import type { Decor } from "./decor.ts";
import { Edges, Strips } from "./edges.ts";
import { bridgeSolid, buildingSolid, fenceSolid, furniture, houseSolid, railings, thingAt, viaductSolid } from "./footprints.ts";
import { hillAt, spanOf } from "./hills.ts";
import { jetties, type Pier } from "./jetty.ts";
import { reliefOf, type Relief } from "./land.ts";
import { CLEFT, landmarksOf, landmarkSolids, stuffOf, type Stuff } from "./landmarks.ts";
import { emptyCircle, HEADROOM, Planter } from "./planting.ts";
import { BLOCKED, Nav, snap, soften } from "./route.ts";
import { bankPools, mayHold, puddleOn } from "./puddles.ts";
import { shored, shoresOf, takeShores, type Shores } from "./shores.ts";
import { Memo } from "./memo.ts";
import { BRIDGE_RAMP, gapBetween, gapTo, HUNG, sagAt, slab, Solids, type Solid } from "./solids.ts";
import { APRON as FRINGE, FIRST_CUT as SEMI, isOpen, Surf, SURFACES, type SurfId } from "./surface.ts";
import { rulesOf, windUp, type ThemeRules } from "./themes.ts";
import { liftOver, type Vent } from "./vents.ts";
import { CALM, groundIn, type Grounds, type Wind } from "./weather.ts";
import { Ways, type WaysData } from "./ways.ts";
import { Wild, type WildData } from "./wild.ts";
import { horizon, isBarren, lookOf, TREE_SIZE, treeSolids, type LookName } from "./woods.ts";

/** Playable margin around the hole line. Anything beyond is out of bounds. */
export const PLAY_MARGIN = 85;
const VIEW_MARGIN = 240;
const TILE = 16;
const BANK = 7;
const STREAM_BANK = 3.5;
/** Radius of the round corners where a brook flows into a pond. */
const MOUTH = 2.5;
/** How far a cliff reaches back from its foot, and how much of the ground along its edge belongs to it. */
export const CLIFF = 5;
const LEDGE = 6;
/** The mapped boundary is only roughly accurate, so the stakes stand a little outside it. */
const OUT_TOLERANCE = 5;

/** How far a green and a tee shape the ground around them. A tee on a steep slope needs more room for its banks. */
const APRON = { green: 8, tee: 3 } as const;
/** Whatever is steeper than this, no cart drives on, unless a path leads there. */
const STEEP = 0.62;
/** Metres of a fence in one piece, and the room that a path takes in it. */
const PANEL = 2.4;
const PASSAGE = 1.9;

/** `level` is that of the water in the middle, `gz` the height of a green or a tee there. A river falls by `gx` and `gy`, a lawn is tilted by them. */
export type Shape = { area: Area; box: Box; level: number; gx: number; gy: number; cx: number; cy: number; gz: number; wide: number; /** Height of the gentle waves on a green. */ wave: number };
export type Stream = { line: CourseLine; box: Box };
export type Tree = { x: number; y: number; z: number; kind: TreeKind; s: number; look: LookName };
/**
 * Path over water. `z` is the top of the deck, `flat` tells a ground-level crossing from one on piles.
 * A suspension bridge between two islands has `hung`: its deck climbs by `rise` metres from one end to the other and hangs
 * down by `sag` in the middle, `z` is the height halfway between both ends.
 */
export type Bridge = { x: number; y: number; z: number; yaw: number; len: number; w: number; road: boolean; flat: boolean; hung?: { rise: number; sag: number } };
/** One piece of a fence of the map: its middle, the way it runs and the ground below it. */
export type Panel = { k: FenceKind; x: number; y: number; z: number; yaw: number; len: number; /** Metres it rises from one end to the other. */ rise: number };
/** A rock, a wall or a row of vine and the height of the ground it stands on. */
export type Mark = { at: Landmark; z: number; solids: Solid[]; stuff: Stuff | null };
/** Part of it that a ball can run into. */
export type Barrier = { solid: Solid; z: number; stuff: Stuff };
/** Landmarks that belong to the view from every hole. */
const FAMOUS = new Set<LandmarkKind>(["headframe", "wall", "tower", "gate", "palace"]);
/** What bridges and jetties have in common. `side` is half the width, `ramp` the length of the slopes at both ends, a jetty has one end on land only, a `road` is not made of planks. */
type Deck = { x: number; y: number; z: number; cos: number; sin: number; half: number; side: number; ramp: number; jetty: boolean; road: boolean; /** Metres it climbs for each metre along, and how far it hangs down in the middle. */ climb: number; sag: number };
type On = { deck: Deck; beyond: number; end: number; along: number };
/**
 * Part of a shape next to a tile. No edges means that the whole tile lies inside. `ring` is the bit of the ring that each
 * edge belongs to, `mid` holds the bits of the rings around `START` in the tile. No `ring` for a shape with too many holes.
 * `seams` is 1 for every edge of a water that has another water right behind it.
 */
type Piece = { s: Shape; edges: Float32Array | null; ring: Int32Array | null; mid: number; seams: Uint8Array | null };
/** Where the way to a place in a tile begins. A little beside its middle, where no corner of a map ever lies. */
const START = [TILE / 2 + 0.0371, TILE / 2 + 0.0713] as const;
/** Edges of nearby lines: ax, ay, bx, by, half width. */
type Tile = { shapes: Piece[]; streams: Float32Array; paths: Float32Array; /** Two waters touch here. */ seamed: boolean };

/** Ground of which the outlines of the map are all there is to know. */
const WILD: ReadonlySet<SurfId> = new Set([Surf.Rough, Surf.Forest, Surf.Wetland, Surf.Field, Surf.Tall]);
const FAR = 99;
/** So close behind its edge another water has to begin, for the two of them to be one. In metres. */
const BEHIND = 0.35;
/** No feature shapes the ground further away than this. */
const REACH = 9;
/** Metres around a lawn in which the ground can be green on a volcano. */
const CARED = 50;
/** Grid of the trees planted on top of the mapped ones. It is fixed to the course, so every hole sees the same trees. */
const PLANT_STEP = 9.5;
/** No planted tree stands closer to any hole line than this. */
const PLAY_LANE = 21;
const BUSH_LANE = 14;
/** One lone tree or thicket per square of this size at most. */
const LONE_STEP = 17;
/** Metres from which a cart turns into the path to a bridge between islands. */
const JOIN = 6;
const CART_PATH = 2.3;
/** Ground around a parked cart that stays empty: whoever gets in or out walks once around it. */
const PARKING = 2.75;
const LOOKS = Object.keys(TREE_SIZE) as LookName[];

const numbersOf = (trees: readonly Tree[]) => Float64Array.from(trees.flatMap((t) => [t.x, t.y, t.kind, t.s, t.z, LOOKS.indexOf(t.look)]));
const treesOf = (n: Float64Array): Tree[] =>
  Array.from({ length: n.length / 6 }, (_, i) => ({ x: n[i * 6], y: n[i * 6 + 1], kind: n[i * 6 + 2] as TreeKind, s: n[i * 6 + 3], z: n[i * 6 + 4], look: LOOKS[n[i * 6 + 5]] }));

/** What takes long to work out about a hole. It can be prepared elsewhere and handed to the constructor. */
export type WorldData = {
  shores: Shores;
  heights: Float32Array;
  surf: Uint8Array;
  wild: WildData;
  paths: Stream[];
  /** Six numbers for each tree: place, kind, size, height of the ground and the model. */
  trees: Float64Array;
  far: Float64Array;
  bridges: Bridge[];
  piers: Pier[];
  parking: { tee: Vec2; green: Vec2 };
  ways: WaysData;
};

export class HoleWorld {
  readonly box: Box;
  readonly view: Box;
  readonly shapes: Shape[];
  readonly streams: Stream[];
  readonly paths: Stream[];
  readonly trees: Tree[];
  /** Woods on the hills around, only for the eye. */
  readonly far: Tree[];
  readonly green: Shape;
  readonly outline: number[][];
  readonly bridges: Bridge[] = [];
  readonly piers: Pier[];
  readonly house: House | null;
  /** Fences, walls and hedges of a real course. */
  readonly fences: Panel[];
  /** Rocks, walls and vines of a course that the game has made up. */
  readonly marks: Mark[];
  /** Heights that were measured, null for a course that the game has made up. */
  readonly land: Relief | null;
  /** What the course does differently from all others, null for a real one. */
  readonly rules: ThemeRules | null;
  /** Metres from the foot of the cliffs in which nobody can stand and nothing is put down, 0 on a course without cliffs. */
  readonly ledge: number;
  /** Ponds are covered with ice that carries a ball and a golfer, though no cart. */
  readonly frozen: boolean;
  /** Everything wet but the sea is lava, see `lavaAt`. */
  readonly molten: boolean;
  /** Islands in the air over a sea of clouds, see `beyond`. */
  readonly airy: boolean;
  /** Height of those clouds. Only on an airy course. */
  readonly clouds: number;
  /** Whether its heights count for the advice and for the way of the cart: on real land, and on a mountain that somebody has made up. */
  readonly steep: boolean;
  /** Where hot air rises and holds up the ball. Hardly any hole has some. */
  readonly vents: readonly Vent[];
  /** Firm clouds that throw the ball up again. */
  readonly cushions: readonly Cushion[];
  /** Falling water, `turn` is the way it runs on for `lead` metres before it drops. Some of it ends in a pool. */
  readonly falls: readonly { x: number; y: number; z: number; turn: number; w: number; lead: number; drop: number; pool: boolean }[];
  /** Where the cart waits next to the tee and next to the green. */
  parking: { tee: Vec2; green: Vec2 };
  /** Walls, before anything else has been planned. */
  private readonly walls = new Solids();
  /** Everything low enough to run into. Grows when the furniture comes, see `furnish`. */
  readonly solids = new Solids();
  /** All of it but the trees, with the height it stands at: what the camera must not go through. */
  readonly things: { solid: Solid; z: number }[] = [];
  /** See `careDistance`. */
  private care: Float32Array | null = null;
  /** Set by the round that is being played. */
  wind: Wind = CALM;
  /** What the ball meets on the ground, wet grass is slower. */
  ground: Grounds = SURFACES;

  private readonly w: number;
  private readonly h: number;
  private readonly heights: Float32Array;
  private readonly surf: Uint8Array;
  /** Where nobody mows. */
  private readonly wild: Wild;
  private readonly tiles = new Map<number, Tile>();
  private readonly seams = new Map<Shape, Uint8Array[] | null>();
  private readonly seed: number;
  private readonly treeGrid = new Map<number, Tree[]>();
  private readonly decks: Deck[] = [];
  /** Whatever stops a ball besides trees. */
  private readonly hard = new Solids(8);
  private readonly barriers = new Map<Solid, Barrier>();
  private net: Ways | null = null;
  /** The maps from which the edges of water, lawns and sand are drawn. */
  readonly edges: Edges;
  /** The paths as they are drawn. Made as soon as somebody asks, by then all of them are known. */
  private laid: Strips | null = null;
  /** Ways and places that have been looked for on this hole, some of them by a worker. */
  readonly memo = new Memo();

  readonly course: CourseData;
  private readonly mapped: CourseData;
  readonly hole: HoleData;

  /** @param mapped the course as it comes from its file, its banks are smoothed here */
  constructor(mapped: CourseData, hole: HoleData, ready?: WorldData) {
    if (ready) takeShores(mapped, ready.shores);
    const course = (this.course = shored(mapped));
    this.mapped = mapped;
    this.hole = hole;
    const line = ringBox(hole.line.flat());
    this.box = [
      Math.floor(line[0] - PLAY_MARGIN), Math.floor(line[1] - PLAY_MARGIN),
      Math.ceil(line[2] + PLAY_MARGIN), Math.ceil(line[3] + PLAY_MARGIN),
    ];
    this.view = [line[0] - VIEW_MARGIN, line[1] - VIEW_MARGIN, line[2] + VIEW_MARGIN, line[3] + VIEW_MARGIN];
    this.seed = stringSeed(course.id) % 10007;
    this.outline = course.outline;
    this.rules = rulesOf(course);
    this.frozen = !!this.rules?.winter;
    this.molten = !!this.rules?.lava;
    this.land = course.land ? reliefOf(course.land) : null;
    this.airy = !!this.rules?.airy;
    this.clouds = (this.airy && course.areas.find((a) => a.z !== undefined)?.z) || 0;
    this.steep = !!this.land || !!course.hills?.peak || this.airy;
    this.ledge = this.airy ? 0 : (course.land ? course.land.cliffs : course.areas.some((a) => a.z !== undefined && a.z < -CLIFF)) ? LEDGE : 0;
    if (course.theme) this.ground = groundIn("clear", course.theme);

    this.shapes = course.areas
      .filter((a) => a.k !== "parking" && a.k !== "rough" && a.k !== "heath")
      .map((area) => this.shape(area))
      .filter((s) => boxesTouch(s.box, this.view));
    const cut = (k: (l: CourseLine) => boolean) =>
      course.lines.filter(k).map((l) => ({ line: l, box: ringBox(l.p) })).filter((s) => boxesTouch(s.box, this.view));
    this.streams = cut((l) => l.k === "stream");
    this.edges = new Edges(this.view, this.shapes, (x, y) => this.waterDistance(x, y));
    this.paths = ready?.paths ?? this.offGreens(cut((l) => l.k === "path" || l.k === "road"));
    this.wild = new Wild(course, this.view, this.seed, this.paths, (x, y) => this.base(x, y), ready?.wild);
    this.green = this.shapes.find((s) => s.area.k === "green" && inArea(hole.pin[0], hole.pin[1], s.area.r))!;
    if (!this.green) throw new Error(`Hole ${hole.n} has no green under the pin`);

    this.w = this.box[2] - this.box[0] + 1;
    this.h = this.box[3] - this.box[1] + 1;
    this.house = clubhouseOf(mapped);
    for (const b of course.buildings) if (boxesTouch(ringBox(b.r), this.view)) this.walls.add(buildingSolid(b));
    if (this.house) this.walls.add(houseSolid(this.house));
    this.marks = landmarksOf(course)
      .map((at): Mark => ({ at, z: 0, solids: landmarkSolids(at), stuff: stuffOf(at) }))
      // The towers of a mine and a castle can be seen from far away.
      .filter(({ at, solids }) => FAMOUS.has(at.k) || ((at.k === "puff" || at.k === "spill") && boxesTouch([at.x - at.l, at.y - at.l, at.x + at.l, at.y + at.l], this.view)) || solids.some((s) => boxesTouch([s.x - s.reach, s.y - s.reach, s.x + s.reach, s.y + s.reach], this.view)));
    this.walls.add(...this.marks.flatMap((m) => m.solids));
    this.fences = this.panels();
    this.trees = [];
    if (ready) {
      this.heights = ready.heights;
      this.surf = ready.surf;
      for (const t of treesOf(ready.trees)) this.plant(t);
      this.far = treesOf(ready.far);
      this.parking = ready.parking;
      this.bridges.push(...ready.bridges);
      this.piers = ready.piers;
    } else {
      this.heights = new Float32Array(this.w * this.h);
      this.surf = new Uint8Array(this.w * this.h);
      for (let j = 0, i = 0; j < this.h; j++)
        for (let k = 0; k < this.w; k++, i++) {
          const x = this.box[0] + k;
          const y = this.box[1] + j;
          this.heights[i] = this.exactHeight(x, y);
          this.surf[i] = this.exactSurface(x, y);
        }
      const t = course.trees;
      const mapped: Tree[] = [];
      for (let i = 0; i < t.length; i += 4) mapped.push(...this.seedling(t[i], t[i + 1], t[i + 2] as TreeKind, t[i + 3]));
      this.replant(mapped);
      // Where the map of a real course has no trees, there are none.
      if (!this.land) this.replant([...this.trees, ...this.fillWithTrees()]);
      this.parking = this.layCartPath();
      this.findBridges();
      this.addFootbridges();
      this.partBridges();
      this.piers = jetties(this);
      // Now that all paths are known, the trees make room for them.
      this.replant(this.trees, [
        emptyCircle(...this.parking.tee, PARKING), emptyCircle(...this.parking.green, PARKING),
        ...this.bridges.map((b): Solid => slab(b.x, b.y, b.yaw, [-b.len / 2 - 5.5, b.len / 2 + 5.5], [-b.w / 2 - 0.8, b.w / 2 + 0.8], 0.1, 99)),
        ...this.piers.map((p): Solid => slab(p.x, p.y, p.yaw, [-3, 1], [-1.6, 1.6], 0.1, 99)),
      ]);
      this.far = horizon(this);
    }
    // A path that was laid by the game opens a gate in every fence it comes to.
    for (let i = this.fences.length - 1; i >= 0; i--) {
      const f = this.fences[i];
      if (this.pathDistance(f.x, f.y) < f.len / 2 + PASSAGE) this.fences.splice(i, 1);
      else {
        const [dx, dy] = [(Math.cos(f.yaw) * f.len) / 2, (Math.sin(f.yaw) * f.len) / 2];
        const [a, b] = [this.height(f.x - dx, f.y - dy), this.height(f.x + dx, f.y + dy)];
        [f.z, f.rise] = [(a + b) / 2, b - a];
        const solid = fenceSolid(f);
        this.walls.add(solid);
        // A ball slips through the bars of a fence, but not through a wall, and a hedge takes most of its speed.
        if (f.k !== "fence") this.barriers.set(solid, { solid, z: f.z, stuff: f.k === "wall" ? "stone" : "leaves" });
      }
    }
    for (const m of this.marks) {
      m.z = m.at.z ?? this.height(m.at.x, m.at.y);
      if (m.stuff) for (const solid of m.solids) this.barriers.set(solid, { solid, z: m.z, stuff: m.stuff });
    }
    this.vents = this.marks.filter((m) => m.at.k === "vent" && this.inside(m.at.x, m.at.y)).map((m) => ({ x: m.at.x, y: m.at.y, z: m.z }));
    this.cushions = this.marks.filter((m) => m.at.k === "puff" && this.inside(m.at.x, m.at.y)).map(({ at, z }) => ({ x: at.x, y: at.y, z, l: at.l / 2, w: at.w / 2, h: at.h / 2, c: Math.cos(at.turn), s: Math.sin(at.turn) }));
    this.falls = this.marks.flatMap(({ at, z }): HoleWorld["falls"] => {
      if (at.k === "spill") return [{ x: at.x, y: at.y, z: z + 0.12, turn: at.turn, w: at.w, lead: at.l, drop: z - this.clouds + 12, pool: false }];
      if (at.k !== "crag") return [];
      // Out of a cleft high up in the front of the rock, which looks to the right of the way it is long.
      const turn = at.turn - Math.PI / 2;
      const out = at.w / 2 - 1.6;
      return [{ x: at.x + Math.cos(turn) * out, y: at.y + Math.sin(turn) * out, z: z + at.h * CLEFT, turn, w: at.l * 0.26, lead: 2, drop: at.h * CLEFT, pool: true }];
    });
    this.hard.add(...this.barriers.keys());
    // From here on whatever comes down on a deck stays on it.
    for (const b of this.bridges) this.decks.push({ x: b.x, y: b.y, z: b.z + 0.05, cos: Math.cos(b.yaw), sin: Math.sin(b.yaw), half: b.len / 2, side: b.w / 2 + 0.56, ramp: b.flat ? 0 : BRIDGE_RAMP, jetty: false, road: b.road, climb: b.hung ? b.hung.rise / b.len : 0, sag: b.hung?.sag ?? 0 });
    for (const p of this.piers) {
      const [cos, sin] = [Math.cos(p.yaw), Math.sin(p.yaw)];
      this.decks.push({ x: p.x + (cos * p.len) / 2, y: p.y + (sin * p.len) / 2, z: p.z, cos, sin, half: p.len / 2, side: p.w / 2, ramp: 0, jetty: true, road: false, climb: 0, sag: 0 });
    }
    const rails = this.bridges.map((b) => ({ z: b.z, pair: railings(b) }));
    this.solids.add(...this.walls.all, ...rails.flatMap((r) => r.pair));
    this.things.push(...this.walls.all.map(this.standing), ...rails.flatMap(({ z, pair }) => pair.map((solid) => ({ solid, z }))));
    for (const t of [...this.trees, ...this.far]) if (this.inside(t.x, t.y)) this.solids.add(...treeSolids(t.look, t.x, t.y, t.s).filter((s) => s.from < HEADROOM));
  }

  private readonly standing = (solid: Solid) => ({ solid, z: this.height(solid.x, solid.y) });

  /**
   * Puts the furniture into the way of cart and golfer and finds out where they can still go.
   * @param ready the net of ways if it has been worked out before
   */
  furnish(decor: Decor | null, ready?: WaysData): this {
    if (decor) {
      const small = furniture(decor).map(({ kind, at }) => thingAt(kind, at));
      this.solids.add(...small, ...decor.viaducts.map(viaductSolid));
      this.things.push(...small.map(this.standing), ...decor.viaducts.map((v) => ({ solid: viaductSolid(v), z: v.z })));
    }
    const net = (this.net = new Ways(this, ready));
    if (ready) return this;
    // The places for the cart were chosen before all this stood here.
    const { line, pin } = this.hole;
    const last = line[line.length - 2];
    const yaws = { tee: Math.atan2(line[1][1] - line[0][1], line[1][0] - line[0][0]), green: Math.atan2(pin[1] - last[1], pin[0] - last[0]) };
    for (const k of ["tee", "green"] as const) if (!net.parkable(this.parking[k])) this.parking = { ...this.parking, [k]: this.parkNear(k === "tee" ? line[0] : pin, yaws[k]) };
    return this;
  }

  get ways(): Ways {
    if (!this.net) this.furnish(null);
    return this.net!;
  }

  /** Everything the constructor needs to put the same hole together again in no time. */
  pack(): WorldData {
    const { heights, surf, wild, paths, bridges, piers, parking } = this;
    return { shores: shoresOf(this.mapped), heights, surf, wild: wild.data, paths, trees: numbersOf(this.trees), far: numbersOf(this.far), bridges, piers, parking, ways: this.ways.pack() };
  }

  /** Footpaths of the map now and then run straight across a green or a tee. There they end at its edge, and at the walls of houses. */
  private offGreens(paths: { line: CourseLine; box: Box }[]): { line: CourseLine; box: Box }[] {
    const lawns = this.shapes.filter((s) => s.area.k === "green" || s.area.k === "tee");
    const houses = this.course.buildings.map((b) => ({ r: b.r, box: ringBox(b.r) })).filter((b) => boxesTouch(b.box, this.view));
    // Nor does any path lead down a cliff or into the sea.
    const coast = this.airy ? [] : this.shapes.filter((s) => s.area.z !== undefined);
    return paths.flatMap((path) => {
      const gap = path.line.w / 2 + 1.6;
      const near = path.line.k === "path" ? lawns.filter((s) => boxesTouch(s.box, path.box)) : [];
      const walls = houses.filter((b) => boxesTouch(b.box, path.box));
      const edges = coast.filter((s) => boxesTouch(s.box, path.box));
      const blocked = (q: Vec2) =>
        edges.some((s) => inArea(q[0], q[1], s.area.r) || s.area.r.some((r) => distToPath(q[0], q[1], r, true) < this.ledge + path.line.w / 2)) ||
        near.some((s) => inArea(q[0], q[1], s.area.r) || s.area.r.some((r) => distToPath(q[0], q[1], r, true) < gap)) ||
        walls.some((b) => inRing(q[0], q[1], b.r) || distToPath(q[0], q[1], b.r, true) < path.line.w / 2 + 0.7);
      if (!near.length && !walls.length && !edges.length) return [path];
      const kept: { line: CourseLine; box: Box }[] = [];
      let run: Vec2[] = [];
      const close = () => {
        const p = run.flat();
        if (run.length > 3) kept.push({ line: { ...path.line, p }, box: ringBox(p) });
        run = [];
      };
      const all = resample(path.line.p, 1.2, false);
      if (!all.some(blocked)) return [path];
      for (const q of all) {
        if (blocked(q)) close();
        else run.push(q);
      }
      close();
      return kept;
    });
  }

  /** Cuts the fences of the map into pieces. */
  private panels(): Panel[] {
    const [x0, y0, x1, y1] = this.view;
    return (this.course.fences ?? []).flatMap(({ k, p }) => {
      if (!boxesTouch(ringBox(p), this.view)) return [];
      const way = resample(p, PANEL, false);
      return way.slice(1).flatMap((b, i): Panel[] => {
        const a = way[i];
        const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        return x < x0 || x > x1 || y < y0 || y > y1 || dist(a, b) < 0.3 ? [] : [{ k, x, y, z: 0, yaw: Math.atan2(b[1] - a[1], b[0] - a[0]), len: dist(a, b), rise: 0 }];
      });
    });
  }

  // ---- things the map does not have ----------------------------------------

  private seedling(x: number, y: number, kind: TreeKind, s: number): Tree[] {
    if (x < this.view[0] || x > this.view[2] || y < this.view[1] || y > this.view[3]) return [];
    return [{ x, y, z: 0, kind, s, look: lookOf(this, { x, y, kind }) }];
  }

  private plant(tree: Tree): void {
    this.trees.push(tree);
    if (!this.inside(tree.x, tree.y)) return;
    const key = this.tileKey(tree.x, tree.y);
    const list = this.treeGrid.get(key);
    if (list) list.push(tree);
    else this.treeGrid.set(key, [tree]);
  }

  /** Puts trees where there is room for them, all others are gone. */
  private replant(trees: readonly Tree[], clear: readonly Solid[] = []): void {
    const found = new Planter(this, clear).all(trees);
    this.trees.length = 0;
    this.treeGrid.clear();
    for (const t of found) this.plant({ ...t, z: this.height(t.x, t.y) });
  }

  /** Groves in the empty rough between and behind the holes, away from every playing line of the course. */
  private fillWithTrees(): Tree[] {
    const c = this.course;
    const fresh: Tree[] = [];
    const taken = new Set<number>();
    const cell = (x: number, y: number) => (Math.floor(x / 5) + 8192) * 32768 + Math.floor(y / 5) + 8192;
    for (const t of this.trees) taken.add(cell(t.x, t.y));
    const rails = c.lines.filter((l) => l.k === "rail" && boxesTouch(ringBox(l.p), this.view));
    const walls = c.buildings.map((b) => ringBox(b.r)).filter((b) => boxesTouch(b, this.view));
    const lines = c.holes.map((h) => ({ line: h.line, box: ringBox(h.line.flat()) }));
    const spruces = c.trees.filter((_, i) => i % 4 === 2).filter((k) => k === 0).length / Math.max(1, c.trees.length / 4);
    const { groves = 1, bushes = 0.2, wood } = this.rules ?? {};
    const suits = (x: number, y: number, lane: number) =>
      isOpen(this.exactSurface(x, y)) && !isBarren(this, x, y) &&
      !lines.some((l) => x > l.box[0] - lane && x < l.box[2] + lane && y > l.box[1] - lane && y < l.box[3] + lane && distToLine([x, y], l.line) < lane) &&
      !walls.some((b) => x > b[0] - 4 && x < b[2] + 4 && y > b[1] - 4 && y < b[3] + 4) &&
      this.pathDistance(x, y) >= 2.6 && this.firmDistance(x, y) >= 2.4 && !rails.some((l) => distToPath(x, y, l.p, false) < 6) &&
      !(["fairway", "green", "tee", "bunker"] as const).some((k) => this.distanceTo(k, x, y) < 5);
    const kindAt = (x: number, y: number, h: number): TreeKind => {
      const pick = 0.5 + 0.5 * noise2(x / 70, y / 70, this.seed + 26) + 0.35 * (h - 0.5);
      if (wood) return pick < wood[0] ? 0 : pick < wood[0] + wood[1] ? 1 : 2;
      return pick < 0.12 + spruces * 0.7 ? 0 : pick > 0.72 ? 2 : 1;
    };
    const cells = (step: number) => this.view.map((v) => Math.floor(v / step));

    const [i0, j0, i1, j1] = cells(PLANT_STEP);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const h = hash2(i, j, this.seed + 21);
        const x = (i + 0.1 + 0.8 * hash2(i, j, this.seed + 22)) * PLANT_STEP;
        const y = (j + 0.1 + 0.8 * hash2(i, j, this.seed + 23)) * PLANT_STEP;
        const grove = noise2(x / 46, y / 46, this.seed + 24);
        if (h > (0.06 + 0.8 * smoothstep((grove - 0.02) / 0.5)) * groves) continue;
        if (taken.has(cell(x, y)) || !suits(x, y, PLAY_LANE + 5 * hash2(i, j, this.seed + 25))) continue;
        fresh.push(...this.seedling(x, y, hash2(i, j, this.seed + 28) < bushes ? 3 : kindAt(x, y, hash2(i, j, this.seed + 27)), 0.72 + 0.5 * hash2(i, j, this.seed + 29)));
        taken.add(cell(x, y));
      }

    // Where nothing stands far and wide: a lone tree with a skirt of bushes, or just a thicket. Bushes may come closer to play.
    const [m0, n0, m1, n1] = cells(LONE_STEP);
    for (let i = m0; i <= m1; i++)
      for (let j = n0; j <= n1; j++) {
        const h = hash2(i, j, this.seed + 31);
        const x = (i + 0.2 + 0.6 * hash2(i, j, this.seed + 32)) * LONE_STEP;
        const y = (j + 0.2 + 0.6 * hash2(i, j, this.seed + 33)) * LONE_STEP;
        if (h > 0.82 * groves) continue;
        let crowd = false;
        for (let a = -2; a <= 2 && !crowd; a++) for (let b = -2; b <= 2 && !crowd; b++) crowd = taken.has(cell(x + a * 5, y + b * 5));
        if (crowd) continue;
        if (h < 0.5 * groves && (bushes <= 0.2 || hash2(i, j, this.seed + 40) >= bushes) && suits(x, y, PLAY_LANE - 3)) fresh.push(...this.seedling(x, y, kindAt(x, y, hash2(i, j, this.seed + 34)), 0.8 + 0.6 * hash2(i, j, this.seed + 35)));
        for (let k = 0; k < 2 + Math.floor(hash2(i, j, this.seed + 36) * 3); k++) {
          const t = hash2(i * 5 + k, j, this.seed + 37) * 6.28;
          const r = (h < 0.5 * groves ? 2.6 : 0.6) + hash2(i * 5 + k, j, this.seed + 38) * 2.2;
          const [bx, by] = [x + Math.cos(t) * r, y + Math.sin(t) * r];
          if (suits(bx, by, BUSH_LANE)) fresh.push(...this.seedling(bx, by, 3, 0.55 + 0.6 * hash2(i * 5 + k, j, this.seed + 39)));
        }
      }
    return fresh;
  }

  /** True when a cart can stand there. */
  private parkable(p: Vec2, region: number): boolean {
    const [x, y] = p;
    // Nobody could get onto the bridge or the jetty behind the cart.
    if (this.decks.some((d) => Math.abs((x - d.x) * d.cos + (y - d.y) * d.sin) < d.half + 5 && Math.abs(-(x - d.x) * d.sin + (y - d.y) * d.cos) < d.side + 1.6)) return false;
    if (this.net) return !this.softGround(x, y, 1.9) && this.distanceTo("green", x, y) > 3.4 && this.net.parkable(p, region);
    const k = this.plannedAt(x, y);
    if (!this.inside(x, y) || k === Surf.Water || k === Surf.Ice || k === Surf.Wetland || this.softGround(x, y, 1.9)) return false;
    if (this.fences.some((f) => long(f.x - x, f.y - y) < 4.2)) return false;
    return this.distanceTo("green", x, y) > 3.4 && this.walls.distance(x, y, 3.5) >= 3.5 && !this.treesNear(x, y).some((t) => long(t.x - x, t.y - y) < (t.kind === 3 ? 2.6 : 2.2));
  }

  /**
   * Place for the cart next to a ball: off to the side, neither in front of the player nor in front of the camera.
   * @param from where the cart is now. It can only be left where it can get to from there.
   */
  parkNear(p: Vec2, yaw: number, from?: Vec2): Vec2 {
    return this.net ? this.memo.ask(`park ${p} ${yaw} ${from}`, () => this.findParking(p, yaw, from)) : this.findParking(p, yaw, from);
  }

  private findParking(p: Vec2, yaw: number, from?: Vec2): Vec2 {
    const region = from && this.net ? this.net.regionOf(from) : 0;
    let best: Vec2 | null = null;
    let price = Infinity;
    for (const r of [5.5, 7, 9, 12, 16, 21, 27, 34, 42])
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        const [f, s] = [Math.cos(a) * r, Math.sin(a) * r];
        if (Math.abs(s) < 4.5 && (r < 12 || f > 0)) continue;
        const x = p[0] + Math.cos(yaw) * f - Math.sin(yaw) * s;
        const y = p[1] + Math.sin(yaw) * f + Math.cos(yaw) * s;
        // The camera stands behind the ball, a cart right next to it would fill the picture.
        const behind = f < -3 && Math.abs(s) < 9 ? 6 : 0;
        const cost = r + behind + (f > 4 ? 2 : 0) + (this.plannedAt(x, y) === Surf.Path ? -3 : 0) + (from ? dist([x, y], from) * 0.05 : 0);
        if (cost < price && this.parkable([x, y], region) && !this.isOut(x, y)) {
          price = cost;
          best = [x, y];
        }
      }
    // In the middle of the woods the cart waits where the trees begin.
    return best ?? (this.net && this.net.parkingBy(region || this.net.main, p)) ?? from ?? [p[0] - Math.sin(yaw) * 6, p[1] + Math.cos(yaw) * 6];
  }

  private price(x: number, y: number): number {
    const k = this.plannedAt(x, y);
    if (k === Surf.Path) return 1;
    // Between islands in the air nobody gets across anywhere but on the bridges of the map.
    if (this.airy && k === Surf.Water && this.seaDistance(x, y) < 0) return this.pathDistance(x, y) < 2 ? 1 : BLOCKED * 5;
    // Where a path of the map leads over a pond there is a bridge anyway.
    if (k === Surf.Water || k === Surf.Ice) return this.waterAreaDistance(x, y) >= 0 ? 30 : this.pathDistance(x, y) < 0 ? BLOCKED : BLOCKED * 5;
    if (k === Surf.Green || k === Surf.Bunker || k === Surf.Tee) return BLOCKED;
    if (this.distanceTo("green", x, y) < 3 || this.firmDistance(x, y) < 1.2) return BLOCKED * 0.4;
    // Corners of the path are cut a little afterwards.
    if (this.walls.distance(x, y, 4) < 4) return BLOCKED * 4;
    if (this.softGround(x, y, 1.9)) return BLOCKED * 0.4;
    if (this.treesNear(x, y).some((t) => long(t.x - x, t.y - y) < 2.4)) return 40;
    // Rather a longer way than one across a steep slope or through a fence.
    const extra = this.steep ? 1 + 6 * smoothstep((this.steepness(x, y) - 0.12) / 0.4) + (this.fences.some((f) => long(f.x - x, f.y - y) < 3.4) ? 8 : 0) : 1;
    return (k === Surf.Forest ? 3.4 : k === Surf.Wetland ? 6 : 2.1) * extra;
  }

  /** Every hole gets a path from the tee to the green. Mapped paths are used wherever they lead the right way. */
  private layCartPath(): { tee: Vec2; green: Vec2 } {
    const { line, pin } = this.hole;
    const [a, b] = [line[0], line[1]];
    const last = line[line.length - 2];
    const tee = this.parkNear(a, Math.atan2(b[1] - a[1], b[0] - a[0]));
    const green = this.parkNear(pin, Math.atan2(pin[1] - last[1], pin[0] - last[0]));
    const nav = new Nav(this.box, 4, 0.9, (x, y) => {
      const k = this.plannedAt(x, y);
      const lane = this.lineDistance(x, y);
      const mown = k === Surf.Fairway ? 9 : k === Surf.Semi ? 3 : 0;
      return this.price(x, y) + (k === Surf.Path ? 0 : mown + (lane < 16 ? 3.5 : 0) + (this.isOut(x, y) ? 6 : 0));
    });
    const way = resample(soften(nav.find(tee, green)).flat(), 2.4, false);
    const found: CourseLine[] = [];
    let run: Vec2[] = [];
    const close = () => {
      if (run.length > 3) found.push({ k: "path", w: CART_PATH, p: run.flat() });
      run = [];
    };
    // Between islands everything goes over a bridge, so the way turns into the path that leads to it before it comes to the edge.
    const near = this.airy ? JOIN + 1 : 3;
    way.forEach((p, i) => {
      if (this.plannedAt(p[0], p[1]) !== Surf.Path && !(this.airy && this.pathDistance(p[0], p[1]) < JOIN)) {
        if (!run.length && i > 0) run.push(snap(way[i - 1], this.paths.map((s) => s.line), near) ?? way[i - 1]);
        run.push(p);
      } else if (run.length) {
        run.push(snap(p, this.paths.map((s) => s.line), near) ?? p);
        close();
      }
    });
    close();
    if (!found.length) return { tee, green };

    for (const l of found) this.paths.push({ line: l, box: ringBox(l.p) });
    this.tiles.clear();
    for (const l of found)
      for (const [px, py] of resample(l.p, 1.5, false))
        for (let y = Math.floor(py) - 3; y <= py + 3; y++)
          for (let x = Math.floor(px) - 3; x <= px + 3; x++) {
            if (!this.inside(x, y)) continue;
            const i = (y - this.box[1]) * this.w + x - this.box[0];
            this.heights[i] = this.exactHeight(x, y);
            this.surf[i] = this.exactSurface(x, y);
          }
    return { tee, green };
  }

  private findBridges(): void {
    for (const { line, box } of this.paths) {
      const road = line.k === "road";
      const p = line.p;
      for (const s of this.streams) {
        if (!boxesTouch(box, s.box)) continue;
        const q = s.line.p;
        for (let i = 2; i < p.length; i += 2)
          for (let j = 2; j < q.length; j += 2) {
            const hit = crossing(p[i - 2], p[i - 1], p[i], p[i + 1], q[j - 2], q[j - 1], q[j], q[j + 1]);
            if (!hit || this.lineDistance(hit[0], hit[1]) > 160 || this.waterAreaDistance(hit[0], hit[1]) < 1) continue;
            if (this.bridges.some((b) => long(b.x - hit[0], b.y - hit[1]) < 3)) continue;
            const slant = Math.max(0.5, hit[2]);
            this.bridges.push({
              x: hit[0], y: hit[1], z: this.height(hit[0], hit[1]) + 0.05, yaw: Math.atan2(p[i + 1] - p[i - 1], p[i] - p[i - 2]),
              len: Math.min(12, (s.line.w + 2.4) / slant + line.w * 0.3), w: line.w, road, flat: true,
            });
          }
      }
      // Over a pond the deck runs from bank to bank.
      let start: Vec2 | null = null;
      let prev: Vec2 | null = null;
      for (const q of resample(p, 1.5, false)) {
        // All islands in the air hang on their bridges, also those far away.
        const wet = this.airy && this.beyond(q[0], q[1]) ? true : this.lineDistance(q[0], q[1]) < 160 && this.waterAreaDistance(q[0], q[1]) < 0 && (!this.airy || this.seaDistance(q[0], q[1]) > 2) && this.seaDistance(q[0], q[1]) > 0;
        if (wet && !start) start = prev ?? q;
        if (!wet && start) {
          const len = dist(start, q);
          if (this.airy && this.seaDistance((start[0] + q[0]) / 2, (start[1] + q[1]) / 2) < 0) {
            const [a, b] = [this.height(...start) + HUNG.lift, this.height(...q) + HUNG.lift];
            if (len < HUNG.most && !this.beyond(...start) && !this.beyond(...q))
              this.bridges.push({
                x: (start[0] + q[0]) / 2, y: (start[1] + q[1]) / 2, z: (a + b) / 2, yaw: Math.atan2(q[1] - start[1], q[0] - start[0]),
                len: len + 2 * HUNG.foot, w: line.w, road, flat: true, hung: { rise: b - a, sag: len * HUNG.sag },
              });
            start = null;
            prev = q;
            continue;
          }
          // Between two places on dry land there may be a puddle or a brook that needs a bridge.
          const wide = len > 3.2 || resample([...start, ...q], 0.25, false).filter((o) => this.waterAreaDistance(o[0], o[1]) < 0).length > 6;
          if (wide && len < 46)
            this.bridges.push({
              x: (start[0] + q[0]) / 2, y: (start[1] + q[1]) / 2, z: Math.max(this.height(...start), this.height(...q)) + 0.35,
              yaw: Math.atan2(q[1] - start[1], q[0] - start[0]), len: len + 1.6, w: line.w, road, flat: false,
            });
          start = null;
        }
        prev = q;
      }
    }
  }

  /** A brook that no path crosses near the hole gets footbridges of its own, wide enough for the cart. */
  private addFootbridges(): void {
    for (const s of this.streams) {
      if (!boxesTouch(s.box, this.box)) continue;
      const way = resample(s.line.p, 2, false);
      for (let i = 2; i < way.length - 2; i++) {
        const [x, y] = way[i];
        const off = this.lineDistance(x, y);
        if (!this.inside(x, y) || off < 9 || off > 45 || this.waterAreaDistance(x, y) < 6) continue;
        if (this.bridges.some((b) => long(b.x - x, b.y - y) < 52)) continue;
        const flow = Math.atan2(way[i + 2][1] - way[i - 2][1], way[i + 2][0] - way[i - 2][0]);
        const len = s.line.w + 2.8;
        const banks = [-1, 1].flatMap((k) => [len / 2 + 0.6, len / 2 + 3].map((d): Vec2 => [x - Math.sin(flow) * d * k, y + Math.cos(flow) * d * k]));
        const firm = banks.every(([u, v]) => {
          const k = this.plannedAt(u, v);
          return this.inside(u, v) && (isOpen(k) || k === Surf.Semi || k === Surf.Fairway || k === Surf.Forest) && !this.treesNear(u, v).some((t) => long(t.x - u, t.y - v) < 2);
        });
        if (firm) this.bridges.push({ x, y, z: this.height(x, y) + 0.05, yaw: flow + Math.PI / 2, len, w: CART_PATH, road: false, flat: true });
      }
    }
  }

  /** Two paths may cross the same water side by side. Then both bridges are a little narrower, or there is only one. The same goes for a bridge next to a house. */
  private partBridges(): void {
    const { bridges } = this;
    for (let i = 0; i < bridges.length; i++)
      for (let j = i + 1; j < bridges.length; j++) {
        const over = -gapBetween(bridgeSolid(bridges[i]), bridgeSolid(bridges[j]));
        if (over < 0) continue;
        for (const b of [bridges[i], bridges[j]]) b.w = Math.max(1.7, b.w - over - 0.05);
        if (gapBetween(bridgeSolid(bridges[i]), bridgeSolid(bridges[j])) < 0) bridges.splice(j--, 1);
      }
    // In a town a street may cross a brook right along the wall of a house.
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      const wall = this.walls.clash(bridgeSolid(b));
      if (!wall) continue;
      b.w -= 2 * (0.1 - gapBetween(bridgeSolid(b), wall));
      if (b.w < 1.7 || this.walls.clash(bridgeSolid(b))) bridges.splice(i--, 1);
    }
  }

  /** Top of a bridge deck at a place, null off the bridges. */
  deckAt(x: number, y: number): number | null {
    for (const b of this.bridges) {
      const [dx, dy] = [x - b.x, y - b.y];
      const f = dx * Math.cos(b.yaw) + dy * Math.sin(b.yaw);
      const s = -dx * Math.sin(b.yaw) + dy * Math.cos(b.yaw);
      if (Math.abs(f) < b.len / 2 && Math.abs(s) < b.w / 2 + 0.6) return b.hung ? b.z + (b.hung.rise * f) / b.len - b.hung.sag * sagAt(f, b.len / 2) : b.z;
    }
    return null;
  }

  /** What `deckNear` has found, always in the same place: it is asked in every step of a ball. */
  private readonly on: { deck: Deck | null; beyond: number; end: number; along: number } = { deck: null, beyond: 0, end: 1, along: 0 };
  /** Bridge or jetty at a place and how far beyond the end of its deck that is, 0 on the deck itself. The next call writes over what comes back. */
  private deckNear(x: number, y: number, inset = 0): Readonly<On> | null {
    const { decks, on } = this;
    for (let i = 0; i < decks.length; i++) {
      const deck = decks[i];
      const dx = x - deck.x;
      const dy = y - deck.y;
      if (Math.abs(-dx * deck.sin + dy * deck.cos) > deck.side - inset) continue;
      const along = dx * deck.cos + dy * deck.sin;
      const beyond = Math.abs(along) - deck.half;
      if (beyond > deck.ramp) continue;
      on.deck = deck;
      on.beyond = Math.max(0, beyond);
      on.end = Math.sign(along) || 1;
      on.along = along;
      return on as On;
    }
    return null;
  }

  /** Height of whatever carries a ball or a foot: the deck of a bridge, the slope that leads onto it or the ground as given. */
  overDecks(x: number, y: number, ground: number): number {
    const on = this.deckNear(x, y);
    if (!on) return ground;
    const { z, ramp, climb, sag, half } = on.deck;
    if (sag) return Math.max(ground, z + climb * on.along - sag * sagAt(on.along, half));
    return Math.max(ground, on.beyond ? z - ((z - ground) * on.beyond) / ramp : z);
  }

  /** Whether a place is a bridge or a jetty, or the slope that leads onto it. `inset` keeps away from the side edges. */
  onDeck(x: number, y: number, inset = 0): boolean {
    return this.deckNear(x, y, inset) !== null;
  }

  /** Whether water, sand, a green, a tee or a cliff is closer than `room`, or the ground is too steep: no cart may go there. */
  softGround(x: number, y: number, room: number): boolean {
    const t = this.tile(x, y);
    if (this.steep && this.steepness(x, y) > STEEP && this.lineSide(t.paths, x, y) > 0.8) return true;
    if (t.streams.length && this.lineSide(t.streams, x, y) < room) return true;
    for (const p of t.shapes) {
      const { k, z } = p.s.area;
      const reach = room + (z === undefined ? 0 : this.ledge);
      if ((k === "water" || k === "bunker" || k === "green" || k === "tee" || (z !== undefined && this.ledge)) && this.signed(p, x, y, reach) < reach) return true;
    }
    return false;
  }

  // ---- lookups used every simulation step ----------------------------------

  inside(x: number, y: number): boolean {
    return x >= this.box[0] && y >= this.box[1] && x < this.box[2] && y < this.box[3];
  }

  /**
   * Whether an island in the air has ended here. The ground is known to go on level in the grid of heights, so that its last
   * metre is as even as it looks, and this alone tells where there is nothing below any more.
   */
  beyond(x: number, y: number): boolean {
    if (!this.airy) return false;
    if (!this.edges.covers(x, y)) return this.seaDistance(x, y) < 0;
    // A pond on an island has a bank as well.
    return this.edges.bankAt(x, y) < 0 && this.seaDistance(x, y) < 1;
  }

  /** Smooth ground height, that of the clouds beside an island in the air. */
  height(x: number, y: number): number {
    return this.airy && this.beyond(x, y) ? this.clouds : this.groundAt(x, y);
  }

  private groundAt(x: number, y: number): number {
    if (!this.inside(x, y)) return this.exactHeight(x, y);
    const fx = x - this.box[0];
    const fy = y - this.box[1];
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const u = fx - i;
    const v = fy - j;
    const at = j * this.w + i;
    const g = this.heights;
    return (g[at] * (1 - u) + g[at + 1] * u) * (1 - v) + (g[at + this.w] * (1 - u) + g[at + this.w + 1] * u) * v;
  }

  /** Same with bridges and jetties, that is where a ball lands. */
  topAt(x: number, y: number): number {
    return this.overDecks(x, y, this.height(x, y));
  }

  /** Slope under a ball, planks included, written into `out`. */
  topSlope(x: number, y: number, out: Vec2 = [0, 0]): Vec2 {
    const on = this.deckNear(x, y);
    if (!on) return this.slope(x, y, out);
    out[0] = out[1] = 0;
    if (on.deck.sag) {
      const { deck, along } = on;
      const free = deck.half - HUNG.foot;
      const fall = deck.climb + (Math.abs(along) < free ? (2 * deck.sag * along) / (free * free) : 0);
      out[0] = deck.cos * fall;
      out[1] = deck.sin * fall;
      return out;
    }
    if (!on.beyond) return out;
    const { deck, end } = on;
    const fall = (-(deck.z - Math.min(deck.z, this.height(x, y))) / deck.ramp) * end;
    out[0] = deck.cos * fall;
    out[1] = deck.sin * fall;
    return out;
  }

  /** Slope of the ground (dz/dx, dz/dy), written into `out`. */
  slope(x: number, y: number, out: Vec2 = [0, 0]): Vec2 {
    const e = 0.75;
    // The edge of an island is no slope: its ground counts on both sides of it, not the clouds far below.
    if (this.airy) {
      out[0] = (this.groundAt(x + e, y) - this.groundAt(x - e, y)) / (2 * e);
      out[1] = (this.groundAt(x, y + e) - this.groundAt(x, y - e)) / (2 * e);
      return out;
    }
    out[0] = (this.height(x + e, y) - this.height(x - e, y)) / (2 * e);
    out[1] = (this.height(x, y + e) - this.height(x, y - e)) / (2 * e);
    return out;
  }
  private readonly tilt: Vec2 = [0, 0];
  /** How steep the ground is, whatever the direction. */
  private steepness(x: number, y: number): number {
    const tilt = this.slope(x, y, this.tilt);
    return long(tilt[0], tilt[1]);
  }

  /**
   * What a ball lies on: whatever the player sees there. The edges are those of the picture, which rounds the corners of
   * the map, see edges.ts. What lies on top of something else counts, planks over water as well as a path across a fairway.
   */
  surfaceAt(x: number, y: number): SurfId {
    if (this.deckNear(x, y)) return Surf.Path;
    const { edges } = this;
    if (!edges.covers(x, y)) return this.plannedAt(x, y);
    if (this.strips.at(x, y)) return this.onPeg(x, y) ? Surf.Tee : Surf.Path;
    if (edges.bankAt(x, y) < 0) return this.frozen && this.lineSide(this.tile(x, y).streams, x, y) >= 0 ? Surf.Ice : Surf.Water;
    const lawns = edges.lawnsAt(x, y);
    const green = lawns[1];
    if (green < 0) return Surf.Green;
    if (lawns[2] < 0) return Surf.Bunker;
    if (lawns[3] < 0) return Surf.Tee;
    if (green < FRINGE) return Surf.Fringe;
    if (lawns[0] < 0) return Surf.Fairway;
    if (lawns[0] < SEMI || green < FRINGE + SEMI) return Surf.Semi;
    const k = this.evenAt(x, y);
    return k !== null && WILD.has(k) ? k : this.openGround(this.tile(x, y), x, y);
  }

  /** Where the first ball of the hole stands on its peg. A few maps lead a road right over the tee. */
  private onPeg(x: number, y: number): boolean {
    const tee = this.hole.line[0];
    return long(tee[0] - x, tee[1] - y) < 0.3;
  }

  /**
   * The same by the outlines of the map alone. Trees, furniture and the paths of the game are put down by it, and so is the
   * way of the cart: all of that stands where it stands, however the edges are drawn.
   */
  plannedAt(x: number, y: number): SurfId {
    const k = this.evenAt(x, y) ?? this.exactSurface(x, y);
    return (k === Surf.Water || k === Surf.Ice) && this.deckNear(x, y) ? Surf.Path : k;
  }

  private get strips(): Strips {
    return (this.laid ??= new Strips(this.paths.map((p) => p.line), (x, y) => this.hasStrip(x, y)));
  }

  /** Whether a path that leads through a place is drawn there as a strip on the ground. Over water there are bridges, those of the railway included. */
  hasStrip(x: number, y: number): boolean {
    const [x0, y0, x1, y1] = this.view;
    return x >= x0 && x <= x1 && y >= y0 && y <= y1 && this.lineDistance(x, y) <= 170 && this.waterAreaDistance(x, y) >= 0;
  }

  /** What the path, the street or the deck at a place is made of, null away from them. */
  pavingAt(x: number, y: number): Paving | null {
    const on = this.deckNear(x, y);
    if (on) return on.deck.road ? "hard" : "wood";
    const line = this.strips.at(x, y);
    return line && pavingOf(line);
  }

  /** Share of a puddle at a place while it rains, from 0 to 1. It is where the picture shows it, see puddles.ts. */
  puddleAt(x: number, y: number): number {
    if (this.frozen || !this.inside(x, y) || !mayHold(x, y) || this.deckNear(x, y)) return 0;
    const path = this.strips.at(x, y);
    const bank = this.edges.bankAt(x, y);
    if (!path && bank < 0) return 0;
    // Water runs off a slope.
    const even = smoothstep((1 / long(this.steepness(x, y), 1) - 0.985) / 0.012);
    if (!even) return 0;
    if (path) return puddleOn(x, y, even, true);
    const lawns = this.edges.lawnsAt(x, y);
    const tended = Math.min(lawns[1], lawns[2], lawns[3]);
    const pools = smoothstep((tended - 0.6) / 1.6) * even;
    return pools ? puddleOn(x, y, pools * bankPools(x, y, bank), false) : 0;
  }

  /** The rock, the wall or the vine that somebody at this place and height would be in, null in the open. */
  barrier(x: number, y: number, z: number, room: number): Barrier | null {
    if (!this.barriers.size) return null;
    for (const s of this.hard.around(x, y, room)) {
      const b = this.barriers.get(s)!;
      if (z < b.z + s.to && z > b.z + s.from && gapTo(s, x, y) < room) return b;
    }
    return null;
  }

  /** Share of the wind of this hole that blows at some height above the sea. Only on a heap it is not the same everywhere. */
  gust(z: number): number {
    if (!this.rules?.wind || !this.course.hills) return 1;
    const [low, high] = spanOf(this.course.hills);
    return windUp(this.rules, z - low, high - low);
  }

  /** How much hot air from a vent holds up a ball in the air at some height above the sea, in m/s². */
  lift(x: number, y: number, z: number): number {
    return this.vents.length ? liftOver(this.vents, x, y, z) : 0;
  }

  /** Number of the firm cloud that somebody at this place and height is in, -1 in clear air. */
  cushionAt(x: number, y: number, z: number): number {
    return this.cushions.length ? cushionAt(this.cushions, x, y, z) : -1;
  }

  /** Whether the water at a place is lava. */
  lavaAt(x: number, y: number): boolean {
    return this.molten && this.seaDistance(x, y) > 0;
  }

  /** The kind of ground if it is the same all around a place, else somebody has to look closer. */
  private evenAt(x: number, y: number): SurfId | null {
    if (!this.inside(x, y)) return null;
    const i = Math.floor(x - this.box[0]);
    const j = Math.floor(y - this.box[1]);
    const at = j * this.w + i;
    const a = this.surf[at];
    return a === this.surf[at + 1] && a === this.surf[at + this.w] && a === this.surf[at + this.w + 1] ? (a as SurfId) : null;
  }

  isOut(x: number, y: number): boolean {
    if (!this.inside(x, y)) return true;
    for (const r of this.outline) if (inRing(x, y, r)) return false;
    for (const r of this.outline) if (distToPath(x, y, r, true) < OUT_TOLERANCE) return false;
    return true;
  }

  /** Trees that may reach as far as a place. With `out` they are written into that list. */
  treesNear(x: number, y: number, out: Tree[] = []): readonly Tree[] {
    let n = 0;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const list = this.treeGrid.get(this.tileKey(x + i * 5, y + j * 5));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const at = out.indexOf(list[k]);
          if (at < 0 || at >= n) out[n++] = list[k];
        }
      }
    if (out.length !== n) out.length = n;
    return out;
  }

  /** Playable spot next to the water, on the way back towards where the ball came from. */
  dropPoint(entry: Vec2, from: Vec2): Vec2 {
    const d = long(from[0] - entry[0], from[1] - entry[1]);
    if (d < 1) return from;
    const u: Vec2 = [(from[0] - entry[0]) / d, (from[1] - entry[1]) / d];
    for (let s = 1.5; s < d; s += 1) {
      for (const side of [0, 3, -3, 7, -7]) {
        const x = entry[0] + u[0] * s - u[1] * side;
        const y = entry[1] + u[1] * s + u[0] * side;
        const k = this.surfaceAt(x, y);
        if (k === Surf.Water || k === Surf.Bunker || k === Surf.Wetland || this.isOut(x, y)) continue;
        if (this.firmDistance(x, y) > 1.6 && !this.treesNear(x, y).some((t) => long(t.x - x, t.y - y) < 3.2)) return [x, y];
      }
    }
    return from;
  }

  /** Whether the golfer can stand next to a ball here, whichever way he wants to play it: on dry ground and in nobody's branches. */
  private playable(x: number, y: number): boolean {
    return this.openWater(x, y) >= 1.35 && !this.onDeck(x, y, -1.4) && this.solids.distance(x, y, 1.5) >= 1.5;
  }

  /**
   * Where a ball that has come to rest here is played from. That is where it lies, unless there is no room for the golfer:
   * then it is put down on the nearest place with the same kind of ground, never closer to the hole.
   */
  relief(ball: Vec2): Vec2 {
    return this.memo.ask(`relief ${ball}`, () => this.findRelief(ball));
  }

  private findRelief(ball: Vec2): Vec2 {
    if (this.playable(...ball)) return ball;
    const { pin } = this.hole;
    const kind = this.surfaceAt(...ball);
    const far = dist(ball, pin) - 0.01;
    const hazard = (k: SurfId) => k === Surf.Water || k === Surf.Bunker || k === Surf.Green || k === Surf.Tee;
    const wet = kind === Surf.Water || kind === Surf.Path || kind === Surf.Wetland;
    for (const [from, to, same, back] of [[0.25, 6, true, true], [0.25, 14, false, true], [0.5, 45, false, false]] as const) {
      if (same && wet) continue;
      for (let r = from; r <= to; r += r < 6 ? 0.25 : 0.5)
        for (let i = 0; i < 28; i++) {
          const a = (i / 28) * Math.PI * 2 + r;
          const [x, y] = [ball[0] + Math.cos(a) * r, ball[1] + Math.sin(a) * r];
          const k = this.surfaceAt(x, y);
          if (!this.inside(x, y) || this.isOut(x, y) || (same ? k !== kind : hazard(k)) || (back && dist([x, y], pin) < far) || !this.playable(x, y)) continue;
          return [x, y];
        }
    }
    return ball;
  }

  // ---- exact evaluation from the polygons ----------------------------------

  private tileKey(x: number, y: number): number {
    return (Math.floor(x / TILE) + 4096) * 8192 + Math.floor(y / TILE) + 4096;
  }

  /**
   * Works out where the paths are laid and then all tiles of the hole, one at a time. Otherwise that happens when a ball first
   * gets there, and then the picture stands still: for the paths alone or for a tile with a river it takes longer than one may.
   */
  *survey(): Generator<void> {
    void this.strips;
    yield;
    const [x0, y0, x1, y1] = this.view;
    for (let y = y0; y < y1 + TILE; y += TILE)
      for (let x = x0; x < x1 + TILE; x += TILE) {
        this.tile(x, y);
        yield;
      }
  }

  /** Shapes that can influence anything inside the tile, reduced to the edges that matter. */
  private tile(x: number, y: number): Tile {
    const key = this.tileKey(x, y);
    let t = this.tiles.get(key);
    if (!t) {
      const tx = Math.floor(x / TILE) * TILE + TILE / 2;
      const ty = Math.floor(y / TILE) * TILE + TILE / 2;
      const reach = TILE * 0.71 + REACH + 4;
      const b: Box = [tx - reach, ty - reach, tx + reach, ty + reach];
      const shapes: Piece[] = [];
      for (const s of this.shapes) {
        if (!boxesTouch(s.box, b)) continue;
        const near: number[] = [];
        const ring: number[] = [];
        const seams = this.seamsOf(s);
        const joined: number[] = [];
        let mid = 0;
        s.area.r.forEach((r, k) => {
          for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
            if (squareToSegment(tx, ty, r[j], r[j + 1], r[i], r[i + 1]) < reach * reach) {
              near.push(r[j], r[j + 1], r[i], r[i + 1]);
              ring.push(1 << k);
              if (seams) joined.push(seams[k][i >> 1]);
            }
          if (k < 31 && inRing(tx - TILE / 2 + START[0], ty - TILE / 2 + START[1], r)) mid |= 1 << k;
        });
        if (near.length) shapes.push({ s, edges: new Float32Array(near), ring: s.area.r.length < 31 ? Int32Array.from(ring) : null, mid, seams: seams && Uint8Array.from(joined) });
        else if (inArea(tx, ty, s.area.r)) shapes.push({ s, edges: null, ring: null, mid, seams: null });
      }
      const cut = (list: Stream[]) => {
        const near: number[] = [];
        for (const { line, box } of list) {
          if (!boxesTouch(box, b)) continue;
          const p = line.p;
          for (let i = 2; i < p.length; i += 2)
            if (distToSegment(tx, ty, p[i - 2], p[i - 1], p[i], p[i + 1]) < reach + line.w)
              near.push(p[i - 2], p[i - 1], p[i], p[i + 1], line.w / 2);
        }
        return new Float32Array(near);
      };
      t = { shapes, streams: cut(this.streams), paths: cut(this.paths), seamed: shapes.some((p) => p.seams?.includes(1)) };
      this.tiles.set(key, t);
    }
    return t;
  }

  /** Which edges of a water have another one right behind them, ring by ring. Null where it touches none. */
  private seamsOf(s: Shape): Uint8Array[] | null {
    if (s.area.k !== "water") return null;
    let all = this.seams.get(s);
    if (all !== undefined) return all;
    all = null;
    const reach: Box = [s.box[0] - BEHIND, s.box[1] - BEHIND, s.box[2] + BEHIND, s.box[3] + BEHIND];
    const others = this.shapes.filter((o) => o !== s && o.area.k === "water" && boxesTouch(o.box, reach));
    const [x0, y0, x1, y1] = this.view;
    for (const [k, r] of others.length ? s.area.r.entries() : []) {
      // Away from the water, that is out of the outline and into the holes.
      const out = (ringArea(r) > 0 ? 1 : -1) * (k ? -1 : 1);
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const [dx, dy] = [r[i] - r[j], r[i + 1] - r[j + 1]];
        const l = long(dx, dy) || 1;
        const [mx, my] = [(r[i] + r[j]) / 2, (r[i + 1] + r[j + 1]) / 2];
        if (mx < x0 || my < y0 || mx > x1 || my > y1) continue;
        const water = (off: number) => {
          const [x, y] = [mx + (dy / l) * out * off, my - (dx / l) * out * off];
          return others.some(({ box: b, area }) => x > b[0] && x < b[2] && y > b[1] && y < b[3] && inArea(x, y, area.r));
        };
        // There may be a crack in between, or only a narrow strip of the other one.
        if (!water(BEHIND) && !water(BEHIND / 4)) continue;
        all ??= s.area.r.map((ring) => new Uint8Array(ring.length / 2));
        all[k][i >> 1] = 1;
      }
    }
    this.seams.set(s, all);
    return all;
  }

  private contains(p: Piece, x: number, y: number): boolean {
    const { edges: e, ring } = p;
    if (!e) return true;
    const b = p.s.box;
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
    if (!ring) return inArea(x, y, p.s.area.r);
    // On the way from the start in the tile, first along x and then along y, every edge that is crossed turns inside into outside.
    const tx = Math.floor(x / TILE) * TILE + START[0];
    const ty = Math.floor(y / TILE) * TILE + START[1];
    let within = p.mid;
    for (let i = 0; i < e.length; i += 4) {
      const ax = e[i];
      const ay = e[i + 1];
      const bx = e[i + 2];
      const by = e[i + 3];
      if (ay > ty !== by > ty) {
        const at = ((ax - bx) * (ty - by)) / (ay - by) + bx;
        if (tx < at !== x < at) within ^= ring[i >> 2];
      }
      if (ax > x !== bx > x) {
        const at = ((ay - by) * (x - bx)) / (ax - bx) + by;
        if (ty < at !== y < at) within ^= ring[i >> 2];
      }
    }
    // In the outline and in none of its holes.
    return within === 1;
  }

  /** Signed distance to a shape, negative inside, cut off at `reach` outside. */
  private signed(p: Piece, x: number, y: number, reach: number): number {
    const e = p.edges;
    if (!e) return -FAR;
    const b = p.s.box;
    if (x < b[0] - reach || x > b[2] + reach || y < b[1] - reach || y > b[3] + reach) return FAR;
    let d = FAR * FAR;
    for (let i = 0; i < e.length; i += 4) {
      const near = squareToSegment(x, y, e[i], e[i + 1], e[i + 2], e[i + 3]);
      if (near < d) d = near;
    }
    d = Math.sqrt(d);
    return this.contains(p, x, y) ? -d : d;
  }

  /** Distance to the bank of ponds, rivers and the sea, negative in the water. Where two of them touch there is no bank. */
  private pondSide(t: Tile, x: number, y: number): number {
    let bank = FAR * FAR;
    let seam = FAR * FAR;
    let within = false;
    for (const p of t.shapes) {
      if (p.s.area.k !== "water") continue;
      const { edges: e, seams } = p;
      if (!e) within = true;
      if (!e) continue;
      const b = p.s.box;
      if (x < b[0] - REACH || x > b[2] + REACH || y < b[1] - REACH || y > b[3] + REACH) continue;
      for (let i = 0; i < e.length; i += 4) {
        const near = squareToSegment(x, y, e[i], e[i + 1], e[i + 2], e[i + 3]);
        if (seams && seams[i >> 2]) {
          if (near < seam) seam = near;
        } else if (near < bank) bank = near;
      }
      within ||= this.contains(p, x, y);
    }
    // A crack between two maps of one and the same water is water too.
    return within || (seam < bank && seam < BEHIND * BEHIND) ? -Math.sqrt(bank) : Math.sqrt(Math.min(bank, seam));
  }

  private lineSide(e: Float32Array, x: number, y: number): number {
    let best = FAR;
    for (let i = 0; i < e.length; i += 5) {
      const d = distToSegment(x, y, e[i], e[i + 1], e[i + 2], e[i + 3]) - e[i + 4];
      if (d < best) best = d;
    }
    return best;
  }

  waterDistance(x: number, y: number): number {
    const t = this.tile(x, y);
    const brook = this.lineSide(t.streams, x, y);
    const pond = this.pondSide(t, x, y);
    const d = Math.min(brook, pond);
    if (brook >= MOUTH || pond >= MOUTH) return d;
    // Both are close: the land between them ends in a round corner.
    return Math.max(MOUTH, d) - long(MOUTH - brook, MOUTH - pond);
  }

  /** Distance to the edge of firm ground: to water, or to the face of a cliff. */
  firmDistance(x: number, y: number): number {
    const d = this.waterDistance(x, y);
    if (!this.ledge) return d;
    let low = FAR;
    for (const p of this.tile(x, y).shapes) if (p.s.area.z !== undefined) low = Math.min(low, this.signed(p, x, y, REACH + LEDGE));
    return Math.min(d, low - this.ledge);
  }

  /** Same without the ice that carries a golfer. */
  openWater(x: number, y: number): number {
    return this.frozen ? this.lineSide(this.tile(x, y).streams, x, y) : this.firmDistance(x, y);
  }

  /** Distance to the sea, negative in it. */
  seaDistance(x: number, y: number): number {
    let d = FAR;
    for (const p of this.tile(x, y).shapes) if (p.s.area.k === "water" && p.s.area.z !== undefined) d = Math.min(d, this.signed(p, x, y, REACH));
    return d;
  }

  /** Same for ponds and rivers only, without the streams. */
  waterAreaDistance(x: number, y: number): number {
    return this.pondSide(this.tile(x, y), x, y);
  }

  /** Distance to the edge of the nearest path or road, negative on it. */
  pathDistance(x: number, y: number): number {
    return this.lineSide(this.tile(x, y).paths, x, y);
  }

  /** Distance to the edge of whatever is played or driven on: path, tee, fairway, green or bunker. Not above zero on it, cut off at `reach`. */
  playDistance(x: number, y: number, reach: number): number {
    const t = this.tile(x, y);
    let d = Math.min(reach, this.lineSide(t.paths, x, y));
    for (const p of t.shapes) {
      const { k } = p.s.area;
      if (k === "fairway" || k === "green" || k === "tee" || k === "bunker") d = Math.min(d, this.signed(p, x, y, d));
    }
    return d;
  }

  distanceTo(kind: Area["k"], x: number, y: number): number {
    let d = FAR;
    for (const p of this.tile(x, y).shapes) if (p.s.area.k === kind) d = Math.min(d, this.signed(p, x, y, REACH));
    return d;
  }

  /** What the map says about a place. Where a ball lies, `surfaceAt` knows. */
  exactSurface(x: number, y: number): SurfId {
    const t = this.tile(x, y);
    const onPath = this.lineSide(t.paths, x, y) < 0;
    const brook = this.lineSide(t.streams, x, y);
    if (!onPath && (brook < 0 || (brook < MOUTH && this.waterDistance(x, y) < 0))) return Surf.Water;
    let fairway = FAR;
    let green = FAR;
    let bunker = false;
    let tee = false;
    for (const p of t.shapes) {
      const k = p.s.area.k;
      if (k === "fairway") fairway = Math.min(fairway, this.signed(p, x, y, SEMI));
      else if (k === "green") green = Math.min(green, this.signed(p, x, y, FRINGE + SEMI));
      else if ((k === "water" || k === "bunker" || k === "tee") && this.contains(p, x, y)) {
        if (k === "water") return this.frozen ? Surf.Ice : Surf.Water;
        if (k === "bunker") bunker = true;
        else tee = true;
      }
    }
    if (t.seamed && this.pondSide(t, x, y) < 0) return this.frozen ? Surf.Ice : Surf.Water;
    if (green < 0) return Surf.Green;
    if (bunker) return Surf.Bunker;
    if (tee) return Surf.Tee;
    if (green < FRINGE) return Surf.Fringe;
    if (onPath) return Surf.Path;
    if (fairway < 0) return Surf.Fairway;
    if (fairway < SEMI || green < FRINGE + SEMI) return Surf.Semi;
    return this.openGround(t, x, y);
  }

  /** What there is where nobody mows for the game. */
  private openGround(t: Tile, x: number, y: number): SurfId {
    let best: SurfId = Surf.Rough;
    for (const p of t.shapes) {
      const { k } = p.s.area;
      if (k === "fairway" || k === "green" || k === "tee" || k === "bunker" || k === "water" || !this.contains(p, x, y)) continue;
      // Open sand plays like that in a bunker.
      if (k === "sand") return Surf.Bunker;
      if (best === Surf.Rough) best = k === "wetland" ? Surf.Wetland : k === "field" ? Surf.Field : Surf.Forest;
    }
    return best === Surf.Rough && this.wild.at(x, y) > 0 ? Surf.Tall : best;
  }

  /** Metres to the edge of the next path, wood, marsh, field or beach, negative in it, `reach` at most. Up to there grass can grow. */
  grassRoom(x: number, y: number, reach: number): number {
    const t = this.tile(x, y);
    let d = Math.min(reach, this.lineSide(t.paths, x, y));
    for (const p of t.shapes) {
      const { k } = p.s.area;
      if (k === "forest" || k === "wetland" || k === "field" || k === "sand") d = Math.min(d, this.signed(p, x, y, reach));
    }
    return this.molten && d > -2 ? Math.min(d, this.ashAt(x, y, reach)) : d;
  }

  /**
   * Metres to the black ash that lies around the holes of a volcano, negative in it. Something is green only around whatever is played,
   * along the coast, and in islands of dry tall grass. It is there for the eye only, the ball does not know it.
   */
  ashAt(x: number, y: number, reach: number): number {
    const low = 1 - smoothstep((this.base(x, y) - 5) / 7);
    const lush = (isBarren(this, x, y) ? 9 : 15) + 11 * noise2(x / 37, y / 37, 91) + 5 * noise2(x / 11, y / 11, 92) + 16 * low;
    return Math.min(reach, Math.max(lush - this.careDistance(x, y), this.tallness(x, y)));
  }

  /** Metres to the closest lawn that is taken care of, `CARED` at most and as good as a grid of four metres can be. `playDistance` does not see that far. */
  private careDistance(x: number, y: number): number {
    const STEP = 4;
    const [x0, y0, x1, y1] = this.view;
    const w = Math.ceil((x1 - x0) / STEP) + 2;
    const h = Math.ceil((y1 - y0) / STEP) + 2;
    if (!this.care) {
      this.care = new Float32Array(w * h).fill(CARED);
      const lawns = this.shapes.filter(({ area: { k } }) => k === "fairway" || k === "green" || k === "tee" || k === "bunker");
      for (let j = 0, i = 0; j < h; j++)
        for (let k = 0; k < w; k++, i++) {
          const [px, py] = [x0 + k * STEP, y0 + j * STEP];
          for (const { area, box: b } of lawns) {
            const d = this.care[i];
            if (px < b[0] - d || px > b[2] + d || py < b[1] - d || py > b[3] + d) continue;
            this.care[i] = inArea(px, py, area.r) ? 0 : Math.min(d, distToPath(px, py, area.r[0], true));
          }
        }
    }
    const u = clamp((x - x0) / STEP, 0, w - 1.001);
    const v = clamp((y - y0) / STEP, 0, h - 1.001);
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const at = j * w + i;
    const { care } = this;
    return lerp(lerp(care[at], care[at + 1], u - i), lerp(care[at + w], care[at + w + 1], u - i), v - j);
  }

  /** Metres into the tall grass, negative where the rough is mown. It knows nothing about whatever else may be on the ground there. */
  tallness(x: number, y: number): number {
    return this.wild.at(x, y);
  }

  /** Undulation without any golf features. */
  base(x: number, y: number): number {
    if (this.land) return this.land.height(x, y);
    const { relief: r, hills } = this.course;
    return (hills ? hillAt(hills, x, y) : 0) + r * (0.78 * noise2(x / 150, y / 150, this.seed) + 0.22 * noise2(x / 58, y / 58, this.seed + 1));
  }

  exactHeight(x: number, y: number): number {
    const t = this.tile(x, y);
    let h = this.base(x, y);
    let sand = FAR;
    let bank = BANK;
    let [pull, sum] = [0, 0];
    for (const p of t.shapes) {
      const s = p.s;
      const { k } = s.area;
      if (k === "green" || k === "tee") {
        const d = this.signed(p, x, y, s.wide);
        if (d >= s.wide) continue;
        // Next to a green the bank is short and steep, so that the green itself stays level.
        if (k === "green") bank = Math.min(bank, 2 + (BANK - 2) * smoothstep(Math.max(0, d) / s.wide));
        const top = s.gz + (x - s.cx) * s.gx + (y - s.cy) * s.gy + (k === "green" ? s.wave * noise2(x / 9, y / 9, this.seed + 2) : 0);
        const share = smoothstep(1 - Math.max(0, d) / s.wide);
        if (!this.land) h += (top - h) * share;
        else {
          // Tees on a hill stand like steps. Between two of them the closer one has more of a say, and neither bends the other.
          const weight = share / (1.0001 - share);
          pull += weight;
          sum += weight * top;
        }
      } else if (k === "bunker") sand = Math.min(sand, this.signed(p, x, y, 2));
    }
    if (pull) h = (h + sum) / (1 + pull);
    if (sand < 0) h -= (this.rules?.pots ?? 0.7) * smoothstep(-sand / 2.4) - 0.1;
    else if (sand < 2) h += 0.1 * smoothstep(1 - sand / 2);

    if (t.streams.length) {
      const d = this.lineSide(t.streams, x, y);
      if (d < STREAM_BANK) {
        const bridge = smoothstep(this.lineSide(t.paths, x, y) / 1.5);
        const deep = 0.55 * (1 - easeOut(Math.max(0, d) / STREAM_BANK));
        h -= deep * bridge;
      }
    }
    if (this.ledge)
      for (const p of t.shapes) {
        // A beach at the foot of the cliffs.
        const { k, z } = p.s.area;
        if (k !== "sand" || z === undefined) continue;
        const d = this.signed(p, x, y, CLIFF);
        const low = z + 0.4 * noise2(x / 16, y / 16, this.seed + 3);
        if (d < CLIFF) h = d <= 0 ? low : low + (Math.max(h, low) - low) * easeOut(d / CLIFF);
      }
    for (const p of t.shapes) {
      const s = p.s;
      // An island in the air does not slope down to the clouds below it, see `beyond`.
      if (s.area.k !== "water" || (this.airy && s.area.z !== undefined)) continue;
      const wide = this.ledge && s.area.z !== undefined ? CLIFF : bank;
      const d = this.signed(p, x, y, wide);
      const level = this.levelAt(s, x, y);
      if (d <= 0) return level;
      if (d >= wide) continue;
      // Where the land lies lower than the water, a dam holds it back.
      if (this.land) h += Math.max(0, level + 0.3 - h) * (1 - smoothstep((d / wide - 0.3) / 0.7));
      else h = Math.max(h, level + 0.3);
      h = level + (h - level) * easeOut(d / wide);
    }
    return h;
  }

  /** Level of the water at a place, rivers run downhill. */
  levelAt(s: Shape, x: number, y: number): number {
    return s.gx || s.gy ? s.level + (x - s.cx) * s.gx + (y - s.cy) * s.gy : s.level;
  }

  private shape(area: Area): Shape {
    const r = area.r[0];
    const [cx, cy] = area.c ?? ringCentroid(r);
    const s: Shape = { area, box: ringBox(r), level: 0, gx: 0, gy: 0, cx, cy, gz: 0, wide: area.k === "green" ? APRON.green : APRON.tee, wave: 0.17 };
    if (area.lie) {
      // Laid onto the measured heights when the course was made.
      [s.gz, s.gx, s.gy] = area.lie;
      s.level = s.gz;
      // No model shows the waves of a real green. A level one gets more of them than one that has a tilt to be read.
      s.wave = 0.18 - 1.8 * long(s.gx, s.gy);
      if (area.k !== "tee") return s;
      let step = 0;
      for (let i = 0; i < r.length; i += 2) step = Math.max(step, Math.abs(this.base(r[i], r[i + 1]) - s.gz - (r[i] - cx) * s.gx - (r[i + 1] - cy) * s.gy));
      s.wide = clamp(2.4 * step, APRON.tee, APRON.green);
    } else if (area.k === "water" && area.z !== undefined) s.level = area.z;
    else if (area.k === "water") {
      let low = Infinity;
      for (let i = 0; i < r.length; i += 2) {
        if (r[i] < this.view[0] || r[i] > this.view[2] || r[i + 1] < this.view[1] || r[i + 1] > this.view[3]) continue;
        low = Math.min(low, this.base(r[i], r[i + 1]));
      }
      s.level = (low === Infinity ? this.base(cx, cy) : low) - 0.45;
    } else if (area.k === "green") {
      // A tilt that has to be read, mostly falling towards the side the ball comes from.
      const rand = rng(Math.round(cx * 13 + cy * 7) + this.seed);
      const l = this.hole.line;
      const own = inArea(this.hole.pin[0], this.hole.pin[1], area.r);
      const a = own ? Math.atan2(cy - l[l.length - 2][1], cx - l[l.length - 2][0]) : rand() * 6.28;
      const dir = a + (rand() - 0.5) * 1.8;
      const tilt = 0.014 + rand() * 0.014;
      s.gx = Math.cos(dir) * tilt;
      s.gy = Math.sin(dir) * tilt;
      s.gz = this.base(cx, cy) + 0.45;
    } else if (area.k === "tee") s.gz = this.base(cx, cy) + 0.4;
    return s;
  }

  /** Distance to the hole line, used for the level of detail. */
  lineDistance(x: number, y: number): number {
    return distToLine([x, y], this.hole.line);
  }
}

/** Point where two segments cross, with the sine of the angle between them. */
function crossing(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): [number, number, number] | null {
  const [ux, uy, vx, vy] = [bx - ax, by - ay, dx - cx, dy - cy];
  const det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-9) return null;
  const t = ((cx - ax) * vy - (cy - ay) * vx) / det;
  const k = ((cx - ax) * uy - (cy - ay) * ux) / det;
  if (t < 0 || t > 1 || k < 0 || k > 1) return null;
  return [ax + ux * t, ay + uy * t, Math.abs(det) / (long(ux, uy) * long(vx, vy))];
}

const easeOut = (t: number) => {
  const c = 1 - clamp(t, 0, 1);
  return 1 - c * c;
};

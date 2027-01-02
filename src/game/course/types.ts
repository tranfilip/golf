/**
 * Course data format. Files in public/courses/<id>.json are written by
 * scripts/build-courses.ts and scripts/build-originals.ts and must never be edited by hand.
 *
 * All coordinates are metres in a local frame: x points east, y points north.
 */

export type AreaKind =
  | "fairway"
  | "green"
  | "tee"
  | "bunker"
  | "water"
  | "forest"
  | "scrub"
  | "wetland"
  | "field"
  | "parking"
  | "sand"
  /** Grass that the map calls rough, that is one that somebody mows, and open heath. They only tell where tall grass stands, see game/wild.ts. */
  | "rough"
  | "heath";

/** Flat ring: x0, y0, x1, y1, … without repeating the first point. */
export type Ring = number[];

export type Area = {
  k: AreaKind;
  /** First ring is the outline, the rest are holes. */
  r: Ring[];
  /** Height in metres, on the same scale as the land. Only the sea and the beaches at the foot of cliffs have it, ponds and lava lie in the ground around them. */
  z?: number;
  /** Centroid of the outline as it was mapped. Never in a file: only areas whose banks the game has smoothed have it, their planes and tilts still count from there. */
  c?: [x: number, y: number];
  /** Plane of a green, a tee or a pond on real land: height at its centroid and how much it rises for each metre to the east and to the north. */
  lie?: [z: number, gx: number, gy: number];
};

export type LineKind = "stream" | "path" | "road" | "rail";
/** What a path or a road is made of, as far as one can hear it. */
export type Paving = "hard" | "gravel" | "dirt" | "wood" | "grass";
/** `s` is only there where it differs from what is usual, see `pavingOf`. */
export type CourseLine = { k: LineKind; w: number; s?: Paving; p: Ring };
/** Streets are paved unless the map says otherwise, paths are covered with gravel, which is how they are drawn. */
export const pavingOf = (line: Pick<CourseLine, "k" | "s">): Paving => line.s ?? (line.k === "road" ? "hard" : "gravel");

export type FenceKind = "fence" | "wall" | "hedge";
/** Fence between two gates. */
export type Fence = { k: FenceKind; p: Ring };

/** 0 spruce, 1 broadleaf, 2 birch, 3 bush */
export type TreeKind = 0 | 1 | 2 | 3;

/** Courses that the game has made up itself, see scripts/build-originals.ts. */
export type Series = "originals";
/** Landscape of such a course. It decides about colours, trees and the one special rule of the ball, see game/themes.ts. */
export type MadeTheme = "rocks" | "ponds" | "vines" | "winter" | "heap" | "castle" | "volcano" | "sky";
/** Landscapes of real courses that look different from those among Czech woods: links, cliffs above the sea and the Mediterranean. */
export type Landscape = "links" | "cliffs" | "maquis";
export type Theme = MadeTheme | Landscape;

/**
 * Large things that no map has: sandstone towers, castle walls, a round tower, a gate, the ruin of a palace, rows of vine,
 * a wine cellar, an angler on the bank, the winding tower of a mine, a hut in the mountains, columns of basalt, a vent that
 * hot air rises from, a firm cloud that throws the ball up again, a crag with a waterfall and the place where that water
 * falls over the edge of an island.
 */
export type LandmarkKind = "rock" | "wall" | "tower" | "gate" | "palace" | "vines" | "cellar" | "angler" | "headframe" | "hut" | "basalt" | "vent" | "puff" | "crag" | "spill";
export type Landmark = {
  k: LandmarkKind;
  x: number;
  y: number;
  /** Direction in which it is `l` long, in radians, 0 is east. */
  turn: number;
  l: number;
  w: number;
  h: number;
  /** Decides about small differences between things of one kind. */
  seed: number;
  /** Height of its middle, only for something that floats in the air. Everything else stands on the ground. */
  z?: number;
};

/** Hills of a made up course: heights in decimetres on a square grid, row by row from the south west. */
export type Hills = {
  x: number; y: number; step: number; w: number; z: number[];
  /** Middle of a mountain that stands out of them, metres to its foot and to the rim of its crater, and the height of that. */
  peak?: { x: number; y: number; foot: number; rim: number; z: number };
};

/** Measured heights on a square grid, row by row from the south west, `unit` metres each and packed by game/land.ts. */
export type Grid = { x: number; y: number; step: number; w: number; unit: number; z: string };
/** Land under a real course: `near` around the holes, `mid` and `far` for the hills beyond, each coarser than the one before. */
export type Land = {
  /** Metres above the sea of the height 0 of this course. */
  alt: number;
  near: Grid; mid: Grid; far: Grid;
  /** Woods and waters on the corners of `mid` and `far`, see `Relief.cover`. */
  cover: { mid: string; far: string };
  /** Where the heights come from, how many metres apart they were measured and whom to thank for them. */
  source: string; resolution: number; attribution: string;
  /** The land breaks off to the sea instead of running down to it. */
  cliffs?: true;
};

export type HoleData = {
  n: number;
  par: 3 | 4 | 5;
  /** Playing line: tee, bends, pin. */
  line: [number, number][];
  pin: [number, number];
  /** Metres along the playing line. */
  length: number;
};

export type CourseData = {
  format: 1;
  id: string;
  name: string;
  city: string;
  /** ISO 3166-1 code of the country, "CZ", or 3166-2 for the parts of the United Kingdom, "GB-SCT". The home screen filters by it, see lib/courses.ts for the names. A made up place may lie in none. */
  country?: string;
  /** Kraj, Bundesland, county: whatever the country is divided into. The second filter on the home screen. */
  region: string;
  /** "osm": every hole is mapped in OpenStreetMap. "estimated": some of them are not. "fiction": there is no such course. */
  layout: "osm" | "estimated" | "fiction";
  /** Numbers of the holes whose line, green or fairway is an estimate. */
  estimated: number[];
  /** WGS84 longitude and latitude of the local origin. */
  origin: [number, number];
  attribution: string;
  source: string;
  /** Height of the stylised undulation in metres, 0 on land that was measured. */
  relief: number;
  /** Course boundary, one flat ring per part. */
  outline: Ring[];
  areas: Area[];
  lines: CourseLine[];
  /** x, y, kind, scale repeated. */
  trees: number[];
  buildings: { r: Ring; h: number }[];
  fences?: Fence[];
  /** Where the clubhouse of a real course stands and the way its terrace looks, provided that it is as small as the one in the game. */
  clubhouse?: { x: number; y: number; yaw: number };
  holes: HoleData[];
  series?: Series;
  theme?: Theme;
  hills?: Hills;
  /** Only real courses have it, the hills of the others are made up. */
  land?: Land;
  landmarks?: Landmark[];
};

/** Small extract used by the home screen, generated into src/game/course/index.json. */
export type CourseSummary = {
  id: string;
  name: string;
  city: string;
  /** Missing where a course lies in no country of this world. */
  country?: string;
  region: string;
  layout: "osm" | "estimated" | "fiction";
  /** Only for courses that the game has made up. */
  series?: Series;
  holes: number;
  par: number;
  length: number;
  pars: number[];
};

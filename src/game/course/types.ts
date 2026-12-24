/**
 * Course data format. Files in public/courses/<id>.json are written by
 * scripts/build-courses.ts and must never be edited by hand.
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
  | "parking";

/** Flat ring: x0, y0, x1, y1, … without repeating the first point. */
export type Ring = number[];

export type Area = {
  k: AreaKind;
  /** First ring is the outline, the rest are holes. */
  r: Ring[];
};

export type LineKind = "stream" | "path" | "road" | "rail";
export type CourseLine = { k: LineKind; w: number; p: Ring };

/** 0 spruce, 1 broadleaf, 2 birch, 3 bush */
export type TreeKind = 0 | 1 | 2 | 3;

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
  /** ISO 3166-1 code of the country, "CZ". The home screen filters by it and works out its name in the language of the player. */
  country: string;
  /** Kraj, Bundesland, county: whatever the country is divided into. The second filter on the home screen. */
  region: string;
  /** "osm": every hole is mapped in OpenStreetMap. "estimated": some of them are not. */
  layout: "osm" | "estimated";
  /** Numbers of the holes whose line, green or fairway is an estimate. */
  estimated: number[];
  /** WGS84 longitude and latitude of the local origin. */
  origin: [number, number];
  attribution: string;
  source: string;
  /** Height of the stylised undulation in metres. */
  relief: number;
  /** Course boundary, one flat ring per part. */
  outline: Ring[];
  areas: Area[];
  lines: CourseLine[];
  /** x, y, kind, scale repeated. */
  trees: number[];
  buildings: { r: Ring; h: number }[];
  holes: HoleData[];
};

/** Small extract used by the home screen, generated into src/game/course/index.json. */
export type CourseSummary = {
  id: string;
  name: string;
  city: string;
  country: string;
  region: string;
  layout: "osm" | "estimated";
  holes: number;
  par: number;
  length: number;
  pars: number[];
};

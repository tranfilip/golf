/** Shared helpers for turning Overpass JSON into GeoJSON with plain OSM tags. */

export type Tags = Record<string, string>;
export type Pos = [number, number];
export type Geometry =
  | { type: "Point"; coordinates: Pos }
  | { type: "LineString"; coordinates: Pos[] }
  | { type: "Polygon"; coordinates: Pos[][] }
  | { type: "MultiPolygon"; coordinates: Pos[][][] };
export type Feature = { type: "Feature"; id: string; properties: Tags; geometry: Geometry };
export type FeatureCollection = {
  type: "FeatureCollection";
  attribution: string;
  source: string;
  fetchedAt: string;
  features: Feature[];
};

type LatLon = { lat: number; lon: number };
export type OverpassElement = {
  type: "node" | "way" | "relation";
  id: number;
  tags?: Tags;
  lat?: number;
  lon?: number;
  geometry?: (LatLon | null)[];
  members?: { type: string; ref: number; role: string; geometry?: (LatLon | null)[] }[];
};

/** Answer of the main OpenStreetMap API: ways hold only the numbers of their nodes. */
export type ApiElement = Omit<OverpassElement, "geometry" | "members"> & {
  nodes?: number[];
  members?: { type: string; ref: number; role: string }[];
};

const NATURAL = /^(water|wood|scrub|tree|tree_row|wetland|sand|beach|grassland|heath|coastline)$/;
const LANDUSE = /^(forest|farmland|meadow|grass|basin|reservoir)$/;

/** The same choice of objects as the Overpass query in fetch-osm.ts. */
export function isWanted({ type, tags: t }: { type: OverpassElement["type"]; tags?: Tags }): boolean {
  if (!t) return false;
  if ("golf" in t || NATURAL.test(t.natural)) return true;
  if (type === "node") return false;
  if (t.leisure === "golf_course" || LANDUSE.test(t.landuse) || "building" in t || t.amenity === "parking") return true;
  return type === "way" && ("waterway" in t || "highway" in t || t.railway === "rail");
}

/** Gives ways and relations their coordinates, as Overpass does with "out geom". */
export function addGeometry(elements: ApiElement[]): OverpassElement[] {
  const nodes = new Map<number, LatLon>();
  const ways = new Map<number, (LatLon | null)[]>();
  for (const el of elements) if (el.type === "node") nodes.set(el.id, { lat: el.lat!, lon: el.lon! });
  for (const el of elements) if (el.type === "way") ways.set(el.id, el.nodes!.map((n) => nodes.get(n) ?? null));
  return elements.map(({ nodes: _, members, ...el }) => ({
    ...el,
    ...(el.type === "way" && { geometry: ways.get(el.id) }),
    ...(members && { members: members.map((m) => ({ ...m, geometry: m.type === "way" ? ways.get(m.ref) : undefined })) }),
  }));
}

/** Closed ways that are still lines, e.g. a circular footpath. */
const LINE_KEYS = ["highway", "waterway", "barrier", "railway"];

const same = (a: Pos, b: Pos) => a[0] === b[0] && a[1] === b[1];
const toPos = (g?: (LatLon | null)[]): Pos[] =>
  (g ?? []).filter((p): p is LatLon => p !== null).map((p) => [p.lon, p.lat]);

/** Joins relation member ways end to end into closed rings. */
export function joinRings(ways: Pos[][]): Pos[][] {
  const open = ways.filter((w) => w.length > 1).map((w) => w.slice());
  const rings: Pos[][] = [];
  while (open.length) {
    let ring = open.shift()!;
    let grew = true;
    while (!same(ring[0], ring[ring.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < open.length; i++) {
        const w = open[i];
        const end = ring[ring.length - 1];
        if (same(w[0], end)) ring = ring.concat(w.slice(1));
        else if (same(w[w.length - 1], end)) ring = ring.concat(w.slice().reverse().slice(1));
        else continue;
        open.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ring.length > 3 && same(ring[0], ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

export function pointInRing(p: Pos, ring: Pos[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function overpassToFeatures(elements: OverpassElement[]): Feature[] {
  const out: Feature[] = [];
  for (const el of elements) {
    const tags = el.tags;
    if (!tags) continue;
    const id = `${el.type}/${el.id}`;
    if (el.type === "node") {
      out.push({ type: "Feature", id, properties: tags, geometry: { type: "Point", coordinates: [el.lon!, el.lat!] } });
    } else if (el.type === "way") {
      const pts = toPos(el.geometry);
      if (pts.length < 2) continue;
      const closed = pts.length > 3 && same(pts[0], pts[pts.length - 1]);
      const isLine = !closed || (LINE_KEYS.some((k) => k in tags) && tags.area !== "yes");
      out.push({
        type: "Feature",
        id,
        properties: tags,
        geometry: isLine ? { type: "LineString", coordinates: pts } : { type: "Polygon", coordinates: [pts] },
      });
    } else if (tags.type === "multipolygon" && el.members) {
      const pick = (inner: boolean) =>
        joinRings(
          el.members!.filter((m) => m.type === "way" && (m.role === "inner") === inner).map((m) => toPos(m.geometry)),
        );
      const outers = pick(false);
      const inners = pick(true);
      if (!outers.length) continue;
      const polys = outers.map((o) => [o, ...inners.filter((r) => pointInRing(r[0], o))]);
      out.push({ type: "Feature", id, properties: tags, geometry: { type: "MultiPolygon", coordinates: polys } });
    }
  }
  return out;
}

import { describe, expect, it } from "vitest";
import { addGeometry, isWanted, joinRings, overpassToFeatures, type ApiElement, type OverpassElement, type Pos } from "../scripts/lib-osm.ts";

const at = (...p: Pos[]) => p.map(([lon, lat]) => ({ lon, lat }));
const convert = (e: Omit<OverpassElement, "id">) => overpassToFeatures([{ id: 7, ...e }])[0];

describe("Overpass answer", () => {
  it("keeps trees as points", () => {
    const f = convert({ type: "node", lon: 14.4, lat: 50, tags: { natural: "tree" } });
    expect(f.id).toBe("node/7");
    expect(f.geometry).toEqual({ type: "Point", coordinates: [14.4, 50] });
  });

  it("tells areas from closed lines", () => {
    const geometry = at([0, 0], [1, 0], [1, 1], [0, 0]);
    expect(convert({ type: "way", geometry, tags: { golf: "green" } }).geometry.type).toBe("Polygon");
    expect(convert({ type: "way", geometry, tags: { highway: "path" } }).geometry.type).toBe("LineString");
    expect(convert({ type: "way", geometry, tags: { highway: "pedestrian", area: "yes" } }).geometry.type).toBe("Polygon");
    expect(convert({ type: "way", geometry: at([0, 0], [1, 0]), tags: { golf: "hole", ref: "1" } }).geometry.type).toBe("LineString");
  });

  it("puts a relation together from pieces, with its island in the right pond", () => {
    const way = (role: string, ...p: Pos[]) => ({ type: "way", ref: 1, role, geometry: at(...p) });
    const f = convert({
      type: "relation",
      tags: { type: "multipolygon", natural: "water" },
      members: [
        way("outer", [0, 0], [9, 0], [9, 9]),
        way("outer", [0, 0], [0, 9], [9, 9]),
        way("inner", [3, 3], [4, 3], [4, 4], [3, 3]),
        way("outer", [20, 0], [22, 0], [22, 2], [20, 0]),
      ],
    });
    expect(f.geometry.type).toBe("MultiPolygon");
    const polys = f.geometry.coordinates as Pos[][][];
    expect(polys.map((p) => p.length)).toEqual([2, 1]);
    expect(polys[0][0]).toHaveLength(5);
  });

  it("drops rings that never close and elements without tags", () => {
    expect(joinRings([[[0, 0], [1, 0], [1, 1]]])).toEqual([]);
    expect(overpassToFeatures([{ type: "node", id: 1, lon: 0, lat: 0 }])).toEqual([]);
  });
});

describe("Answer of the main API", () => {
  it("picks the same objects as the Overpass query", () => {
    const wanted = (type: OverpassElement["type"], tags?: Record<string, string>) => isWanted({ type, tags });
    expect(wanted("way", { golf: "hole" })).toBe(true);
    expect(wanted("node", { natural: "tree" })).toBe(true);
    expect(wanted("relation", { leisure: "golf_course" })).toBe(true);
    expect(wanted("way", { landuse: "forest" })).toBe(true);
    expect(wanted("way", { highway: "path" })).toBe(true);
    expect(wanted("way", { natural: "coastline" })).toBe(true);
    expect(wanted("node", { highway: "crossing" })).toBe(false);
    expect(wanted("relation", { highway: "track" })).toBe(false);
    expect(wanted("way", { landuse: "residential" })).toBe(false);
    expect(wanted("way")).toBe(false);
  });

  it("gives ways and relations the coordinates of their nodes", () => {
    const node = (id: number, lon: number, lat: number): ApiElement => ({ type: "node", id, lon, lat });
    const out = overpassToFeatures(addGeometry([
      node(1, 0, 0), node(2, 1, 0), node(3, 1, 1),
      { type: "way", id: 5, nodes: [1, 2, 3, 1], tags: { golf: "green" } },
      { type: "way", id: 6, nodes: [1, 2, 99], tags: { highway: "path" } },
      { type: "relation", id: 8, tags: { type: "multipolygon", natural: "wood" }, members: [{ type: "way", ref: 5, role: "outer" }] },
    ]));
    const ring = [[0, 0], [1, 0], [1, 1], [0, 0]];
    expect(out.find((f) => f.id === "way/5")!.geometry).toEqual({ type: "Polygon", coordinates: [ring] });
    expect(out.find((f) => f.id === "way/6")!.geometry).toEqual({ type: "LineString", coordinates: [[0, 0], [1, 0]] });
    expect(out.find((f) => f.id === "relation/8")!.geometry.type).toMatch(/Polygon$/);
  });
});

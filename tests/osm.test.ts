import { describe, expect, it } from "vitest";
import { joinRings, overpassToFeatures, type OverpassElement, type Pos } from "../scripts/lib-osm.ts";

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

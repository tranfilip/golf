import { describe, expect, it } from "vitest";
import { CLUBS } from "../src/game/clubs.ts";
import { Surf, type SurfId } from "../src/game/surface.ts";
import { blade, crumb, dent, flyTo, KEPT, landing, ROOM, scar, SCRAPS, sprayOf, throwsTee, turfRoots, turfTop, type Blow } from "../src/scene/divot.ts";

const blow = (b: Partial<Blow>): Blow => ({ lie: Surf.Fairway, club: "iron7", power: 1, wet: 0, teed: false, ...b });
const full = (b: Partial<Blow>) => sprayOf(blow(b), 1);

describe("what a stroke throws up", () => {
  it("is a cloud of sand and a dent in the bunker", () => {
    const s = full({ lie: Surf.Bunker, club: "sw" });
    expect(s.sand).toBeGreaterThan(80);
    expect(s.dust).toBeGreaterThan(8);
    expect(s).toMatchObject({ mark: "dent", turf: 0, blades: 0, soil: 0, drops: 0 });
  });

  it("is turf with irons and wedges, but never with a driver, a wood or a hybrid", () => {
    for (const { id, kind } of CLUBS)
      for (const lie of [Surf.Fairway, Surf.Semi, Surf.Rough, Surf.Tee]) {
        const s = full({ club: id, lie, teed: lie === Surf.Tee });
        const digs = kind === "iron" || kind === "wedge";
        expect(s.turf > 0, `${id} on ${lie}`).toBe(digs);
        expect(s.mark, `${id} on ${lie}`).toBe(digs ? "scar" : null);
        expect(s.blades > 0, `${id} on ${lie}`).toBe(kind !== "putter");
      }
  });

  it("is more grass and less soil in the rough", () => {
    const [rough, fairway] = [full({ lie: Surf.Rough }), full({})];
    expect(rough.blades).toBeGreaterThan(fairway.blades * 2);
    expect(rough.soil).toBeLessThan(fairway.soil * 0.6);
  });

  it("is nothing at all with the putter and no turf with a soft chip", () => {
    for (const lie of [Surf.Green, Surf.Fringe, Surf.Fairway]) expect(Object.values(full({ club: "putter", lie })).filter(Boolean)).toEqual([]);
    expect(full({ club: "sw", power: 0.15 })).toMatchObject({ turf: 0, mark: null });
  });

  it("has drops in the rain, and the sand hardly turns to dust", () => {
    const [dry, wet] = [full({ lie: Surf.Bunker, club: "sw" }), full({ lie: Surf.Bunker, club: "sw", wet: 1 })];
    expect(wet.drops).toBeGreaterThan(5);
    expect(wet.dust).toBeLessThan(dry.dust * 0.3);
    expect(wet.sand).toBeLessThan(dry.sand);
    expect(full({ wet: 1 }).drops).toBeGreaterThan(5);
  });

  it("has a place for every piece, and phones get fewer of them", () => {
    for (const lie of Object.values(Surf) as SurfId[])
      for (const { id } of CLUBS)
        for (const wet of [0, 0.5, 1]) {
          const [all, few] = [full({ lie, club: id, wet }), sprayOf(blow({ lie, club: id, wet }), 0.3)];
          expect(all.sand + all.soil + all.drops).toBeLessThanOrEqual(ROOM.crumbs);
          expect(all.blades).toBeLessThanOrEqual(ROOM.blades);
          expect(all.dust).toBeLessThanOrEqual(ROOM.dust);
          expect(all.scraps).toBeLessThanOrEqual(SCRAPS);
          for (const k of ["sand", "soil", "drops", "blades", "dust"] as const) expect(few[k]).toBeLessThanOrEqual(all[k]);
        }
    expect(sprayOf(blow({ lie: Surf.Bunker, club: "sw" }), 0.3).sand).toBeLessThan(full({ lie: Surf.Bunker, club: "sw" }).sand / 2);
  });
});

describe("tee", () => {
  it("flies away with woods and with irons that take the turf around it", () => {
    for (const club of ["driver", "wood3", "hybrid"] as const) expect(throwsTee(club, 0.1)).toBe(true);
    expect(throwsTee("iron7", 0.9)).toBe(true);
    expect(throwsTee("pw", 0.15)).toBe(false);
  });
});

describe("piece of turf", () => {
  it("comes down on the ground a few metres in front of the golfer", () => {
    const f = { x: 0, y: 0, z: 0.015, vx: 3.3, vy: 0, vz: 3.7, drag: 0.35, wx: 0, wy: 0 };
    const floor = (x: number) => x * 0.05;
    const t = landing(f, floor);
    const [x, , z] = flyTo(f, t, [0, 0, 0]);
    expect(z).toBeCloseTo(floor(x), 1);
    expect(x).toBeGreaterThan(1.5);
    expect(x).toBeLessThan(5);
  });
});

it("is made of models a phone can draw", () => {
  const corners = (g: ReturnType<typeof crumb>) => g.index!.count / 3;
  expect(corners(crumb()) * ROOM.crumbs).toBeLessThan(16_000);
  expect(corners(blade()) * ROOM.blades).toBeLessThan(4_000);
  expect((corners(turfTop()) + corners(turfRoots())) * (KEPT.many + SCRAPS)).toBeLessThan(30_000);
  expect((corners(scar()) + corners(dent())) * KEPT.many).toBeLessThan(8_000);
});

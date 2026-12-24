import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CAPPED, capOf, CLASSIC, COATS, COVERS, isCapped, isOpen, mend, sameOutfit, type Cap, type CoatId, type Cover, type CoverId, type Outfit } from "../src/game/outfit.ts";
import { C } from "../src/game/palette.ts";
import { endTrip, planArrival, planDeparture, planTrip, playTrip, type Act, type CartState, type GolferState, type Trip } from "../src/game/trip.ts";
import { HoleWorld } from "../src/game/world.ts";
import cs from "../src/i18n/cs.json";
import en from "../src/i18n/en.json";
import { REST, SLOTS, STOWED, woodModels } from "../src/scene/bag.ts";
import { coverModel, coverShade } from "../src/scene/covermodels.ts";
import { inHand, uncovering } from "../src/scene/golfer/pose.ts";
import { loadCourse } from "./helpers.ts";

const covers = Object.entries(COVERS) as [CoverId, Cover][];
const animals = covers.filter(([id]) => id !== "none");
const caps = animals.flatMap(([id, { coats }]) => coats.map((coat): Cap => ({ id, coat })));
const golferAt = (change: Partial<GolferState> = {}): GolferState => ({ x: 0, y: 0, face: 0, act: "idle", t: 0, club: "driver", speed: 0, mood: 0, back: 0, ...change });

describe("headcovers in the wardrobe", () => {
  it("are at least ten animals in one or two coats, all of them with a name", () => {
    expect(animals.length).toBeGreaterThanOrEqual(10);
    for (const [id, { coats }] of animals) {
      expect([1, 2], id).toContain(coats.length);
      expect(new Set(coats).size, id).toBe(coats.length);
    }
    for (const texts of [cs, en]) for (const name of [...covers.map(([id]) => `cover.${id}`), ...Object.keys(COATS).map((id) => `coat.${id}`)]) expect(texts, name).toHaveProperty([name]);
  });
  it("take their colours from the palette", () => {
    const palette = new Set<string>(Object.values(C).flat());
    for (const [id, { base, second, mark, cuff, trim }] of Object.entries(COATS)) for (const colour of [base, second, mark, cuff, trim]) expect(palette.has(colour), `${id} ${colour}`).toBe(true);
  });
  it("are chosen for each of the four long clubs", () => {
    expect(CAPPED.filter(isCapped)).toEqual(["driver", "wood3", "wood5", "hybrid"]);
    expect(isCapped("iron7")).toBe(false);
    expect(isCapped("putter")).toBe(false);
    const mine: Outfit = { ...CLASSIC, covers: { driver: { id: "owl", coat: "snowy" }, wood3: { id: "none", coat: "red" }, wood5: { id: "fox", coat: "arctic" }, hybrid: { id: "koala", coat: "bark" } } };
    expect(mend(JSON.parse(JSON.stringify(mine)))).toEqual(mine);
    expect(sameOutfit(mine, CLASSIC)).toBe(false);
  });
  it("come with outfits from before there were any, and survive whatever is found in the browser", () => {
    const { covers: _, ...old } = CLASSIC;
    expect(mend(old)).toEqual(CLASSIC);
    for (const bad of [null, 3, "x", [], { driver: null, wood3: 7, wood5: "fox", hybrid: { id: "constructor", coat: "__proto__" } }]) expect(mend({ ...CLASSIC, covers: bad }).covers).toEqual(CLASSIC.covers);
    // A coat of another animal becomes the first one of this animal.
    expect(mend({ ...CLASSIC, covers: { driver: { id: "tiger", coat: "ginger" } } }).covers).toEqual({ ...CLASSIC.covers, driver: { id: "tiger", coat: "orange" } });
  });
  it("can be locked later, the animals as well as single coats", () => {
    expect([...covers.map(([, it]) => it), ...Object.values(COATS)].every((it) => isOpen(it))).toBe(true);
    const mine: Outfit = { ...CLASSIC, covers: { ...CLASSIC.covers, hybrid: { id: "eagle", coat: "bald" } } };
    const { eagle } = COVERS as Record<CoverId, Cover>;
    const { bald } = COATS as Record<CoatId, (typeof COATS)[CoatId]>;
    eagle.lock = { key: "eagle" };
    try {
      expect(mend(mine).covers.hybrid.id).toBe(CLASSIC.covers.hybrid.id);
      expect(mend(mine, new Set(["eagle"]))).toEqual(mine);
      delete eagle.lock;
      bald.lock = { key: "ace" };
      expect(capOf("eagle", "red")).toEqual({ id: "eagle", coat: "golden" });
      expect(capOf("eagle", "red", new Set(["ace"]))).toEqual({ id: "eagle", coat: "bald" });
      expect(mend(mine).covers.hybrid).toEqual({ id: "eagle", coat: "golden" });
    } finally {
      delete eagle.lock;
      delete bald.lock;
    }
  });
});

const count = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute("position").count) / 3;

describe("models of the headcovers", () => {
  it.each(caps.map((cap) => [`${cap.id}, ${cap.coat}`, cap] as const))("%s", (_, cap) => {
    const [close, far] = [coverModel(cap)!, coverModel(cap, false)!];
    for (const g of [close, far]) {
      for (const name of ["position", "normal", "color", "loose"]) expect((g.getAttribute(name).array as Float32Array).every(Number.isFinite), name).toBe(true);
      // It hides the head of the club, reaches down over its neck and is not larger than what fits next to the others.
      const { min, max } = new THREE.Box3().setFromBufferAttribute(g.getAttribute("position") as THREE.BufferAttribute);
      expect(min.y).toBeLessThan(-0.18);
      expect(max.y).toBeGreaterThan(0.08);
      expect(Math.max(max.x, -min.x)).toBeGreaterThan(0.06);
      expect(Math.max(max.x, -min.x, max.z, -min.z)).toBeLessThan(0.3);
      // Something hangs loose and sways, but not the cuff around the shaft. Only long hair may hang over it.
      const loose = g.getAttribute("loose").array;
      const y = g.getAttribute("position") as THREE.BufferAttribute;
      expect(Math.max(...loose)).toBeGreaterThan(0.3);
      expect(Array.from(loose).filter((l, i) => l === 0 && y.getY(i) < -0.18).length).toBeGreaterThan(50);
      if (cap.id !== "shaggy") expect(Array.from(loose).every((l, i) => l === 0 || y.getY(i) > -0.2)).toBe(true);
    }
    expect(count(close)).toBeLessThan(10_500);
    expect(count(far)).toBeLessThan(4_200);
    expect(coverModel({ ...cap })).toBe(close);
  });
  it("leave a bare club bare", () => {
    expect(coverModel({ id: "none", coat: "red" })).toBeNull();
    for (const g of [...Object.values(woodModels()), coverShade()]) expect(count(g)).toBeLessThan(3_000);
  });
  it("stand in the bag side by side", () => {
    const places = CAPPED.map((club) => new THREE.Vector3().setFromMatrixPosition(STOWED.clone().multiply(SLOTS[club])));
    places.push(new THREE.Vector3().setFromMatrixPosition(STOWED.clone().multiply(REST)));
    for (const [i, a] of places.entries()) for (const b of places.slice(i + 1)) expect(a.distanceTo(b)).toBeGreaterThan(0.12);
  });
});

/** What happens to the cover in the course of a move. */
const film = (act: Act, long: number) => Array.from({ length: 101 }, (_, i) => {
  const g = golferAt({ act, t: (long * i) / 100, capped: true });
  return { ...uncovering(g), hand: inHand(g) };
});

describe("taking them off and putting them on", () => {
  const course = loadCourse("hodkovicky");
  const hole = course.holes[0];
  const world = new HoleWorld(course, hole);
  const tee = hole.line[0];
  const yaw = Math.atan2(hole.line[1][1] - tee[1], hole.line[1][0] - tee[0]);
  const long = (trip: Trip, act: Act) => trip.parts.filter((p) => p.act === act).map((p) => p.dur);
  const dressed = (club: string) => club === "driver" || club === "wood3";
  const arrival = planArrival(world, null, tee, yaw, "driver", dressed);

  it("goes club, hand, bag and back in the opposite order", () => {
    const [draw] = long(arrival, "draw");
    const off = film("draw", draw);
    expect(off[0]).toMatchObject({ out: 0, off: 0, held: 0, laid: 0, hand: false });
    expect(off.at(-1)).toMatchObject({ out: 1, held: 1, laid: 1, hand: true });
    for (const [i, now] of off.entries()) {
      if (i) for (const key of ["out", "off", "held", "laid"] as const) expect(now[key]).toBeGreaterThanOrEqual(off[i - 1][key]);
      // It is not in the hand before it has left the head of the club, and stays at the bag only after that.
      if (now.held > 0.5) expect(now.off).toBeGreaterThan(0.15);
      if (now.laid > 0) expect(now.held).toBe(1);
    }
    const [stow] = long(planDeparture(world, golferAt({ x: tee[0], y: tee[1] }), arrival.end.cart, hole.pin, dressed), "stow");
    const on = film("stow", stow);
    expect(on[0]).toMatchObject({ laid: 1, hand: true });
    expect(on.at(-1)).toMatchObject({ out: 0, off: 0, held: 0, laid: 0, hand: false });
  });
  it("takes a moment longer than a club without one, and only for clubs that have one", () => {
    const plain = planArrival(world, null, tee, yaw, "driver");
    const more = arrival.total - plain.total;
    expect(more).toBeGreaterThan(0.5);
    expect(more).toBeLessThan(1.5);
    expect(planArrival(world, null, tee, yaw, "iron7", dressed).total).toBeCloseTo(planArrival(world, null, tee, yaw, "iron7").total);
    const golfer = golferAt({ ...arrival.end.golfer });
    const trip = planTrip({ world, golfer, cart: { ...arrival.end.cart }, ball: hole.line.at(-1)!, yaw, club: "iron7", mood: 0, covered: dressed });
    // The driver gets its cover back, the iron has none that could come off.
    expect(long(trip, "stow")[0]).toBeGreaterThan(long(trip, "draw")[0]);
  });
  it("is over when the trip has been skipped", () => {
    const golfer = golferAt();
    const cart: CartState = { x: 0, y: 0, yaw: 0, speed: 0, steer: 0, roll: 0 };
    let t = 0;
    for (const p of arrival.parts) {
      if (p.act === "draw") break;
      t += p.dur;
    }
    playTrip(arrival, t + 0.8, golfer, cart);
    expect(golfer).toMatchObject({ act: "draw", capped: true, club: "driver" });
    endTrip(arrival, golfer, cart);
    expect(golfer.capped).toBe(false);
    expect(inHand(golfer)).toBe(true);
  });
});

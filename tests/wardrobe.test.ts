import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BODIES, change, CLASSIC, DYES, HAIR_DYES, HAIRS, isOpen, mend, sameOutfit, SKINS, SLOTS, WEAR, type Body, type Entry, type Outfit, type Slot, type Thing, type ThingId } from "../src/game/outfit.ts";
import type { Act, GolferState } from "../src/game/trip.ts";
import cs from "../src/i18n/cs.json";
import en from "../src/i18n/en.json";
import { loadOutfit, saveOutfit } from "../src/lib/storage.ts";
import { cartModels } from "../src/scene/cartmodel.ts";
import { headOf } from "../src/scene/clubheads.ts";
import { dressed, golferGeometry } from "../src/scene/golfer/body.ts";
import { BONES } from "../src/scene/golfer/figure.ts";
import { applyPose, poseOf } from "../src/scene/golfer/pose.ts";

const bodies = Object.keys(BODIES) as Body[];
const things = (slot: Slot) => Object.entries(WEAR[slot]) as [ThingId, Thing][];
const wearing = <S extends Slot>(o: Outfit, slot: S, id: ThingId, dye = o[slot].dye): Outfit => ({ ...o, [slot]: change(slot, id as ThingId<S>, dye) });

/** Everybody in every hairstyle and every thing at least once, not in every combination. */
const all: [string, Outfit][] = bodies.flatMap((body) => {
  const own: Outfit = { ...CLASSIC, body };
  return [
    ...Object.keys(HAIRS[body]).flatMap((id) => things("head").map(([head]): [string, Outfit] => [`${body}: ${id} hair, head ${head}`, wearing({ ...own, hair: { ...own.hair, [body]: id } }, "head", head)])),
    ...things("top").flatMap(([top]) => things("bottom").map(([bottom]): [string, Outfit] => [`${body}: ${top}, ${bottom}`, wearing(wearing(own, "top", top), "bottom", bottom)])),
    ...things("glove").map(([glove]): [string, Outfit] => [`${body}: glove ${glove}`, wearing(own, "glove", glove)]),
  ];
});

describe("outfits", () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("start with the clothes the golfer has always had and are remembered", () => {
    expect(loadOutfit()).toEqual(CLASSIC);
    const mine: Outfit = { ...wearing(wearing({ ...CLASSIC, body: "woman" }, "bottom", "skirt", "pink"), "head", "none"), skin: "deep", hair: { man: "bob", woman: "bun", dye: "silver" } };
    saveOutfit(mine);
    expect(loadOutfit()).toEqual(mine);
    expect([...kept.keys()]).toEqual(["golfingers.outfit"]);
  });
  it("survive whatever is found in the browser", () => {
    for (const bad of [null, 7, "x", [], { hair: 3, top: "polo", head: null }, { body: "constructor", skin: "toString", top: { id: "__proto__", dye: "valueOf" } }]) expect(mend(bad)).toEqual(CLASSIC);
    // One wrong thing does not take the rest with it, a colour that is not on offer becomes the first one.
    expect(mend({ body: "woman", top: { id: "polo", dye: "brown" }, shoes: { id: "clogs", dye: "red" } })).toEqual({ ...CLASSIC, body: "woman", top: { id: "polo", dye: "white" }, shoes: { id: "golf", dye: "red" } });
  });
  it("keep their colour when the next thing comes in it too", () => {
    expect(change("top", "polo", "teal")).toEqual({ id: "polo", dye: "teal" });
    expect(change("bottom", "skirt", "brown")).toEqual({ id: "skirt", dye: "white" });
    // Without a hat the colour waits for the next one.
    expect(change("head", "none", "yellow")).toEqual({ id: "none", dye: "yellow" });
  });
  it("cannot be told apart by the order of their parts", () => {
    expect(sameOutfit(CLASSIC, Object.fromEntries(Object.entries(CLASSIC).reverse()) as Outfit)).toBe(true);
    expect(sameOutfit(CLASSIC, wearing(CLASSIC, "cart", "cart", "red"))).toBe(false);
  });
  it("are all free, and can be locked later", () => {
    const entries: Entry[] = [BODIES, SKINS, HAIR_DYES, HAIRS.man, HAIRS.woman, DYES, ...SLOTS.map((s) => WEAR[s])].flatMap((it) => Object.values(it));
    expect(entries.every((e) => isOpen(e))).toBe(true);
    const cap = WEAR.head.cap as Thing;
    const mine = wearing(CLASSIC, "head", "cap");
    cap.lock = { key: "eagle" };
    try {
      expect(isOpen(cap)).toBe(false);
      expect(mend(mine).head).toEqual(change("head", "flatcap", mine.head.dye));
      expect(mend(mine, new Set(["eagle"]))).toEqual(mine);
    } finally {
      delete cap.lock;
    }
  });
  it("offer several colours of everything, all of them with a name", () => {
    const names = [
      ...Object.keys(BODIES).map((id) => `body.${id}`), ...Object.keys(SKINS).map((id) => `skin.${id}`), ...Object.keys(HAIR_DYES).map((id) => `hairDye.${id}`),
      ...bodies.flatMap((b) => Object.keys(HAIRS[b])).map((id) => `hair.${id}`), ...Object.keys(DYES).map((id) => `dye.${id}`),
      // There is only one kind of these, so only its colours are shown.
      ...SLOTS.filter((s) => things(s).length > 1).flatMap((s) => things(s).map(([id]) => `${s}.${id}`)),
    ];
    for (const texts of [cs, en]) for (const name of names) expect(texts, name).toHaveProperty([name]);
    for (const slot of SLOTS) for (const [id, { dyes }] of things(slot)) {
      expect(new Set(dyes).size, `${slot} ${id}`).toBe(dyes.length);
      if (id !== "none") expect(dyes.length, `${slot} ${id}`).toBeGreaterThan(4);
    }
    for (const body of bodies) expect(Object.keys(HAIRS[body]).length).toBeGreaterThanOrEqual(4);
  });
});

/** Where every corner of the golfer is in a pose. */
function posed(o: Outfit, state: Partial<GolferState>, now = 0, geo = golferGeometry(o)): { x: number; y: number; z: number; bone: number }[] {
  const g: GolferState = { x: 0, y: 0, face: 0, act: "idle", t: 0, club: "iron7" as GolferState["club"], speed: 0, mood: 1, back: 0, armed: true, ...state };
  const bones = BONES.map(() => new THREE.Bone());
  applyPose(bones, poseOf(g, now, { steer: 0, push: 0 }, 0, o.body), headOf(g.club), true, 1, o.body);
  for (const b of bones) b.updateMatrix();
  const [p, at, weight] = ["position", "skinIndex", "skinWeight"].map((name) => geo.getAttribute(name));
  const [own, moved, sum] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  return Array.from({ length: p.count }, (_, i) => {
    own.fromBufferAttribute(p, i);
    sum.set(0, 0, 0);
    let total = 0;
    for (let k = 0; k < 4; k++) {
      const w = weight.getComponent(i, k);
      if (!w) continue;
      total += w;
      sum.addScaledVector(moved.copy(own).applyMatrix4(bones[at.getComponent(i, k)].matrix), w);
    }
    return { x: sum.x / total, y: sum.y / total, z: sum.z / total, bone: at.getX(i) };
  });
}
const lowest = (list: { y: number }[]) => list.reduce((low, c) => Math.min(low, c.y), Infinity);
const feet = new Set([BONES.indexOf("footL"), BONES.indexOf("footR")]);

describe("models of the golfer", () => {
  it.each(all)("%s", (_, o) => {
    const geo = golferGeometry(o);
    for (const name of ["position", "normal", "color", "skinWeight"]) expect((geo.getAttribute(name).array as Float32Array).every(Number.isFinite), name).toBe(true);
    expect(Math.max(...(geo.getAttribute("skinIndex").array as Uint8Array).subarray(0, 60_000))).toBeLessThan(BONES.length);
    // About as much to draw as the golfer has always been.
    expect(geo.index!.count / 3).toBeLessThan(30_000);
    expect(lowest(posed(o, {}, 0, geo).filter((c) => feet.has(c.bone)))).toBeGreaterThan(-0.02);
  });
  it("are made again only for other clothes", () => {
    const first = dressed(CLASSIC);
    expect(dressed({ ...CLASSIC })).toBe(first);
    expect(dressed(wearing(CLASSIC, "bag", "bag", "teal"))).toBe(first);
    expect(dressed({ ...CLASSIC, covers: { ...CLASSIC.covers, driver: { id: "owl", coat: "tawny" } } })).toBe(first);
    expect(dressed(wearing(CLASSIC, "top", "polo"))).not.toBe(first);
  });
  it("leave the shape of the cart alone", () => {
    const usual = cartModels().body.getAttribute("position").array;
    for (const [slot, dyes] of [["bag", WEAR.bag.bag.dyes], ["cart", WEAR.cart.cart.dyes]] as const) for (const dye of dyes) {
      const geo = cartModels({ ...CLASSIC, [slot]: { id: slot, dye } }).body;
      expect(geo.getAttribute("position").array).toEqual(usual);
      expect((geo.getAttribute("color").array as Float32Array).every(Number.isFinite)).toBe(true);
    }
  });
});

const ACTS: [Act, Partial<GolferState>, number][] = [
  ["idle", {}, 8], ["address", {}, 3], ["address", { back: 1 }, 1], ["swing", { back: 1 }, 1.4], ["watch", { back: 1 }, 2], ["walk", { speed: 1.5 }, 3], ["walk", { speed: 4 }, 6],
  ["cheer", { mood: 1 }, 2.4], ["cheer", { mood: 2 }, 2.4], ["dance", { mood: 2 }, 4], ["sad", { mood: -1 }, 2.4], ["shrug", { mood: 0 }, 2], ["draw", {}, 1.2], ["stow", {}, 1.2], ["ride", {}, 2],
  ["climb", { board: 0 }, 0.5], ["climb", { board: 0.5 }, 0.5], ["climb", { board: 1 }, 0.5], ["triumph", { mood: 2 }, 4],
  ["draw", { capped: true }, 2], ["stow", { capped: true }, 1.7], ["unveil", { capped: true }, 1],
];
describe.each(bodies)("movements of the %s", (body) => {
  const o: Outfit = wearing({ ...CLASSIC, body }, "bottom", body === "woman" ? "skirt" : "trousers");
  const geo = golferGeometry(o);
  it.each(ACTS)("%s %j", (act, state, long) => {
    for (const club of ["driver", "putter"] as const) for (let k = 0; k <= 8; k++) {
      const t = (long * k) / 8;
      const list = posed(o, { act, club, t, ...state }, t, geo);
      expect(list.every((c) => Number.isFinite(c.x + c.y + c.z))).toBe(true);
      // Both shoes stay above the ground and on the legs. Only the heel of a long stride may dig in a little.
      if (act === "ride" || act === "climb") continue;
      const shoes = list.filter((c) => feet.has(c.bone));
      expect(lowest(shoes), `${club} after ${t} s`).toBeGreaterThan(-0.06);
      expect(Math.max(...shoes.map((c) => Math.hypot(c.x, c.z)))).toBeLessThan(1.2);
    }
  });
});

it("he and she do not move alike", () => {
  const she: Outfit = { ...CLASSIC, body: "woman" };
  for (const [act, state] of ACTS) {
    // Next to the cart and in its seat there is only one way to be.
    if (!["swing", "walk", "climb", "cheer", "dance", "triumph"].includes(act) || state.board === 0 || state.board === 1) continue;
    // Not only because she is a little shorter: the turns differ as well.
    const [his, hers] = [CLASSIC, she].map((o) => {
      const p = poseOf({ x: 0, y: 0, face: 0, act, t: 0.4, club: "driver", speed: 0, mood: 1, back: 0, armed: true, ...state }, 0.4, { steer: 0, push: 0 }, 0, o.body);
      return JSON.stringify([p.dir, p.footL.slice(3), p.footR.slice(3), p.head]);
    });
    expect(his, act).not.toBe(hers);
  }
});

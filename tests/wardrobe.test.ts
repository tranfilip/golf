import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asInitials, asNumber, BALL_DYES, BODIES, change, changeBall, CLASSIC, DYES, FINISHES, HAIR_DYES, HAIRS, isOpen, mend, PATTERNS, sameOutfit, SKINS, SLOTS, WEAR, type BallDyeId, type BallLook, type Body, type Entry, type PatternId, type Outfit, type Slot, type Thing, type ThingId } from "../src/game/outfit.ts";
import type { Act, GolferState } from "../src/game/trip.ts";
import cs from "../src/i18n/cs.json";
import en from "../src/i18n/en.json";
import { loadOutfit, saveOutfit } from "../src/lib/storage.ts";
import { inksOf, paintSkin, placeOn, type Canvas2D } from "../src/scene/ballskin.ts";
import { cartModels } from "../src/scene/cartmodel.ts";
import { headOf } from "../src/scene/clubheads.ts";
import { facing, skin } from "../src/scene/golfball.ts";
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
    const mine: Outfit = { ...wearing(wearing({ ...CLASSIC, body: "woman" }, "bottom", "skirt", "pink"), "head", "none"), skin: "deep", hair: { man: "bob", woman: "bun", dye: "silver" }, ball: { dye: "pink", finish: "matte", pattern: "camo", ink: "white", second: null, number: 0, initials: "ŽŘ" } };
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
    const entries: Entry[] = [BODIES, SKINS, HAIR_DYES, HAIRS.man, HAIRS.woman, DYES, BALL_DYES, FINISHES, PATTERNS, ...SLOTS.map((s) => WEAR[s])].flatMap((it) => Object.values(it));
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
      ...bodies.flatMap((b) => Object.keys(HAIRS[b])).map((id) => `hair.${id}`), ...Object.keys({ ...DYES, ...BALL_DYES }).map((id) => `dye.${id}`),
      ...Object.keys(FINISHES).map((id) => `finish.${id}`), ...Object.keys(PATTERNS).map((id) => `pattern.${id}`),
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

describe("balls", () => {
  const ball = CLASSIC.ball;
  const colours = Object.keys(BALL_DYES) as BallDyeId[];
  it("come back whole from whatever was saved", () => {
    // Somebody who has played before there was a choice keeps the ball he knows.
    expect(mend({ body: "man" }).ball).toEqual(ball);
    for (const bad of [null, 3, "x", { dye: "toString", pattern: "__proto__", number: "7", initials: 5 }, { number: 100 }, { number: -1 }, { number: 1.5 }]) expect(mend({ ball: bad }).ball).toEqual(ball);
    expect(mend({ ball: { number: 99, initials: "abcd" } }).ball).toEqual({ ...ball, number: 99, initials: "ABC" });
    // Nothing is printed in the colour of the ball.
    for (const id of colours) {
      const { dye, ink, second } = mend({ ball: { dye: id, ink: id, second: id } }).ball;
      expect(new Set([dye, ink, second]).size).toBe(3);
      expect(dye).toBe(id);
    }
  });
  it("can be locked piece by piece", () => {
    const [stars, blue] = [PATTERNS.stars as Entry, BALL_DYES.blue as Entry];
    const mine: Outfit = { ...CLASSIC, ball: { ...ball, pattern: "stars", dye: "blue" } };
    stars.lock = { key: "birdie" };
    blue.lock = { key: "eagle" };
    try {
      expect(mend(mine).ball).toEqual(ball);
      expect(mend(mine, new Set(["birdie", "eagle"])).ball).toEqual(mine.ball);
    } finally {
      delete stars.lock;
      delete blue.lock;
    }
  });
  it("never have the same colour twice", () => {
    for (const second of ["red", null] as const) for (const part of ["dye", "ink", "second"] as const) for (const id of colours) {
      const next = changeBall({ ...ball, second }, { [part]: id });
      expect(next[part]).toBe(id);
      const used = [next.dye, next.ink, next.second].filter(Boolean);
      expect(new Set(used).size, `${part} ${id}`).toBe(used.length);
    }
    expect(changeBall(ball, { second: null })).toEqual({ ...ball, second: null });
  });
  it("take only what fits on them", () => {
    expect([asInitials("fž"), asInitials("a. b. c. d."), asInitials("1 2"), asInitials("Straße")]).toEqual(["FŽ", "ABC", "", "STR"]);
    expect([asNumber("7"), asNumber("07"), asNumber("123"), asNumber("a"), asNumber("0")]).toEqual([7, 7, 12, null, 0]);
  });

  /** Notes down what is painted. */
  const painted = (look: BallLook, winter = false) => {
    const fills: string[] = [];
    const texts: string[] = [];
    const wrong: number[] = [];
    let now = "";
    const point = (...at: number[]) => void wrong.push(...at.filter((v) => !Number.isFinite(v)));
    const nothing = () => {};
    const ctx = {
      set fillStyle(v: string) { now = v; }, strokeStyle: "", lineWidth: 1, font: "", textAlign: "center", textBaseline: "alphabetic",
      fillRect: (...at: number[]) => (point(...at), fills.push(now)), fill: () => fills.push(now), stroke: nothing, beginPath: nothing, closePath: nothing,
      moveTo: point, lineTo: point, save: nothing, restore: nothing, translate: point, rotate: point,
      fillText: (text: string) => texts.push(text), measureText: (text: string) => ({ width: text.length * 10 }),
    } as unknown as Canvas2D;
    paintSkin(ctx, 1024, look, winter, { at: [[0, 0, 1], [1, 0, 0]], r: 0.128 });
    expect(wrong).toEqual([]);
    return { fills: new Set(fills), texts };
  };
  it.each(Object.keys(PATTERNS) as PatternId[])("%s is painted in the chosen colours", (pattern) => {
    const look: BallLook = { ...ball, dye: "yellow", pattern, ink: "blue", second: "pink" };
    const { inked } = PATTERNS[pattern];
    const [two, one] = [painted(look), painted({ ...look, second: null })];
    expect(two.fills.has(BALL_DYES.yellow.base)).toBe(true);
    if (inked) {
      expect(two.fills.has(BALL_DYES.blue.base) && two.fills.has(BALL_DYES.pink.base)).toBe(true);
      expect(one.fills.has(BALL_DYES.blue.base)).toBe(true);
    }
    expect(one.fills.has(BALL_DYES.pink.base)).toBe(false);
    expect(two.texts).toEqual([]);
    const { texts } = painted({ ...look, number: 0, initials: "FŽ" });
    expect(texts.filter((t) => t === "0")).toHaveLength(pattern === "smiley" ? 1 : 2);
    expect(texts.filter((t) => t.startsWith("F"))).toHaveLength(pattern === "smiley" ? 1 : 2);
  });
  it("can be found in the snow", () => {
    expect(inksOf(ball, true).base).not.toBe(BALL_DYES.white.base);
    for (const id of colours) {
      const { base, ink } = inksOf({ ...ball, ink: id === "white" ? "ink" : id }, true);
      expect(ink).not.toBe(base);
      if (id !== "white") expect(inksOf({ ...ball, dye: id, ink: "white" }, true).base).toBe(BALL_DYES[id].base);
    }
  });
  it("have dimples all over that fit the picture", () => {
    const [w, h] = [128, 64];
    const normal = skin(w);
    expect(normal).toHaveLength(w * h * 4);
    let hollow = 0;
    for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) {
      const n = [0, 1, 2].map((c) => normal[(j * w + k) * 4 + c] / 127.5 - 1);
      expect(Math.hypot(...n)).toBeCloseTo(1, 1);
      const p = placeOn((k + 0.5) / w, 1 - (j + 0.5) / h);
      const along = n[0] * p[0] + n[1] * p[1] + n[2] * p[2];
      expect(along).toBeGreaterThan(0.75);
      if (along < 0.99) hollow++;
    }
    expect(hollow / (w * h)).toBeGreaterThan(0.3);
  });
  it("show their front to the player and roll along their line", () => {
    for (const yaw of [0, 1, 2.5, -2]) {
      const q = facing(new THREE.Quaternion(), yaw);
      const front = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      const side = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      const shot = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      expect(front.dot(shot)).toBeLessThan(-0.7);
      expect(front.y).toBeGreaterThan(0.5);
      expect(Math.abs(side.dot(shot))).toBeLessThan(1e-6);
      expect(side.y).toBeCloseTo(0);
    }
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
    expect(dressed({ ...CLASSIC, ball: { ...CLASSIC.ball, dye: "blue" } })).toBe(first);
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

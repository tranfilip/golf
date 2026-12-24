/**
 * Who plays and what he or she wears. This file is the whole wardrobe: every thing that can be chosen has an entry here,
 * `src/scene/golfer` knows how to make each of them. An outfit is plain data, so it can be saved and sent to a worker.
 */
import { C, mix, rgb, type RGB } from "./palette.ts";

/**
 * What has to happen before something may be worn. Nothing is locked yet. To lock a thing, give its entry a `lock` and
 * put the keys the player has earned into `earned` in lib/wardrobe.ts.
 */
export type Lock = { key: string };
export type Entry = { lock?: Lock };
/** Keys the player has earned, for example by achievements. */
export type Keys = ReadonlySet<string>;
const NO_KEYS: Keys = new Set();
export const isOpen = (entry: Entry | undefined, keys: Keys = NO_KEYS): boolean => !!entry && (!entry.lock || keys.has(entry.lock.key));

/** A list whose names are remembered and whose entries may all be locked. */
const listOf = <T extends Entry>() => <K extends string>(all: Record<K, T>): Record<K, T> => all;

// ---- colours ----------------------------------------------------------------

/** A colour of cloth: the cloth itself, its shaded side and what is sewn on it. All of them come from the palette of the game. */
export type Dye = Entry & { base: string; dark: string; trim: string };

const channel = (v: number) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const hex = (c: RGB) => `#${c.map((v) => channel(v).toString(16).padStart(2, "0")).join("")}`;
/** A shade of a colour, `k` of the way towards ink. */
export const darker = (color: string, k = 0.22): string => hex(mix(rgb(color), rgb(C.ink), k));
const dye = (base: string, trim: string = C.white, dark = darker(base)): Dye => ({ base, dark, trim });

export const DYES = listOf<Dye>()({
  red: dye(C.red, C.white, "#c43a22"),
  orange: dye(C.orange),
  yellow: dye(C.yellow, C.white, "#f2ae14"),
  green: dye(C.leaf[0]),
  teal: dye(C.teal, C.shirt, C.tealDark),
  sky: dye(C.glass, C.white),
  navy: dye(C.trousers),
  violet: dye(C.petals[3]),
  pink: dye(C.petals[2]),
  sand: dye(C.sand2, C.shoe),
  brown: dye(C.shoe, C.sand2),
  ink: dye(C.ink),
  white: dye(C.white, C.red, "#dfe8e1"),
  cream: dye(C.shirt, C.teal, "#eadfc4"),
});
export type DyeId = keyof typeof DYES;

export type Skin = Entry & { base: string; dark: string; cheek: string; lip: string };
export const SKINS = listOf<Skin>()({
  porcelain: { base: "#ffdcc2", dark: "#f0bb9a", cheek: "#f9a896", lip: "#94402f" },
  light: { base: C.skin, dark: C.skinDark, cheek: C.cheek, lip: "#8a3b2a" },
  olive: { base: "#e3a878", dark: "#ca8a5b", cheek: "#df8565", lip: "#7e3525" },
  tan: { base: "#c4845a", dark: "#a86a43", cheek: "#c56a4d", lip: "#6d2c1f" },
  brown: { base: "#95603f", dark: "#7a4a2e", cheek: "#a2553c", lip: "#4f1f17" },
  deep: { base: "#6b4330", dark: "#543223", cheek: "#83432f", lip: "#341310" },
});
export type SkinId = keyof typeof SKINS;

/** Eyebrows have to be seen on every skin, so they have a tone of their own. */
export type HairDye = Entry & { base: string; brow: string };
export const HAIR_DYES = listOf<HairDye>()({
  ginger: { base: C.hair, brow: C.hair },
  blond: { base: "#efc05a", brow: "#c08a34" },
  honey: { base: "#c48a45", brow: "#9a6630" },
  brown: { base: "#7c4a2d", brow: "#6a3d24" },
  dark: { base: "#44291f", brow: "#38211a" },
  black: { base: "#1f2a30", brow: "#1a2328" },
  silver: { base: "#cbd3d2", brow: "#96a3a3" },
  pink: { base: C.petals[2], brow: "#d2557a" },
});
export type HairDyeId = keyof typeof HAIR_DYES;

// ---- things -----------------------------------------------------------------

export type Body = "man" | "woman";
export const BODIES: Record<Body, Entry> = { man: {}, woman: {} };

export const HAIRS = {
  man: listOf<Entry>()({ short: {}, crop: {}, curls: {}, tail: {}, bob: {} }),
  woman: listOf<Entry>()({ tail: {}, bob: {}, curls: {}, long: {}, pixie: {}, bun: {} }),
};
export type HairOf<B extends Body> = keyof (typeof HAIRS)[B];
export type HairId = HairOf<"man"> | HairOf<"woman">;

/** Something to wear and the colours it comes in. */
export type Thing = Entry & { dyes: readonly DyeId[] };
const thing = (...dyes: DyeId[]): Thing => ({ dyes });
const nothing = thing();

/** The first colour is the one a thing starts with. */
export const WEAR = {
  head: {
    flatcap: thing("yellow", "red", "teal", "navy", "sand", "ink", "green"),
    cap: thing("red", "white", "navy", "teal", "yellow", "pink", "ink"),
    hat: thing("cream", "sand", "navy", "red", "green", "pink", "ink"),
    visor: thing("white", "red", "teal", "yellow", "navy", "pink", "ink"),
    band: thing("red", "white", "teal", "yellow", "navy", "pink", "violet"),
    none: nothing,
  },
  top: {
    sweater: thing("teal", "red", "navy", "yellow", "green", "pink", "violet"),
    polo: thing("white", "red", "teal", "yellow", "navy", "pink", "sky", "orange"),
    argyle: thing("navy", "red", "teal", "green", "yellow", "violet", "ink"),
    hoodie: thing("orange", "red", "teal", "navy", "green", "violet", "pink", "cream"),
    jacket: thing("sky", "red", "yellow", "navy", "green", "white", "ink"),
  },
  bottom: {
    knickers: thing("navy", "sand", "brown", "red", "green", "ink", "white"),
    trousers: thing("sand", "navy", "white", "ink", "red", "teal", "brown"),
    shorts: thing("sand", "navy", "white", "red", "teal", "ink", "yellow"),
    skirt: thing("white", "navy", "red", "teal", "pink", "yellow", "ink"),
  },
  shoes: { golf: thing("brown", "white", "ink", "red", "teal", "yellow", "navy", "pink") },
  glove: { glove: thing("white", "red", "teal", "yellow", "navy", "pink", "ink"), none: nothing },
  bag: { bag: thing("red", "teal", "navy", "yellow", "green", "pink", "ink", "white") },
  cart: { cart: thing("white", "red", "teal", "sky", "navy", "yellow", "green", "pink") },
} satisfies Record<string, Record<string, Thing>>;
export type Slot = keyof typeof WEAR;
export const SLOTS = Object.keys(WEAR) as Slot[];
export type ThingId<S extends Slot = Slot> = S extends Slot ? keyof (typeof WEAR)[S] & string : never;
export type Worn<S extends Slot = Slot> = { id: ThingId<S>; dye: DyeId };

export type Outfit = {
  body: Body;
  skin: SkinId;
  /** Everybody keeps a hairstyle of his or her own. */
  hair: { man: HairOf<"man">; woman: HairOf<"woman">; dye: HairDyeId };
} & { [S in Slot]: Worn<S> };

/** What the golfer has always been wearing. */
export const CLASSIC: Outfit = {
  body: "man", skin: "light", hair: { man: "short", woman: "tail", dye: "ginger" },
  head: { id: "flatcap", dye: "yellow" }, top: { id: "sweater", dye: "teal" }, bottom: { id: "knickers", dye: "navy" },
  shoes: { id: "golf", dye: "brown" }, glove: { id: "glove", dye: "white" }, bag: { id: "bag", dye: "red" }, cart: { id: "cart", dye: "white" },
};

const own = <T extends object>(all: T, id: unknown): id is keyof T => typeof id === "string" && Object.hasOwn(all, id);
const pick = <K extends string>(all: Record<K, Entry>, id: unknown, rest: K, keys: Keys): K => (own(all, id) && isOpen(all[id], keys) ? id : rest);

/** Another thing for the same place. It keeps the colour if it comes in it. */
export function change<S extends Slot>(slot: S, id: ThingId<S>, dye: DyeId): Worn<S> {
  const { dyes } = (WEAR[slot] as Record<string, Thing>)[id];
  return { id, dye: !dyes.length || dyes.includes(dye) ? dye : dyes[0] };
}

/** Makes a complete outfit of whatever was saved. Things that do not exist or are still locked are replaced by the classic ones. */
export function mend(saved: unknown, keys: Keys = NO_KEYS): Outfit {
  const s = (saved && typeof saved === "object" ? saved : {}) as { [K in keyof Outfit]?: unknown };
  const hair = (s.hair && typeof s.hair === "object" ? s.hair : {}) as Partial<Outfit["hair"]>;
  const slots = SLOTS.map((slot) => {
    const { id, dye } = (s[slot] && typeof s[slot] === "object" ? s[slot] : {}) as Partial<Worn>;
    const now = pick(WEAR[slot] as Record<string, Thing>, id, CLASSIC[slot].id, keys) as ThingId;
    return [slot, change(slot, now as never, pick(DYES, dye, CLASSIC[slot].dye, keys))];
  });
  return {
    body: pick(BODIES, s.body, CLASSIC.body, keys),
    skin: pick(SKINS, s.skin, CLASSIC.skin, keys),
    hair: { man: pick(HAIRS.man, hair.man, CLASSIC.hair.man, keys), woman: pick(HAIRS.woman, hair.woman, CLASSIC.hair.woman, keys), dye: pick(HAIR_DYES, hair.dye, CLASSIC.hair.dye, keys) },
    ...(Object.fromEntries(slots) as { [S in Slot]: Worn<S> }),
  };
}

export const sameOutfit = (a: Outfit, b: Outfit): boolean => JSON.stringify(mend(a)) === JSON.stringify(mend(b));

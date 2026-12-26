/**
 * Who plays and what he or she wears. This file is the whole wardrobe: every thing that can be chosen has an entry here,
 * `src/scene/golfer` knows how to make each of them. An outfit is plain data, so it can be saved and sent to a worker.
 */
import type { ClubId } from "./clubs.ts";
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
  blue: dye(C.blue),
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

// ---- headcovers -------------------------------------------------------------

/** Clubs with a head that needs a cover. */
export const CAPPED = ["driver", "wood3", "wood5", "hybrid"] as const satisfies readonly ClubId[];
export type CappedClub = (typeof CAPPED)[number];
export const isCapped = (club: ClubId): club is CappedClub => (CAPPED as readonly ClubId[]).includes(club);

/** Colours of one animal: most of its fur, the rest of it, its markings, and the knitted cuff with its stripes. */
export type Coat = Entry & { base: string; second: string; mark: string; cuff: string; trim: string };
const coat = (base: string, second: string, mark: string, cuff: string, trim: string = C.white): Coat => ({ base, second, mark, cuff, trim });

export const COATS = listOf<Coat>()({
  ginger: coat(C.white, C.hair, C.shoe, C.red),
  cocoa: coat(C.shirt, C.barkDark, C.soilDark, C.teal),
  honey: coat(C.woodLight, C.wood, C.bark, C.trousers, C.yellow),
  silver: coat(C.stone[2], C.stone[1], C.metalDark, C.red),
  red: coat(C.maple[0], C.white, C.soilDark, C.trousers, C.maple[1]),
  arctic: coat(C.white, C.stone[2], C.metalDark, C.glass),
  orange: coat(C.orange, C.white, C.ink, C.ink, C.orange),
  white: coat(C.white, C.shirt, C.metalDark, C.teal),
  grey: coat(C.stone[0], C.stone[2], C.metalDark, C.leaf[0]),
  bark: coat(C.bark, C.sand2, C.soilDark, C.yellow, C.shoe),
  mallard: coat(C.spruce[0], C.shoe, C.yellow, C.shoe, C.sand2),
  duckling: coat(C.yellow, C.maple[2], C.orange, C.teal),
  bald: coat(C.white, C.soilDark, C.yellow, C.trousers),
  golden: coat(C.wood, C.barkDark, C.yellow, C.ink, C.yellow),
  savanna: coat(C.sand, C.soilLight, C.soilDark, C.maple[0], C.sand),
  cream: coat(C.shirt, C.maple[0], C.shoe, C.leaf[0], C.shirt),
  hazel: coat(C.sand2, C.barkDark, C.sand, C.red, C.sand),
  frost: coat(C.white, C.metalDark, C.stone[2], C.petals[3]),
  tawny: coat(C.wood, C.shirt, C.barkDark, C.teal, C.yellow),
  snowy: coat(C.white, C.stone[2], C.metalDark, C.trousers),
});
export type CoatId = keyof typeof COATS;

/** Something soft for the head of a club and the coats it comes in. The first one is the one it starts with. */
export type Cover = Entry & { coats: readonly CoatId[] };
const cover = (...coats: CoatId[]): Cover => ({ coats });
export const COVERS = listOf<Cover>()({
  dog: cover("ginger", "cocoa"),
  shaggy: cover("honey", "silver"),
  fox: cover("red", "arctic"),
  tiger: cover("orange", "white"),
  koala: cover("grey", "bark"),
  duck: cover("mallard", "duckling"),
  eagle: cover("bald", "golden"),
  giraffe: cover("savanna", "cream"),
  hedgehog: cover("hazel", "frost"),
  owl: cover("tawny", "snowy"),
  none: cover(),
});
export type CoverId = keyof typeof COVERS;
/** What a single club wears. */
export type Cap = { id: CoverId; coat: CoatId };

/** A cover for a club. It keeps the coat if it comes in it. */
export function capOf(id: CoverId, coat: CoatId, keys: Keys = NO_KEYS): Cap {
  const { coats } = COVERS[id];
  return { id, coat: !coats.length || coats.includes(coat) ? coat : (coats.find((c) => isOpen(COATS[c], keys)) ?? coats[0]) };
}

// ---- ball -------------------------------------------------------------------

/** Colours of a ball and of whatever is printed on it. They are locked apart from the colours of the clothes with the same names. */
export type BallDye = Entry & { base: string };
export const BALL_DYES = listOf<BallDye>()({
  white: { base: C.white },
  yellow: { base: C.yellow },
  orange: { base: C.orange },
  pink: { base: C.petals[2] },
  // The green of the leaves would be lost in the rough.
  green: { base: C.spruce[0] },
  blue: { base: C.blue },
  red: { base: C.red },
  ink: { base: C.ink },
});
export type BallDyeId = keyof typeof BALL_DYES;
const BALL_DYE_IDS = Object.keys(BALL_DYES) as BallDyeId[];

export const FINISHES = listOf<Entry>()({ gloss: {}, matte: {} });
export type FinishId = keyof typeof FINISHES;

/** What is printed on a ball, `src/scene/ballskin.ts` knows how to draw each of them. `inked` ones come in one or two colours of the player's choice. */
export type Pattern = Entry & { inked: boolean };
const pattern = (inked = true): Pattern => ({ inked });
export const PATTERNS = listOf<Pattern>()({
  mark: pattern(),
  football: pattern(),
  clovers: pattern(),
  stars: pattern(),
  dots: pattern(),
  stripe: pattern(),
  cross: pattern(),
  camo: pattern(),
  checks: pattern(),
  czech: pattern(false),
  smiley: pattern(),
  none: pattern(false),
});
export type PatternId = keyof typeof PATTERNS;

/** The ball the player plays with. The three colours always differ, `second` is null for a print in one colour. */
export type BallLook = {
  dye: BallDyeId; finish: FinishId; pattern: PatternId; ink: BallDyeId; second: BallDyeId | null;
  /** Small print: a number from 0 to 99 and up to three letters. */
  number: number | null; initials: string;
};

export const INITIALS = 3;
export const asInitials = (text: string): string => [...text.normalize("NFC").toUpperCase()].filter((c) => /\p{L}/u.test(c)).slice(0, INITIALS).join("");
/** The number somebody has typed in, null if there is none. */
export const asNumber = (text: string): number | null => {
  const digits = text.replace(/\D/g, "").slice(0, 2);
  return digits ? Number(digits) : null;
};

/** The first colour that is still free, for a print next to these. */
export const freeDye = (taken: readonly (BallDyeId | null)[], keys: Keys = NO_KEYS): BallDyeId => {
  const free = [...BALL_DYE_IDS].reverse().filter((id) => !taken.includes(id));
  return free.find((id) => isOpen(BALL_DYES[id], keys)) ?? free[0];
};
/** Changes something about a ball. A colour that is already somewhere else on it changes places with the one it replaces. */
export function changeBall(ball: BallLook, patch: Partial<BallLook>): BallLook {
  const next = { ...ball, ...patch };
  for (const part of ["dye", "ink", "second"] as const) {
    const now = patch[part];
    if (!now || now === ball[part]) continue;
    for (const other of ["dye", "ink", "second"] as const) if (other !== part && next[other] === now) next[other] = ball[part] ?? freeDye([next.dye, next.ink, now]);
  }
  return next;
}

// ---- all of it --------------------------------------------------------------

export type Outfit = {
  body: Body;
  skin: SkinId;
  /** Everybody keeps a hairstyle of his or her own. */
  hair: { man: HairOf<"man">; woman: HairOf<"woman">; dye: HairDyeId };
  /** Every club has a headcover of its own. */
  covers: Record<CappedClub, Cap>;
  ball: BallLook;
} & { [S in Slot]: Worn<S> };

/** What the golfer has always been wearing. */
export const CLASSIC: Outfit = {
  body: "man", skin: "light", hair: { man: "short", woman: "tail", dye: "ginger" },
  head: { id: "flatcap", dye: "yellow" }, top: { id: "sweater", dye: "teal" }, bottom: { id: "knickers", dye: "navy" },
  shoes: { id: "golf", dye: "brown" }, glove: { id: "glove", dye: "white" }, bag: { id: "bag", dye: "red" }, cart: { id: "cart", dye: "white" },
  covers: { driver: { id: "dog", coat: "ginger" }, wood3: { id: "duck", coat: "mallard" }, wood5: { id: "none", coat: "red" }, hybrid: { id: "none", coat: "orange" } },
  ball: { dye: "white", finish: "gloss", pattern: "mark", ink: "ink", second: "red", number: null, initials: "" },
};

const own = <T extends object>(all: T, id: unknown): id is keyof T => typeof id === "string" && Object.hasOwn(all, id);
const pick = <K extends string>(all: Record<K, Entry>, id: unknown, rest: K, keys: Keys): K => (own(all, id) && isOpen(all[id], keys) ? id : rest);

/** Another thing for the same place. It keeps the colour if it comes in it. */
export function change<S extends Slot>(slot: S, id: ThingId<S>, dye: DyeId): Worn<S> {
  const { dyes } = (WEAR[slot] as Record<string, Thing>)[id];
  return { id, dye: !dyes.length || dyes.includes(dye) ? dye : dyes[0] };
}

function mendBall(saved: unknown, keys: Keys): BallLook {
  const s = (saved && typeof saved === "object" ? saved : {}) as { [K in keyof BallLook]?: unknown };
  const { ball } = CLASSIC;
  const other = (id: unknown, rest: BallDyeId, taken: BallDyeId[]) => {
    const got = pick(BALL_DYES, id, rest, keys);
    return taken.includes(got) ? freeDye(taken, keys) : got;
  };
  const dye = pick(BALL_DYES, s.dye, ball.dye, keys);
  const ink = other(s.ink, ball.ink, [dye]);
  return {
    dye, ink,
    finish: pick(FINISHES, s.finish, ball.finish, keys),
    pattern: pick(PATTERNS, s.pattern, ball.pattern, keys),
    second: s.second === null ? null : other(s.second, ball.second!, [dye, ink]),
    number: Number.isInteger(s.number) && (s.number as number) >= 0 && (s.number as number) <= 99 ? (s.number as number) : null,
    initials: typeof s.initials === "string" ? asInitials(s.initials) : "",
  };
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
  const caps = (s.covers && typeof s.covers === "object" ? s.covers : {}) as Partial<Record<CappedClub, Partial<Cap> | null>>;
  const covers = CAPPED.map((club) => {
    const { id, coat } = caps[club] ?? {};
    const classic = CLASSIC.covers[club];
    return [club, capOf(pick(COVERS, id, classic.id, keys), pick(COATS, coat, classic.coat, keys), keys)];
  });
  return {
    body: pick(BODIES, s.body, CLASSIC.body, keys),
    skin: pick(SKINS, s.skin, CLASSIC.skin, keys),
    hair: { man: pick(HAIRS.man, hair.man, CLASSIC.hair.man, keys), woman: pick(HAIRS.woman, hair.woman, CLASSIC.hair.woman, keys), dye: pick(HAIR_DYES, hair.dye, CLASSIC.hair.dye, keys) },
    covers: Object.fromEntries(covers) as Outfit["covers"],
    ball: mendBall(s.ball, keys),
    ...(Object.fromEntries(slots) as { [S in Slot]: Worn<S> }),
  };
}

export const sameOutfit = (a: Outfit, b: Outfit): boolean => JSON.stringify(mend(a)) === JSON.stringify(mend(b));

/**
 * What the things in the scene are called. A mesh has one of these as its name, and the hidden panel tells by it what the
 * graphics chip got to see for the first time, see watch.ts, and which of them it can leave out, see trial.ts.
 */

/** Groups of things that can be left out one by one to see what they cost. */
export const GROUPS = ["grass", "tall", "water", "trees", "small", "bits"] as const;
export type Group = (typeof GROUPS)[number];

/** How it is called on the panel, and the group it belongs to. */
export const PARTS: Record<string, readonly [label: string, group?: Group]> = {
  land: ["země"], ribbons: ["přechody trávy"], sky: ["obloha"], clouds: ["mraky"], cloudsea: ["moře mraků"],
  blades: ["stébla trávy", "grass"], stalks: ["vysoká tráva", "tall"], nest: ["tráva u míčku", "grass"], tufts: ["trsy trávy", "tall"],
  water: ["voda", "water"], bed: ["dno vody", "water"], foam: ["pěna u břehu", "water"], ducks: ["kachny", "small"],
  trees: ["stromy", "trees"], "trees-fading": ["stromy v přechodu", "trees"], "trees-glass": ["průhledné stromy", "trees"], "trees-shadow": ["stíny stromů"],
  plants: ["rostliny", "small"], things: ["domy a velké věci"], "things-small": ["drobné objekty", "small"], "things-deep": ["věci pod vodou", "small"], "things-shadow": ["stíny drobností", "small"],
  sign: ["cedule", "small"], birds: ["ptáci", "small"], butterflies: ["motýli", "small"], bulbs: ["žárovky", "small"], "lantern-glass": ["sklo luceren", "small"],
  golfer: ["postavička"], "golfer-shadow": ["stín postavičky"], cart: ["vozík"], "cart-glass": ["sklo vozíku"], "cart-lights": ["světla vozíku"], "cart-wheels": ["kola vozíku"], "cart-shadow": ["stín vozíku"], "cart-ghost": ["průhledný vozík"],
  cover: ["hole a návleky"], "cover-ghost": ["průhledné návleky"], "cover-shadow": ["stín návleků"],
  ball: ["míček"], peg: ["týčko"], "ball-blades": ["stébla u míčku"], "ball-crater": ["důlek pod míčkem"], "ball-shadow": ["stín míčku"], "ball-arrow": ["šipka nad míčkem"],
  "aim-dots": ["tečky dráhy"], "aim-ring": ["kruh dopadu"], "putt-target": ["kroužek puttu"], slopes: ["sklon greenu"], tracer: ["stopa míčku"],
  ripple: ["vlnky u jamky", "bits"], burst: ["úlomky a šplouchnutí", "bits"],
  "strike-crumbs": ["hlína a písek", "bits"], "strike-blades": ["utržená stébla", "bits"], "strike-turf": ["drn", "bits"], "strike-roots": ["spodek drnu", "bits"], "strike-scars": ["stopa po holi"], "strike-dents": ["stopa v písku"], "strike-dust": ["prach", "bits"],
  steam: ["pára a kouř", "bits"],
  cup: ["jamka"], "cup-far": ["jamka z dálky"], flag: ["vlajka"], "flag-shadow": ["stín vlajky"],
  rain: ["déšť", "bits"], snow: ["sníh", "bits"], rings: ["kruhy od deště", "bits"], stars: ["hvězdy"], halos: ["záře lamp"],
  "shadow-painter": ["malování stínů"], desk: ["příprava příští jamky"],
};

/** All that is there only at night or in some weather. See warmup.ts, it can wait the longest. */
export const WEATHER: ReadonlySet<string> = new Set(["stars", "halos", "rain", "snow", "rings"]);

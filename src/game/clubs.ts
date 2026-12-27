import { Surf, SURFACES, type SurfId } from "./surface.ts";

export type ClubId =
  | "driver" | "wood3" | "wood5" | "hybrid"
  | "iron4" | "iron5" | "iron6" | "iron7" | "iron8" | "iron9"
  | "pw" | "gw" | "sw" | "lw" | "putter";
export type ClubKind = "wood" | "iron" | "wedge" | "putter";

export type Club = {
  id: ClubId;
  kind: ClubKind;
  /** What the strip of clubs shows. The same in every language. */
  short: string;
  /** Metres through the air on flat ground at 100 %, about. Exact is the sum with the roll: the ball stops there on a level fairway. */
  carry: number;
  /** Metres of bounces and roll after such a shot on a level fairway, about. */
  run: number;
  /** Launch angle in degrees, it decides how high the ball flies. */
  loft: number;
  /** Backspin, 0 to 1. Takes away the run-out, from about 0.6 on it pulls the ball back on a green. */
  spin: number;
  /** Largest error of the direction that comes on its own, in degrees. A perfect stroke has none. */
  spread: number;
  /**
   * With the aiming line stopped at its very end the ball starts this many degrees off to that side. Below zero it is the
   * other one: a slice sets off a little to the left before it turns right. A putt cannot turn, it only goes astray.
   */
  push: number;
  /** Sidespin of such a stroke: how fast the ball begins to turn, in radians a second. Long clubs bend the most. */
  curve: number;
};

export const CLUBS: readonly Club[] = [
  { id: "driver", kind: "wood", short: "DR", carry: 192, run: 21, loft: 18, spin: 0, spread: 1.7, push: -6.5, curve: 0.128 },
  { id: "wood3", kind: "wood", short: "3W", carry: 177, run: 19, loft: 20, spin: 0.06, spread: 1.56, push: -6.4, curve: 0.131 },
  { id: "wood5", kind: "wood", short: "5W", carry: 165, run: 17, loft: 22, spin: 0.1, spread: 1.44, push: -6.3, curve: 0.129 },
  { id: "hybrid", kind: "wood", short: "HY", carry: 154, run: 15, loft: 24, spin: 0.15, spread: 1.33, push: -6, curve: 0.124 },
  { id: "iron4", kind: "iron", short: "4i", carry: 144, run: 14, loft: 26, spin: 0.2, spread: 1.19, push: -5.6, curve: 0.118 },
  { id: "iron5", kind: "iron", short: "5i", carry: 135, run: 12, loft: 28, spin: 0.24, spread: 1.12, push: -5.4, curve: 0.114 },
  { id: "iron6", kind: "iron", short: "6i", carry: 126, run: 11, loft: 30.5, spin: 0.29, spread: 1.05, push: -5.2, curve: 0.109 },
  { id: "iron7", kind: "iron", short: "7i", carry: 116, run: 9, loft: 33.5, spin: 0.34, spread: 0.99, push: -5, curve: 0.104 },
  { id: "iron8", kind: "iron", short: "8i", carry: 106, run: 7, loft: 37, spin: 0.4, spread: 0.92, push: -4.7, curve: 0.097 },
  { id: "iron9", kind: "iron", short: "9i", carry: 96, run: 5, loft: 40.5, spin: 0.47, spread: 0.85, push: -4.4, curve: 0.089 },
  { id: "pw", kind: "wedge", short: "PW", carry: 84, run: 3, loft: 45, spin: 0.64, spread: 0.78, push: -3.8, curve: 0.071 },
  { id: "gw", kind: "wedge", short: "GW", carry: 71, run: 2, loft: 50, spin: 0.74, spread: 0.75, push: -3.6, curve: 0.078 },
  { id: "sw", kind: "wedge", short: "SW", carry: 57, run: 1, loft: 55, spin: 0.84, spread: 0.71, push: -3.4, curve: 0.092 },
  { id: "lw", kind: "wedge", short: "LW", carry: 43, run: 0, loft: 61, spin: 0.94, spread: 0.71, push: -3.2, curve: 0.11 },
  { id: "putter", kind: "putter", short: "PT", carry: 0, run: 0, loft: 0, spin: 0, spread: 0.2, push: 32.6, curve: 0 },
];

const BY_ID = new Map(CLUBS.map((c) => [c.id, c]));
export const clubById = (id: ClubId) => BY_ID.get(id)!;
export const isPutter = (c: Club) => c.kind === "putter";

/** Clubs the player may choose from the current ground, longest first. The same list each time. */
export function clubChoice(lie: SurfId): readonly ClubId[] {
  let list = choices.get(lie);
  if (!list) choices.set(lie, (list = choose(lie)));
  return list;
}
const choices = new Map<SurfId, readonly ClubId[]>();
function choose(lie: SurfId): ClubId[] {
  const pick = (ok: (c: Club) => boolean) => CLUBS.filter(ok).map((c) => c.id);
  if (lie === Surf.Green) return ["putter"];
  if (lie === Surf.Fringe || lie === Surf.Fairway || lie === Surf.Semi) return pick(() => true);
  if (lie === Surf.Bunker) return pick((c) => c.kind === "iron" || c.kind === "wedge");
  if (lie === Surf.Tee || lie === Surf.Rough || lie === Surf.Field) return pick((c) => c.kind !== "putter");
  return pick((c) => c.id !== "driver" && c.kind !== "putter");
}

/** Share of the full distance this club reaches from the given ground. */
export function liePower(club: Club, lie: SurfId): number {
  if (isPutter(club)) return 1;
  // Only the wide sole of the sand wedge slides through sand.
  if (lie === Surf.Bunker) return club.id === "sw" ? 0.92 : SURFACES[lie].power;
  if (club.id === "driver" && lie !== Surf.Tee) return SURFACES[lie].power * 0.88;
  return SURFACES[lie].power;
}

/** Nobody aims a putt farther than this, in metres. */
export const PUTT_MAX = 60;
/** How far the golfer takes the putter back, 1 is the longest stroke. The speed of the ball grows with the root of its way, and so does this. */
export const puttSwing = (power: number, load: number) => Math.min(1.2, Math.sqrt((power * load) / 20));

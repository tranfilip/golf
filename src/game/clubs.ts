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
  /** Metres through the air on flat ground at 100 %. */
  carry: number;
  /** Metres of roll after such a shot on a level fairway. */
  run: number;
  /** Launch angle in degrees, it decides how high the ball flies. */
  loft: number;
  /** Backspin, 0 to 1. Takes away the run-out, from about 0.6 on it pulls the ball back on a green. */
  spin: number;
  /** Largest error of the direction that even a perfect stroke has, in degrees. */
  spread: number;
  /** With the aiming line stopped at its very end the ball starts this many degrees off … */
  push: number;
  /** … and keeps turning by this many radians a second. Long clubs bend the most. */
  curve: number;
  /** Seconds the aiming line needs to swing there and back. The driver takes 1.7 s one way, everything shorter is calmer. */
  sway: number;
  /** Seconds the power gauge needs from empty to 100 %, about 0.6 of `sway` for every club. */
  rise: number;
};

export const CLUBS: readonly Club[] = [
  { id: "driver", kind: "wood", short: "DR", carry: 192, run: 21, loft: 18, spin: 0, spread: 1.7, push: 17.7, curve: 0.203, sway: 3.4, rise: 2.23 },
  { id: "wood3", kind: "wood", short: "3W", carry: 177, run: 19, loft: 20, spin: 0.06, spread: 1.56, push: 17.7, curve: 0.195, sway: 3.5, rise: 2.27 },
  { id: "wood5", kind: "wood", short: "5W", carry: 165, run: 17, loft: 22, spin: 0.1, spread: 1.44, push: 17.7, curve: 0.187, sway: 3.6, rise: 2.32 },
  { id: "hybrid", kind: "wood", short: "HY", carry: 154, run: 15, loft: 24, spin: 0.15, spread: 1.33, push: 17.7, curve: 0.182, sway: 3.7, rise: 2.36 },
  { id: "iron4", kind: "iron", short: "4i", carry: 144, run: 14, loft: 26, spin: 0.2, spread: 1.19, push: 18.7, curve: 0.179, sway: 3.85, rise: 2.38 },
  { id: "iron5", kind: "iron", short: "5i", carry: 135, run: 12, loft: 28, spin: 0.24, spread: 1.12, push: 18.7, curve: 0.177, sway: 3.9, rise: 2.41 },
  { id: "iron6", kind: "iron", short: "6i", carry: 126, run: 11, loft: 30.5, spin: 0.29, spread: 1.05, push: 18.7, curve: 0.174, sway: 3.95, rise: 2.45 },
  { id: "iron7", kind: "iron", short: "7i", carry: 116, run: 9, loft: 33.5, spin: 0.34, spread: 0.99, push: 18.7, curve: 0.172, sway: 4.0, rise: 2.47 },
  { id: "iron8", kind: "iron", short: "8i", carry: 106, run: 7, loft: 37, spin: 0.4, spread: 0.92, push: 18.7, curve: 0.169, sway: 4.05, rise: 2.5 },
  { id: "iron9", kind: "iron", short: "9i", carry: 96, run: 5, loft: 40.5, spin: 0.47, spread: 0.85, push: 18.7, curve: 0.166, sway: 4.1, rise: 2.52 },
  { id: "pw", kind: "wedge", short: "PW", carry: 84, run: 3, loft: 45, spin: 0.64, spread: 0.78, push: 21.1, curve: 0.156, sway: 4.4, rise: 2.69 },
  { id: "gw", kind: "wedge", short: "GW", carry: 71, run: 2, loft: 50, spin: 0.74, spread: 0.75, push: 21.8, curve: 0.146, sway: 4.5, rise: 2.72 },
  { id: "sw", kind: "wedge", short: "SW", carry: 57, run: 1, loft: 55, spin: 0.84, spread: 0.71, push: 22.4, curve: 0.135, sway: 4.6, rise: 2.74 },
  { id: "lw", kind: "wedge", short: "LW", carry: 43, run: 0, loft: 61, spin: 0.94, spread: 0.71, push: 22.4, curve: 0.125, sway: 4.7, rise: 2.76 },
  { id: "putter", kind: "putter", short: "PT", carry: 0, run: 0, loft: 0, spin: 0, spread: 0.2, push: 32.6, curve: 0, sway: 5.4, rise: 3.52 },
];

const BY_ID = new Map(CLUBS.map((c) => [c.id, c]));
export const clubById = (id: ClubId) => BY_ID.get(id)!;
export const isPutter = (c: Club) => c.kind === "putter";

/** Clubs the player may choose from the current ground, longest first. */
export function clubChoice(lie: SurfId): ClubId[] {
  const pick = (ok: (c: Club) => boolean) => CLUBS.filter(ok).map((c) => c.id);
  if (lie === Surf.Green) return pick((c) => c.kind === "putter" || c.kind === "wedge");
  if (lie === Surf.Tee) return pick((c) => c.kind !== "putter");
  if (lie === Surf.Fringe || lie === Surf.Fairway || lie === Surf.Semi) return pick(() => true);
  if (lie === Surf.Bunker) return pick((c) => c.kind === "iron" || c.kind === "wedge");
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

/** How much faster the line and the gauge move from the given ground. */
export function liePace(club: Club, lie: SurfId): number {
  if (isPutter(club)) return 1;
  return lie === Surf.Bunker && club.id === "sw" ? 1.15 : SURFACES[lie].pace;
}

/** Full-power putting range picked so that the meter stays usable from any distance. */
export function putterRange(toPin: number): number {
  for (const r of [6, 10, 16, 25, 40]) if (toPin <= r * 0.72) return r;
  return 60;
}

/** Metres from the ball to where it stops after a full shot. */
export const reachOf = (club: Club, lie: SurfId) => (club.carry + club.run) * liePower(club, lie);

/** Shortest club that still gets there; the longest one if none does. */
export function suggestClub(toTarget: number, lie: SurfId): ClubId {
  if (lie === Surf.Green || (lie === Surf.Fringe && toTarget < 25)) return "putter";
  const bag = clubChoice(lie).map(clubById).filter((c) => !isPutter(c));
  let pick = bag[0];
  for (const c of bag) {
    const reach = reachOf(c, lie);
    if (reach >= toTarget || reach > reachOf(pick, lie)) pick = c;
  }
  return pick.id;
}

import { Surf, SURFACES, type SurfId } from "./surface.ts";

export type ClubId = "driver" | "iron3" | "iron5" | "iron7" | "iron9" | "pw" | "sw" | "putter";

export type Club = {
  id: ClubId;
  /** Metres through the air on flat ground with full power. */
  carry: number;
  /** Launch angle in degrees. */
  loft: number;
  /** Share of the run-out taken away by backspin, 0 to 1. */
  spin: number;
};

export const CLUBS: readonly Club[] = [
  { id: "driver", carry: 186, loft: 19, spin: 0 },
  { id: "iron3", carry: 162, loft: 22, spin: 0.1 },
  { id: "iron5", carry: 142, loft: 26, spin: 0.2 },
  { id: "iron7", carry: 121, loft: 31, spin: 0.3 },
  { id: "iron9", carry: 99, loft: 38, spin: 0.4 },
  { id: "pw", carry: 77, loft: 45, spin: 0.5 },
  { id: "sw", carry: 50, loft: 55, spin: 0.6 },
  { id: "putter", carry: 0, loft: 0, spin: 0 },
];

export const clubById = (id: ClubId) => CLUBS.find((c) => c.id === id)!;
export const isPutter = (c: Club) => c.id === "putter";

/** Share of the full distance this club reaches from the given ground. */
export function liePower(club: Club, lie: SurfId): number {
  if (isPutter(club)) return 1;
  if (lie === Surf.Bunker) return club.id === "sw" ? 0.85 : club.id === "pw" ? 0.7 : 0.5;
  if (club.id === "driver" && lie !== Surf.Tee) return SURFACES[lie].power * 0.88;
  return SURFACES[lie].power;
}

/** Full-power putting range picked so that the meter stays usable from any distance. */
export function putterRange(toPin: number): number {
  for (const r of [6, 10, 16, 25, 40]) if (toPin <= r * 0.72) return r;
  return 60;
}

/** Shortest club that still gets there; the longest one if none does. */
export function suggestClub(toTarget: number, lie: SurfId): ClubId {
  if (lie === Surf.Green || (lie === Surf.Fringe && toTarget < 25)) return "putter";
  const woods = lie === Surf.Tee ? 0 : 1;
  let pick = CLUBS[woods];
  for (let i = woods; i < CLUBS.length - 1; i++) {
    const c = CLUBS[i];
    // The ball still runs after landing, less with the lofted clubs.
    const reach = (c.carry + runOut(c)) * liePower(c, lie);
    if (reach >= toTarget) pick = c;
  }
  return pick.id;
}

/** Rough estimate of the roll after landing on fairway or green. */
export const runOut = (c: Club) => c.carry * 0.09 * (1 - 0.8 * c.spin);

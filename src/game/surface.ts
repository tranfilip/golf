/** Everything the rules and the physics need to know about each kind of ground. */

export const Surf = {
  Rough: 0,
  Semi: 1,
  Fairway: 2,
  Fringe: 3,
  Green: 4,
  Tee: 5,
  Bunker: 6,
  Water: 7,
  Forest: 8,
  Wetland: 9,
  Path: 10,
  Field: 11,
  /** A frozen pond. The ball does not sink, it slides. */
  Ice: 12,
  /** Grass that nobody mows, far from the line of play. See wild.ts. */
  Tall: 13,
} as const;
export type SurfId = (typeof Surf)[keyof typeof Surf];

/** Open ground that is not cut for the game, whether somebody mows it now and then or nobody ever does. */
export const isOpen = (k: SurfId): boolean => k === Surf.Rough || k === Surf.Tall;

/** Width of the short apron around a green, and of the first cut around that and along every fairway, in metres. */
export const APRON = 1.6;
export const FIRST_CUT = 1.8;

export type SurfaceProps = {
  /** Rolling deceleration in m/s². */
  roll: number;
  /** Share of the vertical speed kept after a bounce. */
  bounce: number;
  /** Share of the horizontal speed kept after a bounce. */
  grip: number;
  /** Share of the full distance a shot from here can reach. */
  power: number;
  /** How many times larger than from the fairway the random errors of a shot are. */
  spray: number;
};

export const SURFACES: Record<SurfId, SurfaceProps> = {
  [Surf.Rough]: { roll: 5.6, bounce: 0.22, grip: 0.4, power: 0.82, spray: 1.9 },
  [Surf.Semi]: { roll: 4.2, bounce: 0.27, grip: 0.48, power: 0.94, spray: 1.3 },
  [Surf.Fairway]: { roll: 3, bounce: 0.32, grip: 0.5, power: 1, spray: 1 },
  [Surf.Fringe]: { roll: 1.5, bounce: 0.27, grip: 0.5, power: 1, spray: 1 },
  [Surf.Green]: { roll: 0.72, bounce: 0.24, grip: 0.36, power: 1, spray: 1 },
  [Surf.Tee]: { roll: 2, bounce: 0.36, grip: 0.55, power: 1, spray: 1 },
  [Surf.Bunker]: { roll: 13, bounce: 0.04, grip: 0.22, power: 0.55, spray: 2 },
  [Surf.Water]: { roll: 20, bounce: 0, grip: 0, power: 0, spray: 0 },
  [Surf.Forest]: { roll: 6.5, bounce: 0.2, grip: 0.36, power: 0.74, spray: 2.3 },
  [Surf.Wetland]: { roll: 9, bounce: 0.08, grip: 0.35, power: 0.66, spray: 2.3 },
  [Surf.Path]: { roll: 2, bounce: 0.5, grip: 0.7, power: 0.95, spray: 1.4 },
  [Surf.Field]: { roll: 5.6, bounce: 0.22, grip: 0.4, power: 0.82, spray: 1.9 },
  [Surf.Ice]: { roll: 0.42, bounce: 0.42, grip: 0.86, power: 0.88, spray: 1.7 },
  [Surf.Tall]: { roll: 8.5, bounce: 0.12, grip: 0.3, power: 0.6, spray: 2.6 },
};

/** Keys of the surface names in the translation files. */
export const SURFACE_KEYS: Record<SurfId, string> = {
  [Surf.Rough]: "rough",
  [Surf.Semi]: "semi",
  [Surf.Fairway]: "fairway",
  [Surf.Fringe]: "fringe",
  [Surf.Green]: "green",
  [Surf.Tee]: "tee",
  [Surf.Bunker]: "bunker",
  [Surf.Water]: "water",
  [Surf.Forest]: "forest",
  [Surf.Wetland]: "wetland",
  [Surf.Path]: "path",
  [Surf.Field]: "rough",
  [Surf.Ice]: "ice",
  [Surf.Tall]: "tall",
};

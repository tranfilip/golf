/**
 * Everything that decides how a stroke feels: how fast the needle runs, how exact a tap has to be and how long the
 * result stays on the screen. The direction and the power share the same times. All times are in seconds.
 */
import type { ClubId } from "./clubs.ts";
import { Surf, type SurfId } from "./surface.ts";

/** One way across the bar from the fairway, from one end to the other. */
export const CROSSING: Record<ClubId, number> = {
  driver: 0.85,
  wood3: 0.95,
  wood5: 0.95,
  hybrid: 1.05,
  iron4: 1.15,
  iron5: 1.15,
  iron6: 1.15,
  iron7: 1.3,
  iron8: 1.3,
  iron9: 1.3,
  pw: 1.5,
  gw: 1.5,
  sw: 1.5,
  lw: 1.5,
  putter: 1.9,
};

/** The ground multiplies the time above, a smaller number means a faster needle. */
export const GROUND_TIME: Record<SurfId, number> = {
  [Surf.Tee]: 1,
  [Surf.Fairway]: 1,
  [Surf.Fringe]: 1,
  [Surf.Green]: 1,
  [Surf.Semi]: 0.9,
  [Surf.Rough]: 0.8,
  [Surf.Field]: 0.8,
  [Surf.Path]: 0.75,
  [Surf.Forest]: 0.75,
  [Surf.Wetland]: 0.75,
  [Surf.Bunker]: 0.65,
  [Surf.Ice]: 0.7,
  [Surf.Tall]: 0.6,
  // Nobody plays from water.
  [Surf.Water]: 1,
};
/** Only the wide sole of the sand wedge is at home in a bunker. */
export const SAND_WEDGE_IN_BUNKER = 0.85;

/** Width of the perfect strip around the middle line, as a share of the whole direction bar. */
export const PERFECT_WIDTH = 0.03;
/**
 * The ball never flies quite straight on its own, except after a perfect stroke. This random part comes in evenly
 * too, it is all there once the needle stops this far from the line. The end of the bar is 1.
 */
export const SPREAD_FULL_AT = 0.15;
/** Width of each of the two red bands at the ends, as a share of the whole direction bar. */
export const WIDE_WIDTH = 0.17;
/** In the red bands the sidespin grows faster than before them. At the very end of the bar there is this much more of it. */
export const WIDE_EXTRA = 0.3;

/** The stopped needle stays on the screen for this long, so that everybody sees where it ended. */
export const LOCK_HOLD = 1.15;
/** Short breath between the first look at the power gauge and the moment it starts to fill. */
export const BREATH = 0.3;

/** End of the power gauge. Everything above 1 is an overswing. */
export const POWER_MAX = 1.2;
/** Below this the swing is an easy one: less spin and a smaller spread. */
export const POWER_LIGHT = 0.8;

/**
 * Everything about the weather and the time of day that can be tuned: what the rain, the fog and the snow do to the
 * game, how strong a wind may get, when the light changes and how much falls from the sky on a slow phone.
 */
import type { WeatherKind } from "./weather.ts";

// ---- the ball ---------------------------------------------------------------

export type GroundEffect = {
  /** The rolling ball is braked this many times harder on fairways, tees and all longer grass. */
  roll: number;
  /** The same for greens and the fringe around them. The mark on the power gauge counts with it. */
  green: number;
  /** Share of the usual height after a bounce … */
  bounce: number;
  /** … and of the usual speed along the ground. Both shorten the way after the landing. */
  grip: number;
};
const DRY: GroundEffect = { roll: 1, green: 1, bounce: 1, grip: 1 };
/** Water, sand and paths stay as they are. Fog and clouds only change the picture. */
export const GROUND_EFFECT: Record<WeatherKind, GroundEffect> = {
  clear: DRY,
  partly: DRY,
  cloudy: DRY,
  fog: DRY,
  rain: { roll: 1.25, green: 1.15, bounce: 0.88, grip: 0.92 },
  snow: { roll: 1.4, green: 1.1, bounce: 0.8, grip: 0.88 },
};

/** Real wind stronger than this, in metres a second, blows only so much in the game. Nobody could play in a storm. */
export const WIND_MAX = 8;

// ---- where the weather comes from -------------------------------------------

/** One answer of the weather service is good for this long, in minutes. */
export const FRESH_MINUTES = 15;
/** After a failure the service is left alone for this many minutes. */
export const RETRY_MINUTES = 3;
/** The service has this many seconds to answer. */
export const TIMEOUT_SECONDS = 8;
/** The loading screen waits for the weather no longer than this, in seconds. A late answer still changes the sky. */
export const LOADING_WAIT_SECONDS = 1.8;
/** Below this visibility, in metres, it is foggy. */
export const FOG_BELOW = 1200;

// ---- time of day ------------------------------------------------------------

/**
 * Minutes around the sunrise in which one light runs into the next. The sunset is the same the other way round.
 * The night ends at `dawn[0]`, the light of the sunrise is complete between `dawn[1]` and `day[0]`, from `day[1]` on it is day.
 */
export const TWILIGHT = { dawn: [-50, -10], day: [35, 85] } as const;
/** The game looks at the clock this often, in seconds. */
export const CLOCK_SECONDS = 20;

// ---- what falls from the sky --------------------------------------------------

/** Drops and flakes in the picture at once on a fast computer in the heaviest weather. */
export const FALLING = { rain: 1500, snow: 1000, rings: 70 } as const;
/** Share of them on devices with a touch screen, on those with four processor cores or fewer, and whenever the picture gets too slow. */
export const FEWER = { touch: 0.45, weak: 0.7, slow: 0.6 } as const;

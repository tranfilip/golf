/** Values that change every frame. They stay out of React state on purpose. */
import type { BallSim, Fate, Launch } from "./physics";
import type { Vec2 } from "./geom";
import type { CartState, GolferState, Trip } from "./trip";

export const live = {
  /** Drawn ball position in the course frame, z includes the facet correction. */
  ball: { x: 0, y: 0, z: 0, ground: 0 },
  sim: null as BallSim | null,
  /** Stroke that is being swung, handed to the simulation at the moment of impact. */
  pending: null as Launch | null,
  /** What the running shot is going to do. */
  fate: null as Fate | null,
  /** Time when the last swing began. */
  swungAt: 0,
  /** Direction of the last shot, the camera follows it. */
  heading: 0,
  meterStart: 0,
  /** Extra zoom-out from vertical dragging, 0 to 1. */
  lift: 0,
  /** Time when the current phase began, in seconds. */
  since: 0,
  camera: { x: 0, y: 0, z: 0 },
  /** Whatever the camera must see right now. Trees in between step aside. */
  focus: { x: 0, y: 0, z: 0 },
  /** Holds the camera still, used by scripts/render-images.mjs for the pictures on the home screen. */
  still: null as { x: number; y: number; z: number; yaw: number; pitch: number; dist: number } | null,
  landing: null as Vec2 | null,
  labels: { pin: null as HTMLElement | null, landing: null as HTMLElement | null },
  golfer: { x: 0, y: 0, face: 0, act: "idle", t: 0, club: "driver", speed: 0, mood: 0, back: 0 } as GolferState,
  cart: { x: 0, y: 0, yaw: 0, speed: 0, steer: 0, roll: 0 } as CartState,
  trip: null as Trip | null,
  /** Time when the trip begins. May lie in the future while the camera still flies over the hole. */
  tripAt: 0,
  /** Last knock on the flag: strength and time in seconds. */
  knock: { power: 0, at: -10 },
};

/** Seconds the meter needs from empty to full. */
export const METER_RISE = 1.15;

/** Meter reading at a given moment: runs up and down between 0 and 1. */
export function meterAt(now: number, slow: boolean): number {
  const t = Math.max(0, now - live.meterStart) / (METER_RISE * (slow ? 1.35 : 1));
  const phase = t % 2;
  return phase < 1 ? phase : 2 - phase;
}
export const nowSeconds = () => performance.now() / 1000;

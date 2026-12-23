/** Values that change every frame. They stay out of React state on purpose. */
import type { BallSim } from "./physics";
import type { Vec2 } from "./geom";

export const live = {
  /** Drawn ball position in the course frame, z includes the facet correction. */
  ball: { x: 0, y: 0, z: 0, ground: 0 },
  sim: null as BallSim | null,
  /** Direction of the last shot, the camera follows it. */
  heading: 0,
  meterStart: 0,
  /** Extra zoom-out from vertical dragging, 0 to 1. */
  lift: 0,
  /** Time when the current phase began, in seconds. */
  since: 0,
  camera: { x: 0, y: 0, z: 0 },
  /** Holds the camera still, used by scripts/render-images.mjs for the pictures on the home screen. */
  still: null as { x: number; y: number; z: number; yaw: number; pitch: number; dist: number } | null,
  landing: null as Vec2 | null,
  labels: { pin: null as HTMLElement | null, landing: null as HTMLElement | null },
};

/** Seconds the meter needs from empty to full. */
export const METER_RISE = 1.15;

/** Meter reading at a given moment: runs up and down between 0 and 1. */
export function meterAt(now: number, slow: boolean): number {
  const t = (now - live.meterStart) / (METER_RISE * (slow ? 1.35 : 1));
  const phase = t % 2;
  return phase < 1 ? phase : 2 - phase;
}
export const nowSeconds = () => performance.now() / 1000;

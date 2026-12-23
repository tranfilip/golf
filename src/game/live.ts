/** Values that change every frame. They stay out of React state on purpose. */
import type { BallSim, Fate, Launch } from "./physics";
import type { Vec2 } from "./geom";
import { powerAt, swayAt, type Rhythm } from "./stroke";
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
  /** Moment when the line begins to swing, later the moment when the gauge begins to fill. May lie in the future. */
  strokeStart: 0,
  rhythm: { sway: 1, rise: 1, side: 1 } as Rhythm,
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
  labels: { pin: null as HTMLElement | null, landing: null as HTMLElement | null, wind: null as HTMLElement | null },
  golfer: { x: 0, y: 0, face: 0, act: "idle", t: 0, club: "driver", speed: 0, mood: 0, back: 0 } as GolferState,
  cart: { x: 0, y: 0, yaw: 0, speed: 0, steer: 0, roll: 0 } as CartState,
  trip: null as Trip | null,
  /** Time when the trip begins. May lie in the future while the camera still flies over the hole. */
  tripAt: 0,
  /** Last knock on the flag: strength and time in seconds. */
  knock: { power: 0, at: -10 },
};

/** Where the aiming line is right now. */
export const swayNow = () => swayAt(nowSeconds() - live.strokeStart, live.rhythm);
/** What the power gauge shows right now. */
export const powerNow = () => powerAt(nowSeconds() - live.strokeStart, live.rhythm);

let latest = 0;
/** Seconds the clock has been held for so far, and the time at which it is being held right now. */
let lost = 0;
let held: number | null = null;

/** Time of the current picture, so that nothing jerks when the browser gets to its work a little earlier or later. */
function pictureTime(): number {
  const now = performance.now();
  const frame = Number(globalThis.document?.timeline?.currentTime ?? now);
  return (now - frame >= 0 && now - frame < 60 ? frame : now) / 1000;
}

/** Clock of the game. It stands still within one picture and while a panel covers the game. It never runs backwards. */
export function nowSeconds(): number {
  if (held !== null) return held;
  const t = pictureTime() - lost;
  return (latest = t < latest - 1 ? t : Math.max(latest, t));
}

/** Stops the clock and lets it go on from the same moment. */
export function holdClock(on: boolean): void {
  if (on === (held !== null)) return;
  if (on) return void (held = nowSeconds());
  lost = pictureTime() - held!;
  held = null;
}

/** Values that change every frame. They stay out of React state on purpose. */
import { lastTurn } from "./beat";
import type { BallSim, Fate, Launch, Preview } from "./physics";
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
  /** Time when the golfer begins to take the cover off a club that was picked at the ball, null if there is nothing to take off. */
  unveilAt: null as number | null,
  /** Direction the player aims to. It changes with every move of the finger, so nothing of it goes through React. */
  yaw: 0,
  /** Power that takes the ball to where the player aims, at most 1. */
  power: 1,
  /** Place of the flag on the gauge: the power that stops the ball at the hole, beyond the end of the gauge when the club does not get there. The gauge gets to know it when the stroke begins. */
  mark: 1,
  /** How hard a putt at 100 % is, see `cupPutt`. */
  load: 1,
  /** Metres to the point that shows the direction of a putt. `wish` is what the player has asked for, the point itself never leaves the green. */
  aim: 1,
  wish: 1,
  /** The point itself, null with any other club. */
  target: null as Vec2 | null,
  /** Way of the ball for the current club and direction, and whether they have changed since it was worked out. */
  guide: null as Preview | null,
  stale: false,
  /** Time when the player began to turn this shot, null before that. */
  turnedAt: null as number | null,
  /** Direction of the last shot, the camera follows it. */
  heading: 0,
  /** Moment when the line begins to swing, later the moment when the gauge begins to fill. May lie in the future. */
  strokeStart: 0,
  rhythm: { cross: 1, side: 1 } as Rhythm,
  /** Extra zoom-out from vertical dragging, 0 to 1. */
  lift: 0,
  /** Time when the current phase began, in seconds. */
  since: 0,
  /** The ball lies somewhere else all of a sudden and nobody has gone there. The camera has to follow it at once. */
  leap: false,
  /** Pixels the picture is moved up by, because something lies over its lower part. */
  raise: 0,
  camera: { x: 0, y: 0, z: 0 },
  /** Whatever the camera must see right now. Trees in between step aside. */
  focus: { x: 0, y: 0, z: 0 },
  /** Holds the camera still, used by scripts/render-images.mjs for the pictures on the home screen. */
  still: null as { x: number; y: number; z: number; yaw: number; pitch: number; dist: number } | null,
  /** Nobody is on the tee of the home page. The still that comes before the scene is made that way, it cannot know what the player wears. */
  empty: false,
  landing: null as Vec2 | null,
  labels: { pin: null as HTMLElement | null, landing: null as HTMLElement | null, wind: null as SVGElement | null, /** Writes how far the ball flies. */ carry: null as (() => void) | null },
  golfer: { x: 0, y: 0, face: 0, act: "idle", t: 0, club: "driver", speed: 0, mood: 0, back: 0, hand: { x: 0, y: 0, z: 0 } } as GolferState,
  cart: { x: 0, y: 0, yaw: 0, speed: 0, steer: 0, roll: 0 } as CartState,
  trip: null as Trip | null,
  /** Time when the trip begins. May lie in the future while the camera still flies over the hole. */
  tripAt: 0,
  /** Last knock of the ball on the pole: strength from 0 to 1 and time in seconds. */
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
  return (now - frame >= 0 && now - frame < 60 ? lastTurn(frame) : now) / 1000;
}

/** Clock of the game. It stands still within one picture and while a panel covers the game. It never runs backwards. */
export function nowSeconds(): number {
  if (held !== null) return held;
  const t = pictureTime() - lost;
  return (latest = t < latest - 1 ? t : Math.max(latest, t));
}

/** Time on the clock of the game at which a tap or a key was really pressed, from the `timeStamp` of its event. That is a little before the game hears of it. */
export function momentOf(stamp: number): number {
  const now = performance.now();
  return held ?? (stamp > 0 && stamp <= now ? stamp : now) / 1000 - lost;
}

/**
 * Time of the page, in milliseconds, at which the clock of the game gets to `t`. Null while it stands still. For whatever
 * the browser moves by itself, such as the needles of the two bars.
 */
export const pageTime = (t: number): number | null => (held === null ? (t + lost) * 1000 : null);

const followers = new Set<() => void>();
/** Tells whenever the clock stops or goes on. Gives back what to call when nobody wants to know any more. */
export function onHold(follow: () => void): () => void {
  followers.add(follow);
  return () => void followers.delete(follow);
}

const holders = new Set<string>();
/** Stops the clock and lets it go on from the same moment. It stands still for as long as anybody holds it. */
export function holdClock(hold: boolean, who: "pause" | "hole" | "hush" = "pause"): void {
  if (hold) holders.add(who);
  else holders.delete(who);
  const on = holders.size > 0;
  if (on === (held !== null)) return;
  if (on) held = nowSeconds();
  else {
    lost = pictureTime() - held!;
    held = null;
  }
  for (const follow of followers) follow();
}

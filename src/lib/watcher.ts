import type { Change } from "@/scene/pace";

/**
 * What has been drawn for the first time, by name: things whose data the graphics chip had to fetch, and ways of drawing that
 * it had to get ready. Things that have only come into the picture, with all of their data there, are in `came`. `shaders`
 * tells who has asked for a shader that was not there yet. See scene/watch.ts.
 */
export type Fresh = { things: string[]; ways: string[]; came: string[]; shaders: string[] };
/** How many shaders, textures and shapes there are on the graphics chip. */
export type Made = { shaders: number; maps: number; shapes: number };

/** One turn of the display as the scene has seen it. */
export type Turn = {
  /** When it was, as the browser tells it, and when the scene got to it, in milliseconds. */
  at: number;
  began: number;
  /** The very first one of a scene, or after a pause. */
  first: boolean;
  /** Whether there was a new picture, and whether it came right after the one before. A very fast display may get only every second one. */
  painted: boolean;
  full: boolean;
  /** Milliseconds that the game has worked on the picture, and how many of them it was telling the graphics chip what to draw. */
  work: number;
  drawing: number;
  /** What was on the chip before that. */
  made: Made;
  calls: number;
  triangles: number;
  /** Share of its own size that the picture has right now, pixels of it for one pixel of the page, and its size. */
  scale: number;
  /** Pixels it may have, infinite without a limit, and why that has changed the last time. */
  limit: number;
  change: Change | null;
  dots: number;
  size: readonly [number, number];
  /** The time that the game shows, in milliseconds, how long one turn of the display takes, and where the camera and the ball are, in meters. */
  time: number;
  tick: number;
  camera: readonly [number, number, number];
  ball: readonly [number, number, number];
  level: string;
  /** Names of all that has been drawn for the first time in this picture. */
  fresh: Fresh;
  /** Shaders that have been made while somebody was looking, on all of this visit. There should be none, see scene/watch.ts. */
  late: number;
};

/** A tap that has stopped a needle. */
export type Tap = {
  /** When the needle was stopped, and how many milliseconds after the finger had touched the glass. */
  at: number;
  late: number;
  /** Pictures in which the needle has still moved after the touch. */
  more: number;
};

/** Work outside of the pictures that is worth a name: a tap on a bar, the tutorial that begins, the next hole on its way to the chip, the sound that is switched on, what the workers send, and the round that is saved, and the hidden panel itself. */
export type Job = "tap" | "tutorial" | "ahead" | "sound" | "worker" | "tones" | "save" | "panel";

/** Everybody who keeps the page busy between two pictures and can be told apart: React, what listens to fingers and keys, the sounds, what the game itself writes on the page with every turn of the display, and
 * what the browser makes of all that: which style everything has and where it lies, and the layers it is painted on. */
export type Who = "react" | "events" | "sounds" | "page" | "layout" | "paint" | Job;

/** A turn of the display that was too long, as the browser itself tells it. Safari does not. */
export type LongFrame = {
  /** When it began and how long it was, in milliseconds. */
  at: number;
  long: number;
  /** Milliseconds for style and layout, also those that a script has asked for in the middle of its work. */
  laid: number;
  /** The script that took longest, and its milliseconds without those. */
  script: string;
  time: number;
};

/**
 * Whoever wants to know of every turn, of every tap that stops a needle, and of when somebody begins to work and is done, see
 * ui/PerfPanel.tsx. In a normal game nobody does, and then nothing is counted.
 */
export const watcher = {
  turn: null as ((turn: Turn) => void) | null,
  tap: null as ((tap: Tap) => void) | null,
  begin: null as ((who: Who) => void) | null,
  end: null as (() => void) | null,
  /** Everything that belongs to this turn of the display has been done, and the browser comes next. */
  settle: null as (() => void) | null,
  /** Whether the scene is working on its picture right now. */
  scene: false,
};
/** Does something and tells the panel how long it has taken. */
export function timed(who: Who, work: () => void): void {
  const { begin, end } = watcher;
  if (!begin || !end) return work();
  begin(who);
  work();
  end();
}

const KEY = "golfingers.perf";
/** Whether ?perf is in the address, or has been before on this visit: it gets lost on the way to a course. ?perf=0 ends it. */
export function wantsPanel(): boolean {
  const asked = new URLSearchParams(window.location.search).get("perf");
  try {
    if (asked !== null) sessionStorage.setItem(KEY, asked === "0" ? "" : "1");
    return !!sessionStorage.getItem(KEY);
  } catch {
    return asked !== null && asked !== "0";
  }
}

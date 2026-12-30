/**
 * Getting a hole ready takes the better part of a second, on a phone several. That happens in a worker,
 * so the picture never stands still meanwhile. Where no worker can run, the hole is made on the spot.
 */
import { report } from "@/lib/report/trap";
import type { Model, Stock } from "@/scene/packed";
import { useWardrobe } from "@/lib/wardrobe";
import { fileUrl } from "@/lib/files";
import { scalesHere } from "@/lib/scales";
import { timed } from "@/lib/watcher";
import type { Parts } from "@/scene/groundwork";
import type { SceneModels } from "@/scene/scenemodels";
import type { CourseData } from "./course/types.ts";
import type { Daytime } from "./daylight.ts";
import type { Stroke } from "./foresight.ts";
import type { Vec2 } from "./geom.ts";
import type { Answers } from "./memo.ts";
import { KEPT, pack, unpack, type Job, type OnStep, type Order, type Packed, type Place, type Reply } from "./packing.ts";
import type { Grounds } from "./weather.ts";
import type { HoleWorld } from "./world.ts";

export type { Place };

/** Longest silence of a worker that has something to do, in milliseconds. After that the hole is made here after all. */
const PATIENCE = 20_000;

let worker: Worker | null = null;
let broken = false;
let last = 0;
const waiting = new Map<number, (done: unknown) => void>();
/** Whoever wants to know how far a job has got. */
const watching = new Map<number, OnStep>();
let silence: ReturnType<typeof setTimeout> | undefined;

/** An old phone needs longer than that for one hole, and jobs wait for each other. As long as something still comes, the worker is only slow, and so would this page be. */
function heard(): void {
  clearTimeout(silence);
  silence = waiting.size ? setTimeout(giveUp, PATIENCE) : undefined;
}

function giveUp(): void {
  broken = true;
  clearTimeout(silence);
  worker?.terminate();
  worker = null;
  for (const done of waiting.values()) done(undefined);
  waiting.clear();
  watching.clear();
}

function take(data: Reply): void {
  if (data.step !== undefined) watching.get(data.id)?.(data.step);
  else {
    scalesHere()?.weigh(data.done);
    waiting.get(data.id)?.(data.done);
    waiting.delete(data.id);
    watching.delete(data.id);
  }
  heard();
}

/** Undefined when the worker could not do it, or if it only was to do it ahead of time. */
function ask<T>(job: Job & { ahead?: boolean }, onStep?: OnStep): Promise<T | undefined> {
  if (broken || typeof Worker === "undefined") return Promise.resolve(undefined);
  try {
    if (!worker) {
      worker = new Worker(new URL("./prepare.worker.ts", import.meta.url), { type: "module" });
      // The browser puts the data together only when somebody asks for it, so that belongs to the time it takes.
      worker.onmessage = (e: MessageEvent<Reply>) => timed("worker", () => take(e.data));
      worker.onerror = (e) => {
        report(e, "prepare");
        giveUp();
      };
    }
    const id = ++last;
    if (onStep) watching.set(id, onStep);
    worker.postMessage({ id, ...job } satisfies Order);
    return new Promise((done) => {
      waiting.set(id, (answer) => done(answer as T | undefined));
      silence ??= setTimeout(giveUp, PATIENCE);
    });
  } catch {
    giveUp();
    return Promise.resolve(undefined);
  }
}

export const courseUrl = (id: string) => fileUrl(`/courses/${id}.json`);
/** Which hole a question is about. The worker loads the course itself. */
const hole = (course: CourseData, n: number) => ({ url: new URL(courseUrl(course.id), location.href).href, n });
const holeOf = ({ course, hole: own }: HoleWorld) => hole(course, course.holes.indexOf(own));

let stock: Promise<unknown> | null = null;
/** The trees take four times as long as all the rest. */
const CREW = 0.2;
let crewThere: () => void;
/** Golfer, cart, ball and noise are there, which is enough for a rehearsal. Somebody has to ask for the whole stock first. */
export const crew = new Promise<void>((done) => (crewThere = done));
/** Whoever wants to know how much of it there is, and how much that is. */
const hears = new Set<OnStep>();
let share = 0;

/** Golfer, cart, ball and noise first, then all trees. Better asked for before the course is there, the worker has nothing else to do yet. */
export function stockUp(onStep: OnStep = () => {}): Promise<unknown> {
  hears.add(onStep);
  onStep(share);
  if (stock) return stock;
  const { outfit } = useWardrobe.getState();
  const get = async (part: "crew" | "trees", from: number, to: number) => {
    const got = await ask<Stock>({ job: "stock", part, outfit }, (done) => {
      share = from + (to - from) * done;
      for (const hear of hears) hear(share);
    });
    if (got) (await import("@/scene/packed")).fillShelf(got);
  };
  return (stock = Promise.all([get("crew", 0, CREW).then(crewThere!), get("trees", CREW, 1)]).then(() => hears.clear()));
}

type Made = { packed: Packed; models: SceneModels };
/** A hole that has been made. */
export type Ready = {
  /** Puts it together. That takes a moment too, so it is left to whoever knows when nobody is looking. */
  build(): Place;
  /**
   * Lets the worker find out before that what the page would otherwise have to look for in the middle of `build`, for a ball on this ground.
   * @param soon somebody waits for it. If the worker has other things to do first, the page is faster on its own.
   */
  look(ground: Grounds, ball: Vec2 | null, soon?: boolean): Promise<void>;
  /** What can be sent to the graphics chip long before that, see ahead.ts. */
  parts: Parts;
};

/** The last few holes, for the home page and all courses together: whoever has seen a hole there does not wait for it again. */
const kept = new Map<string, Promise<Made>>();

const keyOf = (course: CourseData, n: number, time: Daytime) => `${course.id} ${n} ${time}`;

/** The hole that the worker has been told to make ahead of time. `id` is that order. */
let early: { key: string; id: number } | null = null;
/**
 * Has a hole made that will be needed later, and has the worker look around on it for a ball on the tee. Nothing of that comes
 * here before somebody asks for it with `prepare`: it is some thirty megabytes, and whoever plays would notice them arriving.
 */
export async function makeAhead(course: CourseData, n: number, time: Daytime, ground: Grounds): Promise<void> {
  const key = keyOf(course, n, time);
  await stockUp();
  if (early?.key === key || kept.has(key)) return;
  void ask({ job: "hole", ahead: true, time, ...hole(course, n) });
  early = { key, id: last };
  void ask({ job: "ball", ahead: true, ground, ball: course.holes[n].line[0], first: true, ...hole(course, n) });
}

async function make(course: CourseData, n: number, time: Daytime, onStep?: OnStep): Promise<Made> {
  await stockUp();
  if (early?.key === keyOf(course, n, time)) {
    // The worker may be in the middle of it. Then it goes on telling about that order, not about the one that comes now.
    if (onStep && waiting.has(early.id)) watching.set(early.id, onStep);
    early = null;
  }
  const made = await ask<Made>({ job: "hole", time, ...hole(course, n) }, onStep);
  const packed = made?.packed ?? pack(course, n);
  return { packed, models: made?.models ?? (await import("@/scene/scenemodels")).modelsOf(unpack(course, n, packed), time) };
}

/** Hole `n` of a course, counted from 0. The shadows are made for the given time of the day. */
export async function prepare(course: CourseData, n: number, time: Daytime = "day", onStep?: OnStep): Promise<Ready> {
  const key = keyOf(course, n, time);
  let made = kept.get(key);
  if (!made) {
    kept.set(key, (made = make(course, n, time, onStep)));
    // Whoever tries again after a failure must not get the same failure.
    made.catch(() => kept.delete(key));
    for (const old of kept.keys()) if (kept.size > KEPT) kept.delete(old);
  }
  const { packed, models } = await made;
  let place: Place | null = null;
  const seen = new Map<string, Promise<void>>();
  const known: Answers = [];
  const build = () => {
    place ??= { ...unpack(course, n, packed), models };
    place.world.memo.learn(known.splice(0));
    return place;
  };
  const look = async (ground: Grounds, ball: Vec2 | null, soon = false) => {
    const at = ball ?? course.holes[n].line[0];
    const key = `${at} ${JSON.stringify(ground)}`;
    let asked = seen.get(key);
    if (!asked && soon && waiting.size) return;
    if (!asked) seen.set(key, (asked = ask<Answers>({ job: "ball", ground, ball: at, first: true, ...hole(course, n) }).then((answers) => void known.push(...(answers ?? [])))));
    return asked;
  };
  return { build, look, parts: { terrain: packed.terrain, banks: packed.banks, lawn: packed.lawn, models, theme: course.theme } };
}

/** Lets the worker find all that will be needed after a stroke. */
export async function lookAhead(world: HoleWorld, stroke: Stroke): Promise<void> {
  const answers = await ask<Answers>({ job: "stroke", stroke, ...holeOf(world) });
  if (answers) world.memo.learn(answers);
}

/** Lets the worker find out how hard each club has to be swung from here, before the player looks through his bag. */
export async function lookAround(world: HoleWorld, ball: Vec2): Promise<void> {
  const answers = await ask<Answers>({ job: "ball", ground: world.ground, ball, ...holeOf(world) });
  if (answers) world.memo.learn(answers);
}

/** Lets the worker look for the places of the tutorial and for all it wants to know about them. */
export async function lookDrill(world: HoleWorld): Promise<void> {
  const answers = await ask<Answers>({ job: "drill", ground: world.ground, ...holeOf(world) });
  if (answers) world.memo.learn(answers);
}

/** Shadows of the small things on a hole for another place of the sun. */
export const newShadows = (world: HoleWorld, sun: number[]) => ask<Model[]>({ job: "shadows", sun, ...holeOf(world) });

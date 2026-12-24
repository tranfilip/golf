/**
 * Getting a hole ready takes the better part of a second, on a phone several. That happens in a worker,
 * so the picture never stands still meanwhile. Where no worker can run, the hole is made on the spot.
 */
import type { Model, Stock } from "@/scene/packed";
import { useWardrobe } from "@/lib/wardrobe";
import type { SceneModels } from "@/scene/scenemodels";
import type { CourseData } from "./course/types.ts";
import type { Daytime } from "./daylight.ts";
import type { Stroke } from "./foresight.ts";
import type { Answers } from "./memo.ts";
import { pack, unpack, type Job, type OnStep, type Order, type Packed, type Place, type Reply } from "./packing.ts";
import type { HoleWorld } from "./world.ts";

export type { Place };

/** Longest wait for the worker in milliseconds. After that the hole is made here after all. */
const PATIENCE = 20_000;

let worker: Worker | null = null;
let broken = false;
let last = 0;
const waiting = new Map<number, (done: unknown) => void>();
/** Whoever wants to know how far a job has got. */
const watching = new Map<number, OnStep>();

function giveUp(): void {
  broken = true;
  worker?.terminate();
  worker = null;
  for (const done of waiting.values()) done(undefined);
  waiting.clear();
  watching.clear();
}

/** Undefined when the worker could not do it. */
function ask<T>(job: Job, onStep?: OnStep): Promise<T | undefined> {
  if (broken || typeof Worker === "undefined") return Promise.resolve(undefined);
  try {
    if (!worker) {
      worker = new Worker(new URL("./prepare.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.step !== undefined) return watching.get(data.id)?.(data.step);
        waiting.get(data.id)?.(data.done);
        waiting.delete(data.id);
        watching.delete(data.id);
      };
      worker.onerror = giveUp;
    }
    const id = ++last;
    if (onStep) watching.set(id, onStep);
    worker.postMessage({ id, ...job } satisfies Order);
    return new Promise((done) => {
      const late = setTimeout(giveUp, PATIENCE);
      waiting.set(id, (answer) => {
        clearTimeout(late);
        done(answer as T | undefined);
      });
    });
  } catch {
    giveUp();
    return Promise.resolve(undefined);
  }
}

export const courseUrl = (id: string) => `/courses/${id}.json`;
/** Which hole a question is about. The worker loads the course itself. */
const hole = (course: CourseData, n: number) => ({ url: new URL(courseUrl(course.id), location.href).href, n });
const holeOf = ({ course, hole: own }: HoleWorld) => hole(course, course.holes.indexOf(own));

let stock: Promise<void> | null = null;
/** Golfer, cart, trees, ball and noise. Better asked for before the course is there, the worker has nothing else to do yet. */
export function stockUp(onStep?: OnStep): Promise<void> {
  return (stock ??= ask<Stock>({ job: "stock", outfit: useWardrobe.getState().outfit }, onStep).then(async (made) => {
    if (made) (await import("@/scene/packed")).fillShelf(made);
  }));
}

/**
 * Hole `n` of a course, counted from 0. The shadows are made for the given time of the day.
 * Putting it together takes a moment too, so that is left to whoever knows when nobody is looking.
 */
export async function prepare(course: CourseData, n: number, time: Daytime = "day", onStep?: OnStep): Promise<() => Place> {
  await stockUp();
  const made = await ask<{ packed: Packed; models: SceneModels }>({ job: "hole", time, ...hole(course, n) }, onStep);
  const packed = made?.packed ?? pack(course, n);
  const models = made?.models ?? (await import("@/scene/scenemodels")).modelsOf(unpack(course, n, packed), time);
  let place: Place | null = null;
  return () => (place ??= { ...unpack(course, n, packed), models });
}

/** Lets the worker find the ways that will be needed after a stroke. */
export async function lookAhead(world: HoleWorld, stroke: Stroke): Promise<void> {
  const answers = await ask<Answers>({ job: "stroke", stroke, ...holeOf(world) });
  if (answers) world.memo.learn(answers);
}

/** Shadows of the small things on a hole for another place of the sun. */
export const newShadows = (world: HoleWorld, sun: number[]) => ask<Model[]>({ job: "shadows", sun, ...holeOf(world) });

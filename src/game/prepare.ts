/**
 * Getting a hole ready takes the better part of a second, on a phone several. That happens in a worker,
 * so the picture never stands still meanwhile. Where no worker can run, the hole is made on the spot.
 */
import type { CourseData } from "./course/types.ts";
import { pack, unpack, type Order, type Packed, type Place, type Reply } from "./packing.ts";

export type { Place };

/** Longest wait for the worker in milliseconds. After that the hole is made here after all. */
const PATIENCE = 20_000;

let worker: Worker | null = null;
let broken = false;
let last = 0;
const waiting = new Map<number, (packed: Packed | null) => void>();

function giveUp(): void {
  broken = true;
  worker?.terminate();
  worker = null;
  for (const done of waiting.values()) done(null);
  waiting.clear();
}

function ask(url: string, n: number): Promise<Packed | null> {
  if (broken || typeof Worker === "undefined") return Promise.resolve(null);
  try {
    if (!worker) {
      worker = new Worker(new URL("./prepare.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        waiting.get(data.id)?.(data.packed ?? null);
        waiting.delete(data.id);
      };
      worker.onerror = giveUp;
    }
    const id = ++last;
    worker.postMessage({ id, url, n } satisfies Order);
    return new Promise((done) => {
      const late = setTimeout(giveUp, PATIENCE);
      waiting.set(id, (packed) => {
        clearTimeout(late);
        done(packed);
      });
    });
  } catch {
    giveUp();
    return Promise.resolve(null);
  }
}

export const courseUrl = (id: string) => `/courses/${id}.json`;

/** Hole `n` of a course, counted from 0. */
export async function prepare(course: CourseData, n: number): Promise<Place> {
  const packed = await ask(new URL(courseUrl(course.id), location.href).href, n);
  return unpack(course, n, packed ?? pack(course, n));
}

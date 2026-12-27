/** Makes holes in the background, see prepare.ts. It must not import that file, which in turn starts this one. */
import { modelsOf, shadowsOf, type SceneModels } from "@/scene/scenemodels";
import { makeStock } from "@/scene/stock";
import type { CourseData } from "./course/types.ts";
import { afterStroke, atBall, atDrill, atFirst } from "./foresight.ts";
import { KEPT, pack, unpack, type OnStep, type Order, type Reply, type Site } from "./packing.ts";

let known: { url: string; course: Promise<CourseData> } | null = null;
/** The last few holes, for all questions that come later. */
const kept = new Map<string, { site: Site; small: SceneModels["small"] }>();
/** Share of the work on a hole that is done when only its models are missing. */
const PACKED = 0.8;

async function load(url: string): Promise<CourseData> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

/** Memory of all the arrays, which is handed over instead of being copied. */
function buffers(value: unknown, found = new Set<ArrayBufferLike>()): Set<ArrayBufferLike> {
  if (ArrayBuffer.isView(value)) found.add(value.buffer);
  else if (value && typeof value === "object") for (const v of Object.values(value)) buffers(v, found);
  return found;
}

/** The same with arrays of its own. Whatever is handed over is gone from here. */
function copied<T>(value: T): T {
  if (ArrayBuffer.isView(value)) return (value as unknown as Uint8Array).slice() as unknown as T;
  if (Array.isArray(value)) return (typeof value[0] === "number" ? value : value.map(copied)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copied(v)])) as T;
  return value;
}

async function work(order: Order, step: OnStep): Promise<unknown> {
  if (order.job === "stock") return makeStock(order.outfit, order.part, step);
  const { url, n } = order;
  const key = `${url} ${n}`;
  if (order.job === "hole") {
    if (known?.url !== url) known = { url, course: load(url) };
    const course = await known.course;
    const packed = pack(course, n, (share) => step(share * PACKED));
    step(PACKED);
    const site = unpack(course, n, packed);
    const models = modelsOf(site, order.time);
    kept.delete(key);
    kept.set(key, { site, small: models.small });
    for (const old of kept.keys()) if (kept.size > KEPT) kept.delete(old);
    // Grass and flowers are models by now. Nobody asks for the thousands of single plants any more.
    const decor = { ...packed.decor, plants: [], tufts: new Float32Array(0) };
    return { packed: copied({ ...packed, decor }), models: { ...models, small: copied(models.small) } };
  }
  const place = kept.get(key);
  if (!place) return undefined;
  if (order.job === "stroke") return afterStroke(place.site.world, order.stroke);
  if (order.job === "ball") return (order.first ? atFirst : atBall)(place.site.world, order.ground, order.ball);
  if (order.job === "drill") return atDrill(place.site.world, order.ground);
  return shadowsOf(place.small, place.site.world, place.site.terrain, order.sun);
}

/**
 * Answers to questions that the page has asked ahead of time. They stay here until it wants to have them: a hole is made of
 * hundreds of lists and some thirty megabytes, and to receive it while somebody plays would make the browser tidy up its
 * memory in the middle of a stroke.
 */
const early = new Map<string, Promise<unknown>>();
const nameOf = ({ id: _, ahead: __, ...job }: Order) => JSON.stringify(job);
function answer(order: Order, step: OnStep): Promise<unknown> {
  const name = nameOf(order);
  const there = early.get(name);
  if (there) {
    if (!order.ahead) early.delete(name);
    return there;
  }
  const done = work(order, step);
  if (!order.ahead) return done;
  // One hole ahead is enough, whatever belongs to another one is not needed any more.
  if (order.job === "hole") early.clear();
  early.set(name, done);
  done.catch(() => early.delete(name));
  return done;
}

const post = (reply: Reply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer);

self.onmessage = async ({ data: order }: MessageEvent<Order>) => {
  let done: unknown;
  try {
    done = await answer(order, (step) => post({ id: order.id, step }));
  } catch {
    if (order.job === "hole") known = null;
  }
  if (order.ahead) post({ id: order.id });
  else post({ id: order.id, done }, [...buffers(done)] as ArrayBuffer[]);
};

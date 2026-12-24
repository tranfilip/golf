/** Makes holes in the background, see prepare.ts. It must not import that file, which in turn starts this one. */
import { modelsOf, shadowsOf, type SceneModels } from "@/scene/scenemodels";
import { makeStock } from "@/scene/stock";
import type { CourseData } from "./course/types.ts";
import { afterStroke } from "./foresight.ts";
import { pack, unpack, type OnStep, type Order, type Reply, type Site } from "./packing.ts";

let known: { url: string; course: Promise<CourseData> } | null = null;
/** The hole that is being played and the one after it, for all questions that come later. */
const kept = new Map<string, { site: Site; small: SceneModels["small"] }>();
const KEPT = 2;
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
  if (order.job === "stock") return makeStock(order.outfit, step);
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
  return order.job === "stroke" ? afterStroke(place.site.world, order.stroke) : shadowsOf(place.small, place.site.terrain, order.sun);
}

const post = (reply: Reply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer);

self.onmessage = async ({ data: order }: MessageEvent<Order>) => {
  let done: unknown;
  try {
    done = await work(order, (step) => post({ id: order.id, step }));
  } catch {
    if (order.job === "hole") known = null;
  }
  post({ id: order.id, done }, [...buffers(done)] as ArrayBuffer[]);
};

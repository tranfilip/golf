/** Makes holes in the background, see prepare.ts. It must not import that file, which in turn starts this one. */
import type { CourseData } from "./course/types.ts";
import { pack, type Order, type Packed, type Reply } from "./packing.ts";

let known: { url: string; course: Promise<CourseData> } | null = null;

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

const post = (reply: Reply, transfer: Transferable[]) => (self as unknown as Worker).postMessage(reply, transfer);

self.onmessage = async ({ data: { id, url, n } }: MessageEvent<Order>) => {
  let packed: Packed | undefined;
  try {
    if (known?.url !== url) known = { url, course: load(url) };
    packed = pack(await known.course, n);
  } catch {
    known = null;
  }
  post({ id, packed }, packed ? ([...buffers(packed)] as ArrayBuffer[]) : []);
};

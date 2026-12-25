/** Asks OpenStreetMap: the Overpass API, which picks objects by their tags, and the main one, which gives all that lies in a box. */
import { addGeometry, type ApiElement, type OverpassElement } from "./lib-osm.ts";

const ENDPOINTS = process.env.OVERPASS_URL
  ? [process.env.OVERPASS_URL]
  : [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
      "https://overpass.private.coffee/api/interpreter",
    ];

/** Kilometre or so of surroundings, so that forests and rivers next to the course are complete. */
export const PAD = 0.003;

export const pause = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

/** The servers are free and often busy, so ask politely and more than once. */
export async function overpass(q: string, tries = 3): Promise<{ elements: OverpassElement[]; date: string }> {
  let last: unknown;
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt) await pause(Math.min(30, attempt * 10));
    for (const url of ENDPOINTS) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "golf-course-builder" },
          body: new URLSearchParams({ data: q }),
          signal: AbortSignal.timeout(180_000),
        });
        const text = await res.text();
        // Overpass reports many of its errors as a web page, some even with status 200.
        if (!res.ok || !text.trimStart().startsWith("{"))
          throw new Error(/Error<\/strong>:([^<]+)/.exec(text)?.[1].trim() ?? `HTTP ${res.status}, not JSON`);
        const json = JSON.parse(text) as {
          elements: OverpassElement[]; remark?: string; osm3s?: { timestamp_osm_base?: string };
        };
        if (json.remark?.includes("error")) throw new Error(json.remark);
        return { elements: json.elements, date: json.osm3s?.timestamp_osm_base?.slice(0, 10) ?? "unknown" };
      } catch (err) {
        last = err;
        console.warn(`  ${new URL(url).host}: ${(err as Error).message}`);
      }
    }
  }
  throw new Error(`Overpass is not reachable (${(last as Error).message})`);
}

const API = "https://api.openstreetmap.org/api/0.6";
async function api(path: string): Promise<ApiElement[] | null> {
  const res = await fetch(`${API}/${path}`, { headers: { "user-agent": "golf-course-builder" }, signal: AbortSignal.timeout(100_000) });
  if (res.status === 400) return null; // More than 50 000 nodes in one piece.
  if (!res.ok) throw new Error(`OpenStreetMap API: HTTP ${res.status}`);
  return ((await res.json()) as { elements: ApiElement[] }).elements;
}

type Wanted = (el: { type: OverpassElement["type"]; tags?: Record<string, string> }) => boolean;
/** The live database. It has no filter by tags, so everything in the box is loaded and sorted out here. */
export async function live([w, s, e, n]: number[], isWanted: Wanted): Promise<{ elements: OverpassElement[]; date: string }> {
  const all = new Map<string, ApiElement>();
  const add = (list: ApiElement[]) => list.forEach((el) => all.set(`${el.type}/${el.id}`, el));
  const boxes = [[w - PAD, s - PAD, e + PAD, n + PAD]];
  while (boxes.length) {
    const b = boxes.pop()!;
    const got = await api(`map.json?bbox=${b.map((v) => v.toFixed(5)).join(",")}`);
    if (got) add(got);
    else {
      const [x, y] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
      boxes.push([b[0], b[1], x, y], [x, b[1], b[2], y], [b[0], y, x, b[3]], [x, y, b[2], b[3]]);
    }
    await pause(1);
  }
  // Forests and rivers reach far beyond the box, their rings close only with all the pieces.
  const inside = new Set(all.keys());
  const torn = [...all.values()].filter(
    (el) => el.type === "relation" && el.tags?.type === "multipolygon" && isWanted(el) &&
      el.members!.some((m) => m.type === "way" && !all.has(`way/${m.ref}`)),
  );
  for (const el of torn) {
    add((await api(`relation/${el.id}/full.json`)) ?? []);
    await pause(1);
  }
  return {
    elements: addGeometry([...all.values()]).filter((el) => inside.has(`${el.type}/${el.id}`) && isWanted(el)),
    date: new Date().toISOString().slice(0, 10),
  };
}

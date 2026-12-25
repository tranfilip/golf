/** Makes the sea out of the coastline in OSM. */
import { clamp, dist, inRing, ringArea, type Box, type Vec2 } from "../src/game/geom.ts";

/** Joins pieces of coastline that go on from one to the next. All of them run with the land on their left. */
export function joinCoast(pieces: readonly Vec2[][]): Vec2[][] {
  const left = pieces.filter((p) => p.length > 1).map((p) => [...p]);
  for (let i = 0; i < left.length; i++) {
    const end = () => left[i][left[i].length - 1];
    for (let k = 0; k < left.length; k++) {
      if (k === i || dist(end(), left[k][0]) > 0.05) continue;
      left[i].push(...left[k].slice(1));
      left.splice(k, 1);
      if (k < i) i--;
      k = -1;
    }
  }
  return left;
}

const inside = (p: Vec2, b: Box) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
/** Where a ray from inside of a box leaves it. */
function leave([x, y]: Vec2, [dx, dy]: Vec2, b: Box): Vec2 {
  const t = Math.min(dx > 0 ? (b[2] - x) / dx : dx < 0 ? (b[0] - x) / dx : Infinity, dy > 0 ? (b[3] - y) / dy : dy < 0 ? (b[1] - y) / dy : Infinity);
  return [clamp(x + dx * t, b[0], b[2]), clamp(y + dy * t, b[1], b[3])];
}
/** Metres clockwise around a box to a point on its edge, from the corner in the south west. */
function around([x, y]: Vec2, [x0, y0, x1, y1]: Box): number {
  const [w, h] = [x1 - x0, y1 - y0];
  const d = [x - x0, y1 - y, x1 - x, y - y0];
  const side = d.indexOf(Math.min(...d));
  return side === 0 ? y - y0 : side === 1 ? h + x - x0 : side === 2 ? h + w + y1 - y : 2 * h + w + x1 - x;
}

/** How far back a coast is looked at to tell which way it goes on where the map ends. */
const TREND = 900;

/**
 * The sea inside of a large box: to the right of every coastline. Coasts that end before they reach the edge of the box go on
 * straight ahead, that far out only the horizon is left of them. Closed coastlines are islands.
 */
export function seaOf(pieces: readonly Vec2[][], box: Box): Vec2[][][] {
  const all = joinCoast(pieces);
  const closed = all.filter((c) => dist(c[0], c[c.length - 1]) < 0.05);
  const open = all.filter((c) => !closed.includes(c)).flatMap((coast) => {
    // Only the longest stretch inside of the box counts.
    const runs: Vec2[][] = [[]];
    for (const p of coast) inside(p, box) ? runs[runs.length - 1].push(p) : runs[runs.length - 1].length && runs.push([]);
    const run = runs.reduce((a, b) => (b.length > a.length ? b : a));
    if (run.length < 2) return [];
    const onward = (pts: Vec2[]): Vec2 => {
      const end = pts[pts.length - 1];
      const back = [...pts].reverse().find((p) => dist(p, end) > TREND) ?? pts[0];
      const l = dist(end, back) || 1;
      return leave(end, [(end[0] - back[0]) / l, (end[1] - back[1]) / l], box);
    };
    return [[onward([...run].reverse()), ...run, onward(run)]];
  });
  const total = 2 * (box[2] - box[0] + box[3] - box[1]);
  const corners: Vec2[] = [[box[0], box[1]], [box[0], box[3]], [box[2], box[3]], [box[2], box[1]]];
  const seas: Vec2[][] = [];
  const waiting = new Set(open);
  for (const first of open) {
    if (!waiting.has(first)) continue;
    const ring: Vec2[] = [];
    for (let coast = first; waiting.has(coast); ) {
      waiting.delete(coast);
      ring.push(...coast);
      // Along the edge of the box, with the sea still on the right, to the place where the next coast comes in.
      const from = around(coast[coast.length - 1], box);
      const ahead = (p: Vec2) => (around(p, box) - from + total) % total || total;
      const next = open.reduce((a, b) => (ahead(b[0]) < ahead(a[0]) ? b : a));
      ring.push(...corners.filter((c) => ahead(c) < ahead(next[0])).sort((a, b) => ahead(a) - ahead(b)));
      coast = next;
    }
    seas.push(ring);
  }
  const islands = closed.map((c) => c.slice(0, -1)).filter((c) => ringArea(c.flat()) > 0);
  return seas.map((ring) => [ring, ...islands.filter((c) => inRing(c[0][0], c[0][1], ring.flat()))]);
}

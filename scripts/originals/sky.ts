/** Nebeské ostrovy: nine holes on islands that float above a sea of clouds. Hanging bridges lead from one to the next, and what misses them is gone. */
import type { CourseData } from "../../src/game/course/types.ts";
import { clamp, distToPath, distToSegment, inRing, lerp, noise2, projectOnLine, lineLength, ringArea, smoothstep, type Vec2 } from "../../src/game/geom.ts";
import { flat, Plan, type Hole } from "./kit.ts";

/** Height of the clouds. The lowest island floats some thirty metres above them. */
const CLOUDS = -36;

/** One piece of an island: everything closer to a line than `ra` metres at its beginning and `rb` at its end. */
type Limb = [a: Vec2, b: Vec2, ra: number, rb: number];
type Isle = { limbs: Limb[]; /** Height, or that at the tee and at the green of its hole. */ z: number | [number, number]; hole: number; /** How much lower the ground is at its edge than in its middle. */ crest?: number };

const spot = (p: Vec2, r: number): Limb => [p, p, r, r];
const between = (a: Vec2, b: Vec2, t: number): Vec2 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

/** Metres into an island, negative in the air around it. */
function into({ limbs }: Isle, x: number, y: number): number {
  let d = -Infinity;
  for (const [a, b, ra, rb] of limbs) {
    const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    const t = l2 ? clamp(((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / l2, 0, 1) : 0;
    d = Math.max(d, lerp(ra, rb, t) - distToSegment(x, y, a[0], a[1], b[0], b[1]));
  }
  return d + 3.4 * noise2(x / 27, y / 27, 51) + 1.5 * noise2(x / 10, y / 10, 52);
}

/** Outlines of everything for which `depth` is above zero, found on a grid of four metres. */
function outlines(depth: (x: number, y: number) => number, [x0, y0, x1, y1]: [number, number, number, number]): Vec2[][] {
  const STEP = 4;
  const [w, h] = [Math.ceil((x1 - x0) / STEP), Math.ceil((y1 - y0) / STEP)];
  const at = (i: number, j: number) => depth(x0 + i * STEP, y0 + j * STEP);
  /** From one side of a square to the next, the land always to the left. Sides are numbered by their lower left end and their direction. */
  const next = new Map<string, { to: string; p: Vec2 }>();
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => ({ a, b, d: at(a, b) }));
      const cut = (k: number) => {
        const [p, q] = [c[k], c[(k + 1) % 4]];
        const t = p.d / (p.d - q.d);
        return { key: `${Math.min(p.a, q.a)} ${Math.min(p.b, q.b)} ${p.b === q.b ? "x" : "y"}`, p: [x0 + lerp(p.a, q.a, t) * STEP, y0 + lerp(p.b, q.b, t) * STEP] as Vec2 };
      };
      const [outs, ins]: [number[], number[]] = [[], []];
      for (let k = 0; k < 4; k++) if (c[k].d > 0 !== c[(k + 1) % 4].d > 0) (c[k].d > 0 ? outs : ins).push(k);
      outs.forEach((k, n) => {
        const [a, b] = [cut(k), cut(ins[outs.length > 1 && (ins[n] + 4 - k) % 4 !== 1 ? 1 - n : n])];
        next.set(a.key, { to: b.key, p: a.p });
      });
    }
  const rings: Vec2[][] = [];
  while (next.size) {
    const ring: Vec2[] = [];
    for (let key = next.keys().next().value!; next.has(key); ) {
      const { to, p } = next.get(key)!;
      next.delete(key);
      if (!ring.length || Math.hypot(p[0] - ring[ring.length - 1][0], p[1] - ring[ring.length - 1][1]) > 1.6) ring.push(p);
      key = to;
    }
    if (ring.length > 4) rings.push(ring);
  }
  return rings;
}

export function sky(): CourseData {
  const p = new Plan({ id: "nebeske-ostrovy", name: "Nebeské ostrovy", land: "Nad mraky", nowhere: true, theme: "sky", relief: 0.5, origin: [-24.5, 51.2] });
  const isles: Isle[] = [];

  // 1: one large island, to get used to the view.
  const h1 = p.hole(4, [[-330, -380], [-165, -425], [-5, -372]], { width: 19, bunkers: [[192, 24, 9, 5], [-3, -21, 7, 4.2]] });
  isles.push({ hole: 1, z: [12, 14], limbs: [[[-338, -378], [-165, -425], 44, 62], [[-165, -425], [-2, -370], 62, 42], spot([-292, -452], 40)] });

  // 2: around a bay. The more of it a drive dares to cut, the shorter the second stroke.
  const h2 = p.hole(4, [[80, -395], [255, -405], [338, -262]], { width: 15, fairway: [[92, 212], [-58, -20]], bunkers: [[186, -24, 9, 4.8], [-4, 20, 6.5, 4]] });
  isles.push({ hole: 2, z: [17, 21], limbs: [[[76, -395], [170, -402], 17, 27], [[170, -402], [255, -402], 27, 38], [[255, -402], [338, -262], 38, 29]] });

  // 3: down to a small island far below.
  const h3 = p.hole(3, [[404, -222], [470, -78]], { green: [14, 12], fairway: [], bunkers: [] });
  isles.push({ hole: 3, z: 27, limbs: [[[400, -228], [408, -212], 16, 15]] }, { hole: 3, z: 14, limbs: [spot([493, -170], 12.5)] }, { hole: 3, z: 2, limbs: [[[470, -82], [474, -66], 25, 23]] });

  // 4: the fairway bends away to the right. Straight over the gap floats a cloud that throws a long drive on towards the green.
  const h4 = p.hole(4, [[452, 14], [440, 186], [292, 250]], { width: 15, fairway: [[72, 200], [-46, -18]], green: [15, 12], bunkers: [[176, -23, 8, 4.6]] });
  isles.push({ hole: 4, z: [9, 12], limbs: [[[453, 8], [446, 100], 17, 26], [[446, 100], [436, 190], 26, 35], spot([408, 205], 26)] }, { hole: 4, z: 11, limbs: [[[322, 238], [288, 252], 24, 29]] });

  // 5: three islands. The long way leads over the one in the middle, the short one over a cloud beside it.
  const h5 = p.hole(5, [[226, 334], [76, 404], [-94, 396], [-214, 316]], { width: 16, fairway: [[70, 196], [258, 352], [-76, -20]], green: [15, 12], bunkers: [[168, -24, 8, 4.5], [-34, -21, 8, 4.4]] });
  isles.push(
    { hole: 5, z: 13, limbs: [[[232, 331], [150, 372], 17, 26], [[150, 372], [56, 405], 26, 32]] },
    { hole: 5, z: 15, limbs: [[[-33, 405], [-92, 396], 27, 27]] },
    { hole: 5, z: 13, limbs: [[[-172, 346], [-218, 314], 30, 29]] },
  );

  // 6: a cloud in front of the green gives a stroke that is too short another chance.
  const h6 = p.hole(3, [[-292, 292], [-420, 186]], { green: [15, 12], fairway: [], bunkers: [[-2, 20, 6, 3.8]] });
  isles.push({ hole: 6, z: 23, limbs: [[[-286, 296], [-297, 288], 16, 15]] }, { hole: 6, z: 20, limbs: [spot([-322, 203], 12)] }, { hole: 6, z: 17, limbs: [[[-416, 189], [-427, 180], 25, 26]] });

  // 7: an island with a hole in it. Both ways around it are open.
  const h7 = p.hole(4, [[-470, 106], [-464, -52], [-412, -178]], { width: 13, fairway: [[92, 196]], green: [15, 12.5], bunkers: [[-5, 21, 7, 4.2]] });
  const eye: Vec2 = [-503, -48];
  isles.push({ hole: 7, z: 19, limbs: [[[-470, 110], [-475, 90], 15, 15]] }, { hole: 7, z: 20, limbs: [spot(eye, 60), [[-474, -60], [-456, -102], 32, 19]] }, { hole: 7, z: 22, limbs: [[[-418, -166], [-409, -184], 26, 27]] });
  p.area("fairway", p.blob([-541, -52], 27, 12, 1.5, 0.08));

  // 8: along a ridge that is hardly wider than its fairway. Everything rolls down to its sides.
  const h8 = p.hole(4, [[-338, -252], [-182, -268], [-18, -230]], { width: 10.5, fairway: [[64, 214], [-64, -19]], green: [14, 11.5], bunkers: [] });
  isles.push({ hole: 8, z: [25, 32], crest: 1.5, limbs: [[[-342, -252], [-240, -262], 17, 15], [[-240, -262], [-176, -267], 15, 21], [[-176, -267], [-90, -246], 21, 14], [[-90, -246], [-34, -234], 14, 24], spot([-16, -229], 26)] });

  // 9: up to the highest of them, where the water of a spring falls behind the green and on into the clouds.
  const h9 = p.hole(4, [[52, -212], [112, -58], [26, 76]], { width: 15, fairway: [[88, 196], [-38, -18]], green: [14, 12], bunkers: [[172, -23, 8, 4.6], [-6, 20, 6.5, 4]] });
  isles.push({ hole: 9, z: 37, limbs: [[[49, -219], [55, -205], 16, 15]] }, { hole: 9, z: 42, limbs: [[[88, -124], [113, -56], 25, 34], [[113, -56], [102, -16], 34, 24]] });
  /** Metres behind the pin and to its left, seen from the fairway. */
  const behind = (f: number, s: number): Vec2 => [h9.end[0] + Math.cos(h9.yaw(-1)) * f - Math.sin(h9.yaw(-1)) * s, h9.end[1] + Math.sin(h9.yaw(-1)) * f + Math.cos(h9.yaw(-1)) * s];
  isles.push({ hole: 9, z: 52, limbs: [[behind(-26, 0), behind(4, 0), 25, 31], [behind(20, 2), behind(24, 4), 27, 24], spot(behind(13, 17), 23)] });

  const box: [number, number, number, number] = [-700, -620, 640, 560];
  const eyeHole = (x: number, y: number) => 15.5 + 1.6 * noise2(x / 9, y / 9, 53) - Math.hypot(x - eye[0], y - eye[1]);
  const rings = outlines((x, y) => Math.max(...isles.map((i) => into(i, x, y))), box).filter((r) => Math.abs(ringArea(flat(r))) > 120);
  if (rings.length !== isles.length) throw new Error(`${isles.length} islands have become ${rings.length}`);
  const far = 2600;
  p.area("water", [[-far, -far], [far, -far], [far, far], [-far, far]], ...rings).z = CLOUDS;
  p.area("water", outlines(eyeHole, [eye[0] - 24, eye[1] - 24, eye[0] + 24, eye[1] + 24])[0]).z = CLOUDS;

  // The spring: a pool at the foot of the crag, from there over the edge.
  p.area("water", [[17.6, -9], [17.4, 0], [17.2, 9], [16.4, 17], [15.6, 25], [14.2, 33], [17.6, 34.6], [20, 26], [21.2, 17], [21.6, 9], [21.8, 0], [21.4, -9]].map(([f, s]) => behind(f, s)));
  // It runs out to the left, where it can be seen from the fairway.
  const LEFT = 0.35;
  const run = (d: number): Vec2 => behind(16.1 - Math.sin(LEFT) * d, 32.6 + Math.cos(LEFT) * d);
  let rim = 0;
  while (into(isles[isles.length - 1], ...run(rim)) > 0) rim += 0.25;
  p.mark("spill", run(0), h9.yaw(-1) + Math.PI / 2 + LEFT, rim + 0.8, 5, 0.5, { force: true });
  p.mark("crag", behind(27, 1), h9.yaw(-1) - Math.PI / 2, 28, 10, 18, { force: true });

  /** Hanging bridges, each from well inside of one island to well inside of the other. */
  const bridge = (...way: Vec2[]) => p.path(way);
  const over = (a: Vec2, b: Vec2, ra: number, rb: number) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    bridge(between(a, b, ra / l), between(a, b, 1 - rb / l));
  };
  over([12, -350], [72, -384], 8, 4);
  over([344, -240], [398, -226], 2, 8);
  over([408, -216], [493, -170], 7, 1);
  over([493, -170], [480, -88], 1, 10);
  over([478, -56], [456, 6], 4, 6);
  over([408, 222], [322, 262], 8, 14);
  over([272, 268], [236, 326], 4, 6);
  over([50, 424], [-38, 424], 8, 10);
  over([-94, 414], [-182, 352], 6, 2);
  over([-232, 300], [-288, 292], 4, 4);
  over([-296, 284], [-322, 203], 3, 2);
  over([-322, 203], [-408, 198], 2, 8);
  over([-436, 172], [-470, 104], 6, 3);
  over([-479, 92], [-514, -8], 2, 2);
  over([-452, -100], [-428, -160], 5, 10);
  over([-402, -196], [-344, -246], 4, 5);
  over([2, -222], [46, -212], 6, 5);
  over([56, -204], [84, -130], 3, 8);
  over([90, -8], [46, 54], 6, 12);

  /** Clouds that carry a ball. */
  const puff = (at: Vec2, l: number, w: number, turn: number, z: number) => void p.mark("puff", at, turn, l, w, 7, { z });
  const along = (a: Vec2, b: Vec2, d: number): Vec2 => between(a, b, d / Math.hypot(b[0] - a[0], b[1] - a[1]));
  const way = (a: Vec2, b: Vec2) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  puff(along(h4.tee, h4.end, 205), 30, 20, way(h4.tee, h4.end), 3);
  puff([-106, 347], 30, 19, way([60, 405], h5.end), 7);
  puff(along(h6.tee, h6.end, 112), 26, 20, way(h6.tee, h6.end), 9);
  void h1, void h2, void h3, void h7, void h8;

  const shores = rings.map(flat);
  /** Metres from the edge of the land, whichever island it is. */
  const inland = (q: Vec2) => Math.max(...shores.map((r) => (inRing(...q, r) ? distToPath(...q, r, true) : -1)));
  for (let i = 0, put = 0; i < 1200 && put < 30; i++) {
    const q: Vec2 = [p.between(-560, 540), p.between(-500, 460)];
    const d = inland(q);
    if (d < 4 || p.off(q) < 20) continue;
    const s = p.between(0.6, 1.1);
    if (p.mark("rock", q, p.between(0, 6.28), 6 * s, 4.8 * s, p.between(3, 6) * s, { gap: 12, clear: 3 })) put++;
  }
  for (let i = 0; i < 2600; i++) {
    const q: Vec2 = [p.between(-600, 560), p.between(-520, 480)];
    const d = inland(q);
    if (d < 4.5 || p.off(q) < 18.5 || p.rand() > 0.5) continue;
    if (p.areas.some((a) => a.z === undefined && inRing(...q, a.r[0]))) continue;
    p.tree(q, p.rand() < 0.45 ? 1 : p.rand() < 0.5 ? 2 : 0, p.between(0.62, 1));
  }

  const ways = new Map<number, { h: Hole; total: number }>(p.holes.map((h) => [h.n, { h, total: lineLength(h.way) }]));
  const levelOn = (i: Isle, x: number, y: number): number => {
    const { h, total } = ways.get(i.hole)!;
    const z = typeof i.z === "number" ? i.z : lerp(i.z[0], i.z[1], smoothstep(projectOnLine([x, y], h.way) / total));
    return i.crest ? z - i.crest * smoothstep(distToPath(x, y, h.way.flat(), false) / 16) : z;
  };
  // Between two islands the height changes in the middle of the gap, so that both are level up to their edges.
  return p.finish((x, y) => {
    let [best, near] = [isles[0], -Infinity];
    for (const i of isles) {
      const d = into(i, x, y);
      if (d > near) [best, near] = [i, d];
    }
    return levelOn(best, x, y);
  });
}

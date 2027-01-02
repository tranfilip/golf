/** Sopka: an island with a single mountain. The holes wind up around it from a black beach to the rim of the crater, the last one falls back to the sea. */
import type { CourseData } from "../../src/game/course/types.ts";
import { clamp, distToPath, inArea, inRing, lerp, lineLength, noise2, projectOnLine, smoothstep, type Vec2 } from "../../src/game/geom.ts";
import { around, flat, Plan, polar, RAD, turnTo, type Hole } from "./kit.ts";

/** Metres from the middle of the crater to its rim and to the foot of the mountain, and height of the rim. */
const RIM = 66;
const FOOT = 310;
const HIGH = 66;
/** The bottom of the crater lies so much lower, the lava in it is this wide. */
const BOWL = 15;
const LAKE = 29;

/** Every corner of the coast, counterclockwise from the east. */
const COAST: Vec2[] = [
  [520, -120], [512, 60], [480, 240], [400, 390], [250, 492], [40, 515], [-140, 468], [-330, 402], [-492, 290], [-570, 120], [-578, -60], [-528, -200],
  [-452, -300], [-490, -385], [-540, -480], [-522, -566], [-462, -580], [-409, -526], [-333, -440], [-262, -362], [-200, -338], [-100, -362], [20, -402],
  [150, -388], [290, -350], [400, -276], [482, -205],
];

/** Heights along the line of a hole, as shares of its length and metres. Between them and next to them the ground follows. */
const HEIGHTS: Record<number, [number, number][]> = {
  1: [[0, 7], [0.4, 4.6], [1, 9]],
  2: [[0, 11], [0.5, 9.5], [1, 17]],
  3: [[0, 21], [0.3, 16], [0.7, 15], [1, 18]],
  4: [[0, 23], [0.5, 20], [1, 26]],
  5: [[0, 31], [0.3, 25], [0.75, 25], [1, 29]],
  // Two steps lead up to the shoulder of the mountain.
  6: [[0, 31], [0.33, 30], [0.43, 36], [0.64, 36], [0.74, 42], [1, 43]],
  7: [[0, 45], [0.5, 43], [0.78, 47], [1, 53]],
  // A shelf halfway down stops the ball, then it falls once more.
  9: [[0, 65], [0.1, 61], [0.5, 33], [0.68, 29], [0.9, 9], [1, 6]],
};
const heightOn = (steps: [number, number][], t: number): number => {
  const i = Math.max(1, steps.findIndex(([at]) => at >= t));
  const [[a, za], [b, zb]] = [steps[i - 1], steps[i]];
  return lerp(za, zb, smoothstep((t - a) / (b - a)) * 0.4 + clamp((t - a) / (b - a), 0, 1) * 0.6);
};

export function volcano(): CourseData {
  const p = new Plan({ id: "sopka", name: "Sopka", land: "Sopečný ostrov", nowhere: true, theme: "volcano", relief: 0.9, origin: [-29.5, 38.6] });
  const coast = round(COAST);
  p.sea(coast);
  /** Stream of lava through the given places. It narrows towards both ends. */
  const stream = (way: Vec2[], half: number) => {
    const edge = (side: number) => way.map((q, i): Vec2 => {
      const [a, b] = [way[Math.max(0, i - 1)], way[Math.min(way.length - 1, i + 1)]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const w = half * (i === 0 || i === way.length - 1 ? 0.6 : 1) * (1 + 0.16 * noise2(i * 0.9 + side * 20, 0.5, 11));
      return [q[0] - ((b[1] - a[1]) / l) * w * side, q[1] + ((b[0] - a[0]) / l) * w * side];
    });
    p.area("water", [...edge(1), ...edge(-1).reverse()]);
  };

  // 1: along a black beach, straight towards the mountain.
  const h1 = p.hole(4, [[-440, -492], [-325, -369], [-221, -246]], { width: 18, bunkers: [[-4, 21, 7, 4.2], [205, 26, 8, 4.5]] });
  const side = (d: number, s: number) => h1.at(d, s);
  p.area("sand", [...[6, 50, 100, 150, 200, 240].map((d) => side(d, -23 - 2.5 * Math.sin(d / 23))), ...[250, 200, 150, 100, 50, 0].map((d) => side(d, -52))]);

  // 2: around a wood that has burnt down, the sea on the other side.
  const h2 = p.hole(4, [[-140, -260], [60, -305], [205, -245]], { width: 17, bunkers: [[176, -25, 9, 5], [226, 25, 8, 5], [-5, -20, 7, 4.2]] });
  p.area("forest", p.blob(h2.at(190, 62), 52, 27, h2.yaw(190), 0.16));
  for (let i = 0; i < 46; i++) p.tree(h2.at(190 + p.between(-50, 50), 62 + p.between(-25, 25)), p.rand() < 0.7 ? 0 : 1);

  // 3: over a river of lava. In front of it there is room to wait, and a bridge next to that.
  const h3 = p.hole(3, [[262, -215], [350, -85]], { green: [16, 13], fairway: [[28, 56], [-54, -20]], width: 24, bunkers: [[-6, 21, 6.5, 4]] });
  stream([h3.at(77, 88), h3.at(74, 55), h3.at(80, 24), h3.at(78, 0), h3.at(75, -24), h3.at(81, -50), h3.at(78, -74)], 11.5);
  stream([h3.at(80, 152), h3.at(84, 130), h3.at(78, 104)], 8);
  stream([h3.at(80, -90), h3.at(74, -108), h3.at(78, -124)], 8.5);
  p.path([h3.at(6, -13), h3.at(44, -27), h3.at(112, -27), h3.at(150, -19)]);

  // 4: the way bends around a pool of lava. Straight over it, hot air carries a long ball as far as the green.
  const h4 = p.hole(4, [[395, -40], [405, 105], [335, 205]], { width: 15, fairway: [[62, -20]], green: [17, 14], bunkers: [[-26, 20, 6.5, 4], [-3, -22, 7, 4.2]] });
  p.area("water", p.blob([335, 128], 23, 14, 1.2, 0.1));

  // 5: around a lake of lava. A tongue of land reaches out into it, from there the green is one stroke away.
  const h5 = p.hole(5, [[290, 270], [140, 395], [-10, 400], [-85, 300]], { width: 17, green: [16, 13], bunkers: [[150, -27, 8, 4.5], [330, -26, 8, 4.6], [-2, 21, 7, 4.2]] });
  const tongue = (a: number) => Math.exp(-(((Math.cos(a) * 100 - 20) / 23) ** 4)) * (Math.sin(a) > 0 ? 1 : 0);
  const lake = Array.from({ length: 72 }, (_, i): Vec2 => {
    const a = (i / 72) * Math.PI * 2;
    return [75 + Math.cos(a) * 100, 308 + Math.sin(a) * (50 - 40 * tongue(a)) + 3 * noise2(Math.cos(a) * 3, Math.sin(a) * 3, 5)];
  });
  p.area("water", lake);
  p.area("fairway", p.blob([95, 342], 16, 16, 0, 0.05));

  // 6: up two steps to the shoulder of the mountain.
  const h6 = p.hole(4, [[-155, 315], [-320, 235], [-405, 60]], { width: 18, fairway: [[72, 122], [166, 240], [284, -20]], bunkers: [[178, -27, 8, 5], [-34, 21, 8, 4.4], [-4, -21, 7, 4.2]] });
  void h6;

  // 7: through a gorge. Its walls throw the ball back, the one in the bend right to the green.
  const h7 = p.hole(4, [[-400, -10], [-235, 15], [-115, 110]], { width: 9.5, fairway: [[58, -19]], green: [15, 12], bunkers: [[-3, 20, 6.5, 4]] });
  /** Columns of basalt stand side by side from `from` to `to` metres after the tee. */
  const gorge = { from: 66, to: 236 };
  for (const s of [1, -1]) {
    const out = 17.2;
    let last: Vec2 | null = null;
    for (let d = gorge.from; d <= gorge.to; d += 1) {
      const q = h7.at(d, s * out);
      if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 13) continue;
      last = q;
      if (!p.mark("basalt", q, h7.yaw(d), 14.5, 6, p.between(8.5, 12.5), { gap: -9, clear: 0.6 })) throw new Error(`no room for the wall of the gorge at ${q}`);
    }
  }

  // 8: over the crater to the other side of its rim. The long way leads around it.
  const [north, south] = [polar(82, 100), polar(82, -80)];
  p.hole(3, [north, south], { green: [15, 12], fairway: [], bunkers: [[-2, 20, 6, 3.8]] });
  p.area("water", around([0, 0], (a) => LAKE * (1 + 0.07 * Math.sin(3 * a + 1)), 40));
  const arc = (r: number, from: number, to: number) => Array.from({ length: 15 }, (_, i) => polar(r, lerp(from, to, i / 14)));
  p.area("fairway", [...arc(91, 72, -54), ...arc(75, -54, 72)]);

  // 9: down the whole mountain to the sea.
  const h9 = p.hole(4, [[-75, -80], [-250, -160], [-385, -275]], { width: 21, fairway: [[120, 262], [-52, -20]], green: [17, 14], bunkers: [[214, 29, 9, 5], [-5, 22, 7, 4.2]] });

  /** Hot air rises here. The mouths stand where a ball flies over them that takes the bold line. */
  const vent = (h: Hole, at: Vec2) => {
    if (!p.mark("vent", at, p.between(0, 6), 3.4, 3.4, 1.5, { gap: 3, clear: 3 })) throw new Error(`no room for a vent at ${at} on hole ${h.n}`);
  };
  for (const d of [84, 110, 136]) vent(h4, toward(h4.tee, h4.end, d));
  for (const at of [[228, 291], [-43, 310]] as Vec2[]) vent(h5, at);
  for (const a of [[46, 96], [47, -84]] as const) vent(p.holes[7], polar(a[0], a[1]));

  // Palms grow along the coast, above them only what the last eruption has left.
  const inland = (x: number, y: number) => distToPath(x, y, flat(coast), true) * (inRing(x, y, flat(coast)) ? 1 : -1);
  for (let i = 0; i < 1500; i++) {
    const q: Vec2 = [p.between(-540, 520), p.between(-580, 515)];
    const d = inland(...q);
    if (d < 9 || d > 62 || noise2(q[0] / 40, q[1] / 40, 8) < -0.05 || p.areas.some((a) => a.k !== "water" && a.k !== "forest" && inArea(...q, a.r))) continue;
    if (p.off(q) > 21) p.tree(q, 1, p.between(0.8, 1.25));
  }
  // Blocks that the mountain has thrown out.
  for (let i = 0, put = 0; i < 900 && put < 64; i++) {
    const q: Vec2 = [p.between(-520, 500), p.between(-560, 490)];
    if (inland(...q) < 16 || p.off(q) < 27 || Math.hypot(...q) < 120) continue;
    const s = p.between(0.7, 1.5);
    if (p.mark("basalt", q, p.between(0, 6.28), 9 * s, 7 * s, p.between(3.5, 9) * s, { gap: 9, clear: 4 })) put++;
  }
  // A few stand right next to the steps of the sixth and above the last green.
  for (const q of [h6.at(141, 32), h6.at(152, -31), h6.at(262, 31), h6.at(268, -32), h9.at(-60, 36), h9.at(-72, -37)]) p.mark("basalt", q, p.between(0, 6.28), 11, 8, p.between(6, 9), { clear: 1.6 });

  const lines = p.holes.map((h) => ({ n: h.n, way: h.way, total: lineLength(h.way) })).filter((h) => HEIGHTS[h.n]);
  const shore = flat(coast);
  const height = (x: number, y: number) => {
    const d = distToPath(x, y, shore, true) * (inRing(x, y, shore) ? 1 : -1);
    const wild = 2.2 * noise2(x / 75, y / 75, 3) * smoothstep(d / 120);
    const low = 0.9 + 6 * smoothstep(d / 90) + 7 * smoothstep((d - 50) / 190) + wild;
    const r = Math.hypot(x, y);
    const a = Math.atan2(y, x);
    const k = clamp((r + 9 * noise2(Math.cos(a) * 2.2, Math.sin(a) * 2.2, 4) * smoothstep((r - RIM) / 60) - RIM) / (FOOT - RIM), 0, 1);
    let z = low + (HIGH - low) * (1 - k) ** 1.75;
    // Two horns are left of the old summit, one above the way around the crater and one in the west.
    const horn = (at: number, wide: number, tall: number, top: number) => tall * Math.exp(-((turnTo(at * RAD, a) / (wide * RAD)) ** 2)) * smoothstep((r - 90) / (top - 90)) * (1 - smoothstep((r - top) / 100));
    z += horn(28, 36, 50, 150) + horn(178, 17, 10, 124);
    if (r < RIM) z -= BOWL * smoothstep((RIM - r) / 32);
    // Along the holes the mountain is as steep as the holes want it.
    let [sum, all, most] = [0, 0, 0];
    for (const h of lines) {
      const near = distToPath(x, y, h.way.flat(), false);
      // The shoulder of the gorge is a broad one.
      const share = 1 - smoothstep((near - 24) / (h.n === 7 ? 104 : 62));
      if (share <= 0) continue;
      let up = heightOn(HEIGHTS[h.n], clamp(projectOnLine([x, y], h.way) / h.total, 0, 1));
      // The gorge is cut into the shoulder.
      if (h.n === 7) {
        const at = projectOnLine([x, y], h.way);
        up += 5.5 * smoothstep((near - 12) / 12) * smoothstep((at - gorge.from + 14) / 22) * (1 - smoothstep((at - gorge.to) / 20));
      }
      const w = share ** 3;
      [sum, all, most] = [sum + up * w, all + w, Math.max(most, share)];
    }
    // The rim belongs to the crater alone.
    const free = smoothstep((r - 88) / 22);
    const level = all ? lerp(z, sum / all, most * free) : z;
    // No slope down to the sea is too steep to stand on.
    return d > 0 ? Math.min(level, 2.5 + 0.44 * d) : level;
  };
  return p.finish(height, { x: 0, y: 0, foot: FOOT, rim: RIM, z: HIGH });
}

const toward = (a: Vec2, b: Vec2, d: number): Vec2 => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [a[0] + ((b[0] - a[0]) / l) * d, a[1] + ((b[1] - a[1]) / l) * d];
};
/** Cuts the corners of a ring twice. */
function round(ring: Vec2[], times = 2): Vec2[] {
  const cut = ring.flatMap((a, i): Vec2[] => {
    const b = ring[(i + 1) % ring.length];
    return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]];
  });
  return times > 1 ? round(cut, times - 1) : cut;
}

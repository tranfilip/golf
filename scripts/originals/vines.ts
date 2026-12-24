/** Vinice: holes run down two slopes of a valley between rows of vine. The ground is firm, so the ball goes on rolling until it gets to a terrace. */
import type { CourseData } from "../../src/game/course/types.ts";
import { dist, noise2, type Vec2 } from "../../src/game/geom.ts";
import { Plan, type Hole } from "./kit.ts";

/** Distance of the greens from the bottom of the valley. */
const FOOT = 74;

export function vines(): CourseData {
  const p = new Plan({ id: "vinice", name: "Vinice", land: "Jižní Morava", theme: "vines", relief: 1.2, origin: [16.68, 48.83] });
  // One column for each hole, the northern slope is played to the south and the southern one to the north.
  const down = (x: number, side: 1 | -1, ...bends: [dx: number, y: number][]): Vec2[] => bends.map(([dx, y]) => [x + dx, side * y]);
  const plan: [3 | 4 | 5, Vec2[]][] = [
    [4, down(-290, 1, [-16, 392], [16, 210], [-4, FOOT])],
    [3, down(-195, -1, [8, 222], [-6, FOOT])],
    [4, down(-148, 1, [18, 405], [-14, 220], [8, FOOT])],
    [4, down(-55, -1, [-14, 388], [12, 205], [-8, FOOT])],
    [5, down(12, 1, [-24, 486], [26, 330], [-16, 190], [10, FOOT])],
    [3, down(165, 1, [-10, 236], [6, FOOT])],
    [4, down(95, -1, [16, 396], [-16, 215], [6, FOOT])],
    [4, down(300, 1, [14, 402], [-18, 224], [0, FOOT])],
    [4, down(245, -1, [-16, 398], [14, 210], [-6, FOOT])],
  ];
  for (const [par, line] of plan) {
    const side = p.coin();
    p.hole(par, line, { width: 17, bunkers: par === 3 ? [[-4, side * 20, 6.5, 4]] : [[-4, side * 20.5, 7, 4]] });
  }
  // A lane along the bottom of the valley with cellars on both sides of it.
  p.path(Array.from({ length: 40 }, (_, i): Vec2 => [-430 + i * 22, 5 * Math.sin(i * 0.5)]), 4, "road");
  for (const h of p.holes) {
    const back = h.yaw(-1);
    for (const [f, s] of [[24, 13], [25, 4], [26, -5], [25, -14]]) {
      const at: Vec2 = [h.end[0] + Math.cos(back) * f - Math.sin(back) * s, h.end[1] + Math.sin(back) * f + Math.cos(back) * s];
      if (p.rand() < 0.8) p.mark("cellar", at, back + Math.PI, 6.4, 5.4, 3.6, { gap: 2.4 });
    }
  }
  const row = (h: Hole, from: number, to: number, s: number) => {
    const [a, b] = [h.at(from, s), h.at(to, s)];
    const l = dist(a, b);
    if (l < 20) return;
    p.mark("vines", [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], Math.atan2(b[1] - a[1], b[0] - a[0]), l, 0.9, 1.75, { gap: 1.9 });
  };
  for (const h of p.holes) {
    const bends = h.par === 3 ? [16, h.total - 30] : h.par === 4 ? [22, h.total * 0.36, h.total * 0.7, h.total - 34] : [22, h.total * 0.25, h.total * 0.5, h.total * 0.74, h.total - 34];
    for (let i = 1; i < bends.length; i++) for (const k of [1, -1]) for (let r = 0; r < 5; r++) row(h, bends[i - 1] + 2.5, bends[i] - 2.5, k * (31 + r * 4.3));
  }
  /** Terraces: steep and flat stretches take turns. */
  const slope = (x: number, y: number) => {
    const from = Math.abs(y) - FOOT - 16;
    if (from < 0) return 0;
    const wave = 118;
    const at = from + 14 * noise2(x / 170, y > 0 ? 3 : 9, 4);
    const high = 0.158 * at + ((0.105 * wave) / (2 * Math.PI)) * (1 - Math.cos((at / wave) * 2 * Math.PI));
    // Rolls off towards the ridge.
    const top = 62;
    return high < top - 14 ? Math.max(0, high) : top - 14 * Math.exp(-(high - top + 14) / 14);
  };
  return p.finish(slope);
}

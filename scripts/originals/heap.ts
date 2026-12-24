/** Halda: all tees stand on the windy top of a green heap, all greens lie further down or at its foot. Towers of old mines look on. */
import type { CourseData } from "../../src/game/course/types.ts";
import { noise2, smoothstep, type Vec2 } from "../../src/game/geom.ts";
import { Plan, polar, RAD } from "./kit.ts";

/** Metres from the middle to the tees and height of the plateau they stand on. */
const TEES = 50;
const HIGH = 46;

export function heap(): CourseData {
  const p = new Plan({ id: "halda", name: "Halda", land: "Ostravsko", theme: "heap", relief: 1.6, origin: [18.28, 49.83] });
  // Like the spokes of a wheel: distance from the middle and degrees off the spoke.
  const plan: [3 | 4 | 5, [r: number, off: number][]][] = [
    [4, [[TEES, 0], [235, 5], [372, -2]]],
    [3, [[TEES, 0], [203, 0]]],
    [5, [[TEES, 0], [215, 7], [345, 14], [470, 31]]],
    [4, [[TEES, 0], [225, -6], [385, 0]]],
    [3, [[TEES, 0], [206, 2]]],
    [4, [[TEES, 0], [240, 6], [364, -3]]],
    [4, [[TEES, 0], [230, -5], [396, 3]]],
    [3, [[TEES, 0], [200, -1]]],
    [5, [[TEES, 0], [215, 7], [350, 15], [478, 31]]],
  ];
  for (const [i, [par, way]] of plan.entries()) {
    const spoke = 90 - i * 40;
    const side = p.coin();
    p.hole(par, way.map(([r, off]): Vec2 => polar(r, spoke + off)), {
      width: 18,
      bunkers: par === 3 ? [[-4, side * 21, 7, 4.2], [-20, -side * 17, 5.5, 3.8]] : [[-5, side * 21, 7, 4.2], [232, -side * 25, 8, 4.6]],
      fairway: par === 3 ? [[-46, -21]] : undefined,
    });
  }
  // Mines around the foot of the heap, too far away for any ball.
  for (const [r, a, turn] of [[420, 52, 200], [455, -112, 60], [430, 168, -20], [560, 118, 300]] as const) {
    const at = polar(r, a);
    if (!p.mark("headframe", at, turn * RAD, 24, 13, 34, { clear: 20 })) throw new Error(`no room for a headframe at ${at}`);
    // Halls of brick next to each of them.
    for (const [f, s, l, w, h] of [[-27, 6, 20, 12, 8], [8, -30, 26, 11, 6.5]]) {
      const [c, n] = [Math.cos(turn * RAD), Math.sin(turn * RAD)];
      const q = (u: number, v: number): Vec2 => [at[0] + c * (f + u) - n * (s + v), at[1] + n * (f + u) + c * (s + v)];
      p.buildings.push({ r: [q(-l / 2, -w / 2), q(l / 2, -w / 2), q(l / 2, w / 2), q(-l / 2, w / 2)].flat().map((v) => Math.round(v * 10) / 10), h });
    }
  }
  /** Two slopes with a berm between them, as heaps are tipped. */
  const height = (x: number, y: number) => {
    const r = Math.hypot(x, y) + 7 * noise2(x / 120, y / 120, 3);
    return HIGH - 22 * smoothstep((r - 58) / 128) - 24 * smoothstep((r - 214) / 118) + 1.1 * noise2(x / 60, y / 60, 4);
  };
  return p.finish(height);
}

/** Rybníky: nearly every green is an island in a pond, wooden footbridges lead there. Oaks and anglers stand on the dams. */
import type { CourseData } from "../../src/game/course/types.ts";
import { distToPath, inArea, resample, type Vec2 } from "../../src/game/geom.ts";
import { around, flat, Plan, RAD, route } from "./kit.ts";

export function ponds(): CourseData {
  const p = new Plan({ id: "rybniky", name: "Rybníky", land: "Jižní Čechy", theme: "ponds", relief: 2.2, origin: [14.78, 49.05] });
  const pars = [4, 3, 4, 5, 4, 3, 4, 3, 5] as const;
  const lines = route({ holes: [[4, 306], [3, 126], [4, 322], [5, 438], [4, 296], [3, 138], [4, 318], [3, 118], [5, 446]], gap: 128, bend: 34, seed: 5 });
  /** The two holes that end on dry land. */
  const dry = new Set([4, 7]);
  const banks: Vec2[][] = [];
  for (const [i, line] of lines.entries()) {
    const n = i + 1;
    const par = pars[i];
    const side = p.coin();
    const h = p.hole(par, line, {
      green: dry.has(n) ? undefined : [p.between(15, 17.5), p.between(12.5, 14)],
      fairway: dry.has(n) ? undefined : par === 3 ? [[24, 58]] : [[78, -58]],
      bunkers: dry.has(n) ? [[-5, side * 21, 7, 4.2], [208, -side * 23, 7, 4.2]] : par === 3 ? [] : [[205, side * 23, 7, 4.2]],
    });
    if (!dry.has(n)) banks.push(p.island(h, side * p.between(78, 128), p.between(19, 23)));
    if (par === 3) continue;
    // Another pond beside the fairway, long and narrow behind its dam.
    const [d, s] = [dry.has(n) ? h.total * 0.72 : 150, -side * p.between(50, 56)];
    const c = h.at(d, s);
    const a = h.yaw(d);
    const pond = around(c, (t) => {
      const [u, v] = [Math.cos(t - a) / p.between(46, 50), Math.sin(t - a) / p.between(20, 22)];
      return 1 / Math.hypot(u, v);
    }, 34);
    const ring = flat(pond);
    const clear = p.areas.every((x) => x.r.every((r) => resample(r, 3, true).every((q) => !inArea(...q, [ring]) && distToPath(...q, ring, true) > 7))) &&
      p.lines.every((l) => resample(l.p, 3, false).every((q) => !inArea(...q, [ring]) && distToPath(...q, ring, true) > 6));
    if (!clear || pond.some((q) => p.off(q) < 26)) continue;
    p.area("water", pond);
    banks.push(pond);
    // Old oaks in a row on the dam.
    for (let f = -44; f <= 44; f += 11) p.tree(h.at(d + f, s - side * 27), 1, p.between(1.15, 1.5));
  }
  // Somebody sits on every other bank and waits for a carp.
  for (const bank of banks) {
    let sat = 0;
    const from = Math.floor(p.rand() * bank.length);
    for (let i = 0; i < bank.length && sat < 3; i++) {
      const k = (from + i * 7) % bank.length;
      const [a, b, c] = [bank[(k + bank.length - 1) % bank.length], bank[k], bank[(k + 1) % bank.length]];
      const mid = bank.reduce((s, q): Vec2 => [s[0] + q[0] / bank.length, s[1] + q[1] / bank.length], [0, 0]);
      let turn = Math.atan2(c[1] - a[1], c[0] - a[0]) + 90 * RAD;
      if (Math.cos(turn) * (mid[0] - b[0]) + Math.sin(turn) * (mid[1] - b[1]) < 0) turn += Math.PI;
      const at: Vec2 = [b[0] - Math.cos(turn) * 1.5, b[1] - Math.sin(turn) * 1.5];
      // Out of the way of the ball, and his rod may well reach over the water.
      if (p.off(at) < 24 || p.off(at) > 70 || p.areas.some((x) => x.k !== "water" && distToPath(...at, x.r[0], true) < 5) || p.lines.some((l) => distToPath(...at, l.p, false) < 6)) continue;
      if (p.landmarks.some((m) => Math.hypot(m.x - at[0], m.y - at[1]) < 16)) continue;
      if (p.mark("angler", at, turn, 1.3, 1, 1.5, { force: true })) sat++;
    }
  }
  return p.finish();
}

/** Krkonoše v zimě: deep snow, frozen ponds that the ball slides over and icy greens. */
import type { CourseData } from "../../src/game/course/types.ts";
import { distToPath, inArea, noise2, resample, type Vec2 } from "../../src/game/geom.ts";
import { around, flat, Hole, Plan, route } from "./kit.ts";

export function winter(): CourseData {
  const p = new Plan({ id: "krkonose-v-zime", name: "Krkonoše v zimě", land: "Krkonoše", theme: "winter", relief: 5, origin: [15.74, 50.73] });
  const pars = [4, 4, 3, 5, 4, 3, 4, 3, 5] as const;
  const lines = route({ holes: [[4, 312], [4, 326], [3, 134], [5, 440], [4, 318], [3, 148], [4, 306], [3, 128], [5, 432]], gap: 112, bend: 40, seed: 77 });
  /** Sheet of ice across the way or beside it: metres from the tee, to the left, along and across. */
  const ice: Record<number, [d: number, s: number, along: number, across: number][]> = {
    1: [[-52, 0, 17, 40]], 2: [[120, 34, 34, 15]], 3: [[-46, 6, 24, 34]], 4: [[262, 0, 22, 42], [-70, -40, 28, 13]],
    5: [[-50, -8, 15, 36]], 6: [[72, 0, 30, 36]], 7: [[170, -36, 38, 15]], 8: [[-44, 0, 21, 38]], 9: [[150, 38, 34, 14], [-62, 0, 20, 40]],
  };
  for (const [i, line] of lines.entries()) {
    const n = i + 1;
    const par = pars[i];
    const side = p.coin();
    const across = ice[n].filter(([, s]) => Math.abs(s) < 12);
    // The fairway ends in front of the ice and goes on behind it.
    const length = new Hole(n, par, line).total;
    let stretches: [number, number][] = par === 3 ? [[-52, -20]] : [[par === 5 ? 82 : 78, -21]];
    for (const [d, , along] of across) {
      const at = d < 0 ? length + d : d;
      stretches = stretches.flatMap(([a, b]): [number, number][] => {
        const [u, v] = [a < 0 ? length + a : a, b < 0 ? length + b : b];
        return ([[u, Math.min(v, at - along - 6)], [Math.max(u, at + along + 6), v]] as [number, number][]).filter(([x, y]) => y - x > 14);
      });
    }
    const h = p.hole(par, line, {
      fairway: stretches,
      bunkers: par === 3 ? [[-4, side * 21, 6.5, 4]] : [[-4, side * 21, 7, 4], ...(across.some(([d]) => d > 0) ? [] : [[215, -side * 23, 7, 4] as [number, number, number, number]])],
    });
    for (const [d, s, along, wide] of ice[n]) {
      const c = h.at(d, s);
      const a = h.yaw(d);
      const seed = p.rand() * 50;
      const pond = around(c, (t) => (1 + 0.13 * noise2(Math.cos(t) * 1.3 + seed, Math.sin(t) * 1.3, 8)) / Math.hypot(Math.cos(t - a) / along, Math.sin(t - a) / wide), 36);
      const ring = flat(pond);
      const hits = p.areas.find((x) => x.k !== "water" && x.r.some((r) => resample(r, 2, true).some((q) => inArea(...q, [ring]) || distToPath(...q, ring, true) < (x.k === "fairway" ? 1.5 : 3.5))));
      if (hits) throw new Error(`hole ${n}: ice at ${d} touches a ${hits.k}`);
      p.area("water", pond);
    }
  }
  // Huts at the edge of the woods.
  for (const h of p.holes)
    for (const [d, s] of [[h.total * 0.45, 44], [h.total * 0.62, -46], [h.total - 8, 42], [26, -40]] as const) {
      if (p.rand() < 0.45) continue;
      const at: Vec2 = h.at(d, s);
      if (p.off(at) < 36) continue;
      p.mark("hut", at, h.yaw(d) + (s > 0 ? -1 : 1) * 1.57 + p.between(-0.4, 0.4), 8.4, 11, 7.4, { gap: 6, clear: 8 });
    }
  return p.finish((x, y) => 11 * noise2(x / 260, y / 260, 15) + 3 * noise2(x / 110, y / 110, 16) + 0.03 * y);
}

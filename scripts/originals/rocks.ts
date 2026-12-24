/** Skalní město: fairways between towers of sandstone. Some greens can only be reached by a blind shot over a rock. */
import type { CourseData } from "../../src/game/course/types.ts";
import { noise2, type Vec2 } from "../../src/game/geom.ts";
import { Plan, RAD, route } from "./kit.ts";

export function rocks(): CourseData {
  const p = new Plan({ id: "skalni-mesto", name: "Skalní město", land: "Pískovcové skály", theme: "rocks", relief: 4, origin: [16.12, 50.6] });
  const lines = route({ holes: [[4, 318], [3, 142], [4, 334], [5, 452], [3, 156], [4, 326], [4, 344], [3, 138], [5, 446]], gap: 116, bend: 46, seed: 21 });
  const pars = [4, 3, 4, 5, 3, 4, 4, 3, 5] as const;
  for (const [i, line] of lines.entries()) {
    const side = p.coin();
    p.hole(pars[i], line, {
      bunkers: pars[i] === 3 ? [[-9, side * 21, 7, 4.2]] : [[-6, side * 21, 7, 4.2], [212, -side * 23, 7, 4.2]],
    });
  }

  const tower = (at: Vec2, size: number, height: number, turn = p.between(0, 3.14)) => p.mark("rock", at, turn, size * p.between(1.05, 1.5), size * p.between(0.8, 0.95), height, { gap: 0.9 });
  for (const h of p.holes) {
    const inside = Math.sign(Math.sin(h.yaw(h.total * 0.75) - h.yaw(h.total * 0.35))) || 1;
    if (h.par === 3) {
      // Two towers close to the line hide the green.
      const d = h.total * 0.5;
      tower(h.at(d, p.coin() * 5), 10, p.between(8.5, 10.5));
      tower(h.at(d + 13, -inside * 15), 9, 14);
      tower(h.at(d + 4, inside * 19), 8, 17);
    } else {
      // The corner of the bend is a rock face. Whoever wants to cut it off plays over it without seeing anything.
      const bend = h.total * (h.par === 4 ? 0.6 : 0.42);
      for (const [d, s, size, tall] of [[-34, 27, 10, 15], [-20, 31, 12, 20], [-4, 28, 11, 17], [12, 30, 12, 22], [28, 28, 9, 14]]) tower(h.at(bend + d, inside * s), size, tall * p.between(0.85, 1.15));
      // A gate of rocks on the way to the landing place.
      const gate = p.between(96, 130);
      tower(h.at(gate, 27), 10, p.between(14, 21));
      tower(h.at(gate + p.between(-6, 6), -27), 10, p.between(14, 21));
      // And a single one in front of the green.
      tower(h.at(-p.between(48, 58), -inside * 24), 9, p.between(10, 14));
    }
    // The town of rocks on both sides.
    for (let d = 16; d < h.total + 22; d += p.between(9, 15))
      for (const k of [1, -1])
        for (const far of [p.between(29, 36), p.between(41, 54)]) {
          if (p.rand() > (far < 38 ? 0.42 : 0.6)) continue;
          const at = h.at(Math.min(d, h.total - 0.5), k * far);
          if (d > h.total) at[0] += Math.cos(h.yaw(-1)) * (d - h.total), at[1] += Math.sin(h.yaw(-1)) * (d - h.total);
          if (p.off(at) < 27) continue;
          tower(at, p.between(5.5, 12), p.between(7, 25) * (far < 38 ? 0.8 : 1), h.yaw(d) + p.between(-0.5, 0.5));
        }
  }
  return p.finish((x, y) => 7 * noise2(x / 210, y / 210, 5) + 2.5 * noise2(x / 90, y / 90, 6) + 3 * Math.sin((x + y) * RAD * 0.35));
}

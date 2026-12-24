/** Hradní příkop: nine holes around the ruin of a castle. One green lies in the courtyard behind the walls, the next hole leads out over them. */
import type { CourseData } from "../../src/game/course/types.ts";
import { distToPath, inArea, noise2, resample, smoothstep, type Vec2 } from "../../src/game/geom.ts";
import { GATE } from "../../src/game/landmarks.ts";
import { around, Hole, Plan, polar, RAD } from "./kit.ts";

const WALL = { thick: 1.9, high: 6.4 };
/** Direction of the gate and the bridge in front of it, in degrees. */
const GATEWAY = 152;
/** Corners of the walls, the gate lies in the middle of one side. */
const CORNERS = Array.from({ length: 9 }, (_, i) => polar([57, 55, 58, 56, 58, 55, 57, 56, 58][i], GATEWAY + 20 + i * 40));

export function castle(): CourseData {
  const p = new Plan({ id: "hradni-prikop", name: "Hradní příkop", land: "Hradní zřícenina", theme: "castle", relief: 2.6, origin: [14.05, 50.1] });
  const plan: [3 | 4 | 5, Vec2[], [d: number, s: number][]][] = [
    [4, [[-292, -196], [-158, -98], [-140, 82]], [[-58, 0]]],
    [3, [[-170, 138], [-52, 226]], []],
    [4, [[0, 246], [128, 146], [150, -22]], [[-62, 0]]],
    [3, [[132, -98], [14, 6]], []],
    [4, [[-12, -31], [-26, -190], [46, -330]], []],
    [5, [[108, -338], [244, -248], [284, -96], [278, 54]], [[238, 0]]],
    [3, [[274, 118], [236, 248]], []],
    [4, [[178, 296], [28, 348], [-112, 326]], []],
    [4, [[-178, 306], [-284, 174], [-280, -18]], [[-60, 0]]],
  ];
  const ditch = 13;
  for (const [i, [par, line, ditches]] of plan.entries()) {
    const length = new Hole(i + 1, par, line).total;
    const side = p.coin();
    const inside = i === 3;
    let fairway: [number, number][] | undefined;
    for (const [d] of ditches) {
      const at = d < 0 ? length + d : d;
      fairway = [[par === 5 ? 82 : 78, at - ditch / 2 - 6], [at + ditch / 2 + 6, length - 21]];
    }
    const h = p.hole(par, line, {
      green: inside ? [14, 12] : undefined,
      // Behind the wall there is only the green, and the hole that leads out has its first grass beyond the moat.
      fairway: inside ? [] : i === 4 ? [[108, -21]] : fairway,
      bunkers: inside ? [] : par === 3 ? [[-4, side * 20.5, 7, 4.2]] : [[-4, side * 21, 7, 4.2], ...(ditches.length ? [] : [[214, -side * 23, 7, 4.2] as [number, number, number, number]])],
    });
    // Old ditches of the outworks run across some fairways.
    for (const [d] of ditches) {
      const at = d < 0 ? h.total + d : d;
      const [left, right]: [Vec2[], Vec2[]] = [[], []];
      for (let s = -46; s <= 40; s += 6) {
        const bow = 5 * Math.sin(s / 17);
        const half = (ditch / 2) * Math.min(1, 0.45 + (0.55 * (46 - Math.abs(s))) / 14);
        left.push(h.at(at + bow - half, s));
        right.push(h.at(at + bow + half, s));
      }
      p.area("water", [...left, ...right.reverse()]);
    }
  }
  // The moat goes all the way around, its inner bank is an island.
  p.area("water", around([0, 0], (t) => 88 + 3.4 * noise2(Math.cos(t) * 2, Math.sin(t) * 2, 31), 60), around([0, 0], (t) => 69 + 2 * noise2(Math.cos(t) * 2, Math.sin(t) * 2, 32), 54));
  p.path([polar(28, GATEWAY - 6), polar(46, GATEWAY), polar(62, GATEWAY), polar(98, GATEWAY), polar(112, GATEWAY + 8)], 2.6);

  // Walls from corner to corner. Here and there a piece is missing, and in front of the green there is less of them left.
  const gate = GATE.wide + 5;
  for (const [i, a] of CORNERS.entries()) {
    const b = CORNERS[(i + 1) % CORNERS.length];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const long = Math.hypot(dx, dy);
    const turn = Math.atan2(dy, dx);
    const at = (f: number): Vec2 => [a[0] + (dx / long) * f, a[1] + (dy / long) * f];
    if (i % 2 === 0 || i === 7) p.mark("tower", a, turn, 7.4, 7.4, i === 2 ? 13.5 : p.between(9, 11), { force: true });
    else p.mark("tower", a, turn, 4.4, 4.4, 7.4, { force: true });
    const first = i % 2 === 0 || i === 7 ? 3.4 : 1.9;
    const last = (i + 1) % 2 === 0 || i + 1 === 7 || i + 1 === 9 ? 3.4 : 1.9;
    const opening = i === 8;
    const parts: [number, number][] = opening ? [[first, long / 2 - gate / 2], [long / 2 + gate / 2, long - last]] : i === 5 ? [[first, long * 0.36], [long * 0.72, long - last]] : [[first, long - last]];
    if (opening) p.mark("gate", at(long / 2), turn, gate, 3.6, 8.4, { force: true });
    for (const [from, to] of parts) {
      const count = Math.max(1, Math.round((to - from) / 7));
      for (let k = 0; k < count; k++) {
        const l = (to - from) / count;
        p.mark("wall", at(from + (k + 0.5) * l), turn, l, WALL.thick, WALL.high * (i === 6 ? 0.72 : 1) * p.between(0.84, 1.08), { force: true });
      }
    }
  }
  const must = (done: boolean, what: string) => {
    if (!done) throw new Error(`no room for the ${what}`);
  };
  must(p.mark("palace", [-37, -8], 88 * RAD, 24, 10, 11, { gap: 1 }), "palace");
  must(p.mark("tower", [-6, 38], 0, 9, 9, 23, { gap: 1 }), "keep");

  const court = p.holes[3];
  for (const s of p.landmarks) if (Math.hypot(s.x - court.end[0], s.y - court.end[1]) < 18) throw new Error("something stands on the green of the courtyard");
  for (const a of p.areas) if (a.k === "fairway" && resample(a.r[0], 4, true).some((q) => Math.hypot(...q) < 95)) throw new Error("a fairway runs into the moat");
  for (const a of p.areas)
    for (const b of p.areas)
      if (a.k === "water" && b.k !== "water" && a.r.length === 1 && resample(b.r[0], 3, true).some((q) => inArea(...q, a.r) || distToPath(...q, a.r[0], true) < 2)) throw new Error(`a ditch runs into a ${b.k}`);
  return p.finish((x, y) => {
    const r = Math.hypot(x, y);
    return 5.5 * (1 - smoothstep((r - 58) / 24)) + 4 * noise2(x / 230, y / 230, 12) * smoothstep((r - 80) / 90);
  });
}

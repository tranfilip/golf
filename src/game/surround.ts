/** What there is to be heard around a place on the hole: running water, the sea, ducks, trees and the roof of the clubhouse. */
import type { Decor } from "./decor.ts";
import { boxesTouch, clamp, inArea, long, type Box, type FlatRing } from "./geom.ts";
import type { HoleWorld } from "./world.ts";

/** How near something is, from 0 to 1, and on which side of the picture, from -1 to 1. */
export type Heard = { near: number; side: number };
export type Surroundings = {
  brook: Heard;
  sea: Heard;
  ducks: Heard;
  /** Share of the sky that crowns of trees take up overhead, and that of a roof next to the listener. */
  crowns: number;
  roof: number;
  /** Whether an owl finds a tree to sit on. */
  wooded: boolean;
};
/** Who listens, that is the camera: its place and the way it looks. */
export type Listener = { x: number; y: number; z: number; yaw: number };

/** Metres from which on nothing is heard any more. */
const REACH = { brook: 42, sea: 170, ducks: 75, roof: 26 } as const;
/** Higher above the ground than this, in metres, rain on leaves and roofs is not heard either. */
const HIGH = 24;

const near = (d: number, reach: number, fall = 2) => clamp(1 - d / reach, 0, 1) ** fall;
const TAU = Math.PI * 2;

export function surroundingsOf(world: HoleWorld, decor: Pick<Decor, "ponds"> | null, ear: Listener): Surroundings {
  const up = Math.max(0, ear.z - world.height(ear.x, ear.y));
  const heard = (d: number, x: number, y: number, reach: number, fall?: number): Heard => {
    const a = (Math.atan2(y - ear.y, x - ear.x) - ear.yaw) % TAU;
    // Right next to it, it comes from everywhere.
    return { near: near(long(d, up), reach, fall), side: -Math.sin(a) * clamp(d / 12, 0, 1) * 0.7 };
  };
  const closest = (rings: { p: FlatRing; closed: boolean; box: Box; half: number }[], reach: number) => {
    const b: Box = [ear.x - reach, ear.y - reach, ear.x + reach, ear.y + reach];
    const best = { d: Infinity, x: ear.x, y: ear.y };
    for (const { p, closed, box, half } of rings) {
      if (!boxesTouch(box, b)) continue;
      for (let i = closed ? 0 : 2, j = closed ? p.length - 2 : 0; i < p.length; j = i, i += 2) {
        const ax = p[j];
        const ay = p[j + 1];
        const dx = p[i] - ax;
        const dy = p[i + 1] - ay;
        const t = clamp(((ear.x - ax) * dx + (ear.y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        const x = ax + dx * t;
        const y = ay + dy * t;
        const d = Math.max(0, long(x - ear.x, y - ear.y) - half);
        if (d >= best.d) continue;
        best.d = d;
        best.x = x;
        best.y = y;
      }
    }
    return best;
  };
  const waters = world.shapes.filter((s) => s.area.k === "water");
  const banks = (list: typeof waters) => list.flatMap((s) => s.area.r.map((p) => ({ p, closed: true, box: s.box, half: 0 })));
  const over = (list: typeof waters) => list.some((s) => inArea(ear.x, ear.y, s.area.r));

  // Clouds make no sound.
  const sea = waters.filter((s) => s.area.z !== undefined && !world.airy);
  const shore = closest(banks(sea), REACH.sea);
  // A river falls on its way, a pond does not and is silent. Lava makes no sound at all.
  const rivers = waters.filter((s) => !world.molten && s.area.z === undefined && (s.gx || s.gy));
  const bank = closest([...world.streams.map(({ line, box }) => ({ p: line.p, closed: false, box, half: line.w / 2 })), ...(world.frozen ? [] : banks(rivers))], REACH.brook);
  // Falling water roars, no matter how little of it there is.
  const fall = closest(world.falls.map(({ x, y, w }) => ({ p: [x, y, x, y], closed: false, box: [x - w, y - w, x + w, y + w] as Box, half: w })), REACH.brook);
  if (fall.d < bank.d) Object.assign(bank, fall);
  const flock = closest((decor?.ponds ?? []).map(({ x, y, r }) => ({ p: [x, y, x, y], closed: false, box: [x - r, y - r, x + r, y + r] as Box, half: r })), REACH.ducks);

  let crowns = 0;
  for (const t of world.treesNear(ear.x, ear.y)) if (t.kind !== 3) crowns += clamp(1.6 - long(t.x - ear.x, t.y - ear.y) / (4.2 * t.s), 0, 1);
  const low = clamp(1 - up / HIGH, 0, 1);
  const { house } = world;
  return {
    brook: heard(!world.frozen && over(rivers) ? 0 : bank.d, bank.x, bank.y, REACH.brook),
    sea: heard(over(sea) ? 0 : shore.d, shore.x, shore.y, REACH.sea, 1.6),
    ducks: heard(flock.d, flock.x, flock.y, REACH.ducks, 1.4),
    crowns: Math.min(1, crowns * 0.7) * low,
    roof: house ? near(Math.max(0, long(house.x - ear.x, house.y - ear.y) - 6), REACH.roof - 6, 1.4) * low : 0,
    wooded: world.trees.length > 12,
  };
}

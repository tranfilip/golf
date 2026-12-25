/** Places on a hole where the tutorial lets the player try a shot and a putt. */
import { clubById } from "./clubs.ts";
import { dist, lineLength, pointOnLine, type Vec2 } from "./geom.ts";
import { pinPower } from "./reach.ts";
import { advise, cupPower } from "./rules.ts";
import { Surf } from "./surface.ts";
import type { HoleWorld } from "./world.ts";

/** Metres to the hole for the shot, the best ones first. A short iron gets there, so its mark is on the gauge. */
const SHOT = [105, 100, 110, 95, 115, 90, 120, 85, 125, 80, 130, 75, 140, 70, 150, 60];
/** The same for the putt: short enough to see the hole, but never so short that the golfer would tap it in by himself, see `GIMME`. */
const PUTT = [5, 5.5, 4.5, 6, 4, 7, 3.5, 3];

const same = (a: Vec2, b: Vec2) => dist(a, b) < 0.01;
/** Somebody can stand next to a ball in this place. */
const free = (world: HoleWorld, p: Vec2) => !world.isOut(p[0], p[1]) && same(world.relief(p), p);

/** On the fairway in front of the green, with the hole within reach. On a hole without such a place it is the tee. */
export function shotSpot(world: HoleWorld): Vec2 {
  const { line, pin } = world.hole;
  const total = lineLength(line);
  for (const lie of [Surf.Fairway, Surf.Semi]) for (const far of SHOT) {
    if (far > total - 10) continue;
    const p = pointOnLine(line, total - far);
    if (world.surfaceAt(p[0], p[1]) !== lie || !free(world, p)) continue;
    const { target, club } = advise(world, p, lie);
    if (same(target, pin) && pinPower(world, p, lie, clubById(club)) <= 1.05) return p;
  }
  return line[0];
}

/** On the green, on the side from which the hole is played if there is room. Null where no putt gets to the hole. */
export function puttSpot(world: HoleWorld): Vec2 | null {
  const { line, pin } = world.hole;
  const from = line[line.length - 2];
  const back = Math.atan2(from[1] - pin[1], from[0] - pin[0]);
  for (const far of PUTT) for (let i = 0; i < 16; i++) {
    const a = back + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8);
    const p: Vec2 = [pin[0] + Math.cos(a) * far, pin[1] + Math.sin(a) * far];
    if (world.surfaceAt(p[0], p[1]) === Surf.Green && free(world, p) && cupPower(world, p) === 1) return p;
  }
  return null;
}

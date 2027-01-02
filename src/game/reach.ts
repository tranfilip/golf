/**
 * How far a club gets. The gauge, the strip of clubs and the stroke itself all take their lengths from here, so 100 % is
 * always the length the player reads next to the club: with the lie and the wet ground in it, without wind and slopes.
 */
import { clubById, clubChoice, isPutter, liePower, PUTT_MAX, type Club, type ClubId } from "./clubs.ts";
import { dist, distToLine, long, type Vec2 } from "./geom.ts";
import { BallSim, fullLength, launch, lengthOn, levelField, speedFor, struck, type Field, type Launch } from "./physics.ts";
import { POWER_MAX } from "./strokeconfig.ts";
import { Surf, SURFACES, type SurfId } from "./surface.ts";
import { VENT } from "./vents.ts";
import type { Grounds } from "./weather.ts";
import type { HoleWorld } from "./world.ts";

const wetLengths = new WeakMap<Grounds, Map<Club, Map<number, number>>>();

/** Metres from the ball to where it stops on a level fairway after a stroke at 100 %. */
export function reachOf(club: Club, lie: SurfId, ground: Grounds = SURFACES): number {
  const dry = fullLength(club) * liePower(club, lie);
  const now = ground[Surf.Fairway];
  const usual = SURFACES[Surf.Fairway];
  if (isPutter(club) || (now.roll === usual.roll && now.bounce === usual.bounce && now.grip === usual.grip)) return dry;
  let clubs = wetLengths.get(ground);
  if (!clubs) wetLengths.set(ground, (clubs = new Map()));
  let known = clubs.get(club);
  if (!known) clubs.set(club, (known = new Map()));
  let wet = known.get(dry);
  if (wet === undefined) known.set(dry, (wet = lengthOn(club, dry, ground)));
  return wet;
}

/** Finds that out for all clubs on all kinds of ground, one after the other. Otherwise the first ball in wet grass would have to wait for it. */
export function* lengths(ground: Grounds): Generator<void> {
  // Nobody plays from the water, and there is no length to be found there.
  for (const lie of Object.values(Surf).filter((k) => ground[k].power > 0)) for (const id of clubChoice(lie)) {
    reachOf(clubById(id), lie, ground);
    yield;
  }
}

/** Shortest club that still gets there; the longest one if none does. */
export function suggestClub(toTarget: number, lie: SurfId, ground: Grounds = SURFACES): ClubId {
  if (lie === Surf.Green || (lie === Surf.Fringe && toTarget < 25)) return "putter";
  const bag = clubChoice(lie).map(clubById).filter((c) => !isPutter(c));
  let pick = bag[0];
  for (const c of bag) {
    const reach = reachOf(c, lie, ground);
    if (reach >= toTarget || reach > reachOf(pick, lie, ground)) pick = c;
  }
  return pick.id;
}

/**
 * How long a shot over real land plays: a ball that climbs comes down sooner, one that falls flies on. A metre of height is
 * worth about a metre of length. Hot air over the vents of a volcano carries it on as well. All other courses that the game has
 * made up are played by the plain distance.
 */
export function playsLike(world: HoleWorld, ball: Vec2, target: Vec2): number {
  const far = dist(ball, target);
  if (!world.steep) return far;
  const rise = world.topAt(...target) - world.topAt(...ball);
  const like = Math.max(far * 0.5, far + (rise > 0 ? rise : 0.8 * rise));
  return world.vents.length ? Math.max(far * 0.5, like - carried(world, ball, target, like)) : like;
}

/** Metres that hot air adds to a shot which plays as long as `like`, with the club one would take without it. */
function carried(world: HoleWorld, ball: Vec2, target: Vec2, like: number): number {
  const far = dist(ball, target);
  if (!world.vents.some((v) => distToLine([v.x, v.y], [ball, target]) < VENT.reach)) return 0;
  return world.memo.ask(`lift ${ball} ${target} ${JSON.stringify(world.ground)}`, () => {
    const lie = world.surfaceAt(...ball);
    const club = clubById(suggestClub(like, lie, world.ground));
    if (isPutter(club)) return 0;
    const [c, s] = [(target[0] - ball[0]) / far, (target[1] - ball[1]) / far];
    const shot = launch(club, Math.atan2(s, c), (Math.min(1, like / reachOf(club, lie, world.ground)) * reachOf(club, lie, world.ground)) / fullLength(club), 0, world.ground);
    const field = lineField(world, c, s, (x, y) => world.surfaceAt(x, y));
    /** How far it has flown when it comes down for the first time. */
    const carry = (over: Field): number => {
      const sim = new BallSim(over, ball, shot, { obstacles: false });
      while (!sim.done && !sim.events.length) sim.step();
      return (sim.x - ball[0]) * c + (sim.y - ball[1]) * s;
    };
    return Math.max(0, carry(field) - carry({ ...field, lift: () => 0 }));
  });
}

/**
 * The same over firm clouds, which throw the ball on. A club that would come down on one of them may fly past the target, or
 * into the gap behind it. Then it is the closest one that does get there, with some room for a stroke that is a little off.
 */
export function cloudClub(world: HoleWorld, ball: Vec2, lie: SurfId, target: Vec2, plain: ClubId): ClubId {
  if (plain === "putter" || !world.cushions.some((c) => distToLine([c.x, c.y], [ball, target]) < c.l)) return plain;
  return ahead(world, `spring ${lie} ${plain} ${target}`, ball, () => {
    const far = dist(ball, target);
    const [c, s] = [(target[0] - ball[0]) / far, (target[1] - ball[1]) / far];
    const field = lineField(world, c, s, (x, y) => world.surfaceAt(x, y));
    const bag = clubChoice(lie).filter((id) => id !== "putter");
    const at = bag.indexOf(plain);
    /** Metres from the target to where the ball stops, endless in the clouds. */
    const miss = (club: Club, power: number): number => {
      const sim = new BallSim(field, ball, launch(club, Math.atan2(s, c), (power * reachOf(club, lie, world.ground)) / fullLength(club), 0, world.ground), { obstacles: false });
      while (!sim.done) sim.step();
      return sim.events.at(-1)?.type === "splash" ? Infinity : dist([sim.x, sim.y], target);
    };
    let found: ClubId | null = null;
    for (const id of [...bag].sort((a, b) => Math.abs(bag.indexOf(a) - at) - Math.abs(bag.indexOf(b) - at))) {
      const club = clubById(id);
      const power = target === world.hole.pin ? pinPower(world, ball, lie, club) : Math.min(1, far / reachOf(club, lie, world.ground));
      if (power > 1.02 || miss(club, power) > NEARBY) continue;
      if (miss(club, power * 0.96) < 2 * NEARBY && miss(club, power * 1.04) < 2 * NEARBY) return id;
      found ??= id;
    }
    return found ?? plain;
  });
}
/** A ball that stops this close to where it was meant to go, in metres, has got there. */
const NEARBY = 12;

// ---- putts -------------------------------------------------------------------

/** Length of the pieces the way of a putt is looked at in, in metres. */
const PIECE = 0.1;

/**
 * How hard a putt has to be to roll `metres` over level ground, as the way it would make on a dry green. Rain and longer
 * grass on the way are in it. Stops where it would take more than `most`, `metres` then says how far that is.
 */
export function puttLoad(world: HoleWorld, ball: Vec2, yaw: number, metres: number, most = Infinity): { load: number; metres: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  let load = 0;
  for (let at = 0; at < metres; at += PIECE) {
    const piece = Math.min(PIECE, metres - at);
    const d = at + piece / 2;
    const more = (piece * world.ground[world.surfaceAt(ball[0] + c * d, ball[1] + s * d)].roll) / SURFACES[Surf.Green].roll;
    if (load + more > most) return { load, metres: at };
    load += more;
  }
  return { load, metres };
}

/** Farthest point up to `metres` away that a putt at 100 % still gets to. Nobody hits it harder than for the longest putt on a green. */
export const puttLimit = (world: HoleWorld, ball: Vec2, yaw: number, metres: number): number => puttLoad(world, ball, yaw, metres, PUTT_MAX * 1.001).metres;

/** A putt at the mark of the hole would roll this far past it, in metres, so that it does not die in front of the cup. */
export const PUTT_PAST = 0.3;
/** The search for the speed of a putt ends when it is this exact, as metres on a dry level green. */
const PUTT_EXACT = 0.002;

/** The ground of a hole for a ball that is played along (c, s): it climbs and falls and hot air rises, but nothing turns the ball aside. Nor is there any wind, tree or cup. */
function lineField(world: HoleWorld, c: number, s: number, surfaceAt: Field["surfaceAt"]): Field {
  const along = ([gx, gy]: Vec2): Vec2 => [(gx * c + gy * s) * c, (gx * c + gy * s) * s];
  return {
    ...levelField(world.ground, surfaceAt, (x, y) => world.inside(x, y)),
    height: (x, y) => world.height(x, y),
    topAt: (x, y) => world.topAt(x, y),
    slope: (x, y) => along(world.slope(x, y)),
    topSlope: (x, y) => along(world.topSlope(x, y)),
    lift: (x, y, z) => world.lift(x, y, z),
    airy: world.airy, beyond: (x, y) => world.beyond(x, y), cushions: world.cushions,
    cushionAt: (x, y, z) => world.cushionAt(x, y, z),
  };
}

/** The answers for a ball are looked for ahead of time in a worker, see foresight.ts. They hold for the ground they were found on. */
const ahead = <T>(world: HoleWorld, what: string, ball: Vec2, search: () => T): T =>
  world.memo.ask(`${what} ${ball} ${JSON.stringify(world.ground)}`, search);

let cup = { world: null as HoleWorld | null, ground: null as Grounds | null, x: 0, y: 0, load: 0, metres: 0 };

/**
 * The putt that 100 % on the gauge stands for: rolled by the same simulation as the real one, over the ground between
 * the ball and the hole with its rises, falls and wet grass, it stops `PUTT_PAST` behind the hole. Only the slope across
 * the line is left out, how much the ball turns is up to the player. `load` is what `launch` wants, `metres` is the way
 * to the hole. Where even the hardest putt does not get there, it is that putt and how far it rolls.
 */
export function cupPutt(world: HoleWorld, ball: Vec2): { load: number; metres: number } {
  const [x, y] = ball;
  if (cup.world !== world || cup.ground !== world.ground || cup.x !== x || cup.y !== y)
    cup = { world, ground: world.ground, x, y, ...ahead(world, "cup", ball, () => searchPutt(world, ball)) };
  return cup;
}

function searchPutt(world: HoleWorld, ball: Vec2): { load: number; metres: number } {
  const [x, y] = ball;
  const { pin } = world.hole;
  const far = dist(ball, pin);
  const yaw = Math.atan2(pin[1] - y, pin[0] - x);
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  // There is no cup here, the ball has to show how far it rolls.
  const field = { ...lineField(world, c, s, (x, y) => world.surfaceAt(x, y)), puddleAt: (x: number, y: number) => world.puddleAt(x, y) };
  /** Metres such a putt rolls, not followed any farther than to where it should stop. */
  const roll = (load: number): number => {
    const sim = new BallSim(field, ball, launch(clubById("putter"), yaw, load), { obstacles: false });
    let most = 0;
    while (!sim.done && most < far + PUTT_PAST) {
      sim.step();
      most = Math.max(most, (sim.x - x) * c + (sim.y - y) * s);
    }
    return most;
  };
  let [lo, hi] = [0, PUTT_MAX];
  const longest = roll(hi);
  if (longest >= far + PUTT_PAST)
    while (hi - lo > PUTT_EXACT) {
      const mid = (lo + hi) / 2;
      if (roll(mid) < far + PUTT_PAST) lo = mid;
      else hi = mid;
    }
  return { load: hi, metres: Math.min(far, longest) };
}

// ---- the hole on the gauge -----------------------------------------------------

/** The search looks at a stroke for every so many parts of the way to the hole, and works out the exact speed for a few of them. */
const PARTS = 96;
const EXACT = 16;
/** A ball that stops this close to the hole, in metres, is at the hole. A club that always stays short of that does not get there. */
const CLOSE = 1;

/** A stroke straight at the hole: metres past it along the line, negative when short of it, and metres from it. */
type Try = { power: number; past: number; off: number };

/** Reading of the gauge that stops the ball at the hole, played straight at it. See `pinPower`. */
function search(world: HoleWorld, ball: Vec2, lie: SurfId, club: Club): number {
  const { pin } = world.hole;
  const { ground } = world;
  const far = dist(ball, pin);
  const reach = reachOf(club, lie, ground);
  const usual = far / reach;
  // A hill between the ball and the hole asks for more, a hole down in a valley for less.
  const rise = world.steep ? (world.topAt(...pin) - world.topAt(...ball)) / far : 0;
  // No green lets the ball run so much farther than a fairway.
  if (usual * (0.625 + Math.min(0, rise)) > POWER_MAX) return Infinity;
  const [c, s] = [(pin[0] - ball[0]) / far, (pin[1] - ball[1]) / far];
  const yaw = Math.atan2(s, c);
  // The ball mostly stays on the line, so its ground is looked up once for all the strokes.
  const onLine = <T>(ask: (x: number, y: number) => T) => {
    const line: (T | undefined)[] = [];
    return (x: number, y: number): T => {
      const [dx, dy] = [x - ball[0], y - ball[1]];
      if (Math.abs(dx * s - dy * c) > 0.01) return ask(x, y);
      return (line[Math.round((dx * c + dy * s) * 20) + 200] ??= ask(x, y));
    };
  };
  const surfaceAt = onLine((x, y) => world.surfaceAt(x, y));
  const field = {
    ...(world.steep ? lineField(world, c, s, surfaceAt) : levelField(ground, surfaceAt, (x, y) => world.inside(x, y))),
    puddleAt: onLine((x, y) => world.puddleAt(x, y)),
  };
  const play = (power: number, l: Launch): Try => {
    const sim = new BallSim(field, ball, l, { obstacles: false });
    while (!sim.done) sim.step();
    const [dx, dy] = [sim.x - pin[0], sim.y - pin[1]];
    return { power, past: dx * c + dy * s, off: sim.events.at(-1)?.type === "splash" ? Infinity : long(dx, dy) };
  };
  const shareOf = (power: number) => (power * reach) / fullLength(club);
  const attempt = (power: number) => play(power, launch(club, yaw, shareOf(power), 0, ground));

  // First a rough look at all the powers that may do, with speeds in between of those that are known.
  const [least, most] = [usual * Math.max(0.2, 0.5 + 1.5 * Math.min(0, rise)), Math.min(POWER_MAX, usual * (1.6 + 2 * Math.max(0, rise)))];
  const count = Math.max(2, Math.ceil(((most - least) / usual) * PARTS));
  const powerOf = (i: number) => least + ((most - least) * Math.min(i, count)) / count;
  const exact: number[] = [];
  const speedOf = (i: number) => (exact[i] ??= speedFor(club, shareOf(powerOf(i)) * fullLength(club), ground));
  const rough = Array.from({ length: count + 1 }, (_, i) => {
    const k = Math.floor(i / EXACT);
    const [a, b] = [speedOf(k * EXACT), speedOf((k + 1) * EXACT)];
    const t = (i - k * EXACT) / (Math.min((k + 1) * EXACT, count) - k * EXACT || 1);
    return play(powerOf(i), struck(club, yaw, a + (b - a) * t, shareOf(powerOf(i))));
  });

  // Then the exact power wherever the ball gets from one side of the hole to the other.
  let best = attempt(rough.reduce((a, b) => (b.off < a.off ? b : a)).power);
  /** How much the length changes around the best stroke: the less it does, the less a small error costs. */
  let slip = Infinity;
  for (let i = 0; i < count; i++) {
    if (rough[i].past < 0 === rough[i + 1].past < 0) continue;
    let [a, b] = [attempt(rough[i].power), attempt(rough[i + 1].power)];
    const jump = Math.abs(b.past - a.past);
    for (let n = 0; n < 12 && a.past < 0 !== b.past < 0 && Math.min(a.off, b.off) > 0.05; n++) {
      const mid = attempt((a.power + b.power) / 2);
      if (mid.past < 0 === a.past < 0) a = mid;
      else b = mid;
    }
    const t = a.off < b.off ? a : b;
    if (t.off < CLOSE / 2 ? jump < slip : t.off < best.off && slip === Infinity) best = t;
    if (t.off < CLOSE / 2) slip = Math.min(slip, jump);
  }
  return best.off > CLOSE && most === POWER_MAX && rough[count].past < 0 ? Infinity : best.power;
}

let found = { world: null as HoleWorld | null, ground: null as Grounds | null, club: null as Club | null, lie: 0 as SurfId, x: 0, y: 0, power: 0 };

/**
 * Reading of the gauge at which the ball stops at the hole: flight, bounces and roll with this club from this lie, over
 * the ground that really lies on the way, wet or dry, puddles included. On a real course and on a volcano it climbs and falls as the land
 * does, any other that the game has made up counts as level. Wind and slopes across the line are up to the player. Infinity where the club does not get there.
 */
export function pinPower(world: HoleWorld, ball: Vec2, lie: SurfId, club: Club): number {
  const [x, y] = ball;
  const f = found;
  if (f.world !== world || f.ground !== world.ground || f.club !== club || f.lie !== lie || f.x !== x || f.y !== y)
    found = { world, ground: world.ground, club, lie, x, y, power: ahead(world, `mark ${club.id} ${lie}`, ball, () => search(world, ball, lie, club)) };
  return found.power;
}

/** Looks for what the gauge will want to know about a ball and a club. The strip of clubs shows the length of a putt with every club that is there beside the putter. */
export function gauge(world: HoleWorld, ball: Vec2, lie: SurfId, club: Club): void {
  if (clubChoice(lie).includes("putter")) cupPutt(world, ball);
  if (!isPutter(club)) pinPower(world, ball, lie, club);
}

/** Looks for everything the strip of clubs and the gauge will want to know about a ball. All clubs together take longer than one picture may take. */
export function sizeUp(world: HoleWorld, ball: Vec2): void {
  const lie = world.surfaceAt(ball[0], ball[1]);
  for (const id of clubChoice(lie)) gauge(world, ball, lie, clubById(id));
}

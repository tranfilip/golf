/**
 * What the golfer and the cart do between two strokes and between two holes: react, walk to the cart, get in,
 * drive, get out, take a club and walk to the ball. A trip is planned once and then only read by time,
 * so it can be skipped at any moment by jumping to its end.
 */
import { clubById, type ClubId, type ClubKind } from "./clubs.ts";
import { clamp, dist, lerp, smoothstep, type Vec2 } from "./geom.ts";
import { Track } from "./route.ts";
import { disc, slab, type Solid } from "./solids.ts";
import { Surf } from "./surface.ts";
import type { HoleWorld } from "./world.ts";

export type Act = "idle" | "address" | "swing" | "watch" | "walk" | "climb" | "ride" | "stow" | "draw" | "unveil" | "cheer" | "sad" | "shrug" | "dance" | "triumph";
/** 2 great, 1 good, 0 nothing special, −1 bad */
export type Mood = 2 | 1 | 0 | -1;

export type GolferState = {
  x: number;
  y: number;
  /** Direction the feet point to. */
  face: number;
  act: Act;
  /** Seconds since the act began, or metres walked. */
  t: number;
  club: ClubId;
  speed: number;
  mood: Mood;
  /** Backswing, 0 to 1. */
  back: number;
  /** Height of the feet above the ground, for the step into the cart. */
  up?: number;
  /** 0 standing beside the cart, 1 sitting in it. */
  board?: number;
  /** Height of the ball above the place it would lie at without a tee. */
  tee?: number;
  /** False while the club is in the bag. */
  armed?: boolean;
  /** The club has its headcover on, or it is just being taken off or put back. */
  capped?: boolean;
  /** Where the palm of the left hand is in the scene, for whatever he holds in it. The model keeps it up to date if it is there. */
  hand?: { x: number; y: number; z: number };
};
export type CartState = {
  x: number;
  y: number;
  yaw: number;
  speed: number;
  steer: number;
  /** Metres driven. */
  roll: number;
  /** How the body rests on its wheels: height, slopes forwards and to the left, smoothed steering, nod and lean. Kept by the scene. */
  tilt?: { y: number; nose: number; side: number; steer: number; dip: number; lean: number };
};

/** Where the feet stand: distance to the ball and how far it lies towards the target. */
export const STANCE: Record<ClubId, { far: number; ahead: number }> = {
  driver: { far: 1.04, ahead: 0.1 },
  wood3: { far: 1, ahead: 0.09 },
  wood5: { far: 0.97, ahead: 0.08 },
  hybrid: { far: 0.94, ahead: 0.065 },
  iron4: { far: 0.92, ahead: 0.05 },
  iron5: { far: 0.905, ahead: 0.045 },
  iron6: { far: 0.89, ahead: 0.04 },
  iron7: { far: 0.875, ahead: 0.035 },
  iron8: { far: 0.86, ahead: 0.03 },
  iron9: { far: 0.845, ahead: 0.02 },
  pw: { far: 0.825, ahead: 0.01 },
  gw: { far: 0.81, ahead: 0 },
  sw: { far: 0.795, ahead: 0 },
  lw: { far: 0.78, ahead: 0 },
  putter: { far: 0.61, ahead: 0.04 },
};
export type Grip = "driver" | "iron" | "wedge" | "putter";
const GRIPS: Record<ClubKind, Grip> = { wood: "driver", iron: "iron", wedge: "wedge", putter: "putter" };
export const gripOf = (id: ClubId): Grip => GRIPS[clubById(id).kind];

/** Right-handed player: stands to the left of the line and looks across it. */
export function stance<T extends { x: number; y: number; face: number }>(ball: Vec2, yaw: number, club: ClubId, out: T = { x: 0, y: 0, face: 0 } as T): T {
  const { far, ahead } = STANCE[club];
  const face = yaw - Math.PI / 2;
  out.x = ball[0] - Math.cos(face) * far - Math.cos(yaw) * ahead;
  out.y = ball[1] - Math.sin(face) * far - Math.sin(yaw) * ahead;
  out.face = face;
  return out;
}

/** Which way the camera looks during a part of the trip. */
export type Shot = "golfer" | "cart" | "arrive" | "ball";
type Part = { act: string; dur: number; shot: Shot; cut?: boolean; run(k: number, t: number, g: GolferState, c: CartState): void };
export type Trip = { parts: Part[]; total: number; cart: boolean; end: { golfer: GolferState; cart: CartState } };

/** Seat and boarding places in the frame of the cart: forwards, to the left. */
export const SEAT: Vec2 = [-0.3, 0.27];
export const DOOR: Vec2 = [-0.22, 1.05];
/** Behind the cart, one step from the clubs. The toes stay clear of the bumper. */
export const BAG: Vec2 = [-1.82, 0.42];
export const CLUBS: Vec2 = [-1.22, 0.2];
/** Height of the floor for the feet. */
export const FLOOR = 0.46;
const TOP_SPEED = 10.5;
/** Seconds the cart needs to get going or to stop. */
const RAMP = 1.6;
export const DRAW = 1.05;
export const STOW = 0.85;
/** The same for a club that has a headcover: that comes off and stays at the bag, and later goes back on. */
export const DRAW_CAPPED = 1.95;
export const STOW_CAPPED = 1.7;
/** Seconds until a club is ready that was picked at the ball and still has its cover on, and until the cover is on its way to the bag. */
export const UNVEIL = 0.95;
export const TOSSED = 0.6;

const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
export const onCart = (c: { x: number; y: number; yaw: number }, p: Vec2): Vec2 => [placeX(c, p[0], p[1]), placeY(c, p[0], p[1])];
const placeX = (c: { x: number; yaw: number }, f: number, l: number) => c.x + Math.cos(c.yaw) * f - Math.sin(c.yaw) * l;
const placeY = (c: { y: number; yaw: number }, f: number, l: number) => c.y + Math.sin(c.yaw) * f + Math.cos(c.yaw) * l;

/**
 * Way from the ground next to the cart to the seat. One foot goes up, the body follows and turns, then he sits down.
 * Place in the frame of the cart, turn of the feet against the cart and height of the feet for `q` from 0 to 1.
 */
export function boarding(q: number, out: Boarding = { f: 0, l: 0, face: 0, up: 0 }): Boarding {
  const e = smoothstep((q - 0.14) / 0.62);
  out.f = lerp(DOOR[0], SEAT[0], e);
  out.l = lerp(DOOR[1], SEAT[1], e);
  out.face = (-Math.PI / 2) * (1 - smoothstep((q - 0.34) / 0.5));
  out.up = FLOOR * smoothstep((q - 0.26) / 0.3);
  return out;
}
export type Boarding = { f: number; l: number; face: number; up: number };

/** Where to stand at the bag and which way to look there. */
function atBag(c: CartState): { place: Vec2; look: number } {
  const place = onCart(c, BAG);
  const [x, y] = onCart(c, CLUBS);
  return { place, look: Math.atan2(y - place[1], x - place[0]) };
}

/** The parked cart from bumper to bumper. */
export const cartSolid = (c: Pick<CartState, "x" | "y" | "yaw">): Solid => slab(c.x, c.y, c.yaw, [-1.54, 1.43], [-0.74, 0.74], 0.12, 2.3);

/** On foot: starts and stops softly, looks where it goes and at the end where it should. */
function walk(world: HoleWorld, cart: CartState, from: Vec2, to: Vec2, startFace: number, endFace: number | null, armed: boolean, shot: Shot): Part[] {
  const [px, py] = world.hole.pin;
  const ways = world.ways.walk(from, to, [cartSolid(cart), disc(px, py, 0.05, 4)]).map((w) => new Track(w));
  // Where no way leads to the ball the film is cut, he is seen again on the other side.
  return ways.map((track, i) => {
    const last = i === ways.length - 1;
    const tail = i ? new Track(cutTo(track, 9)) : track;
    return stroll(tail, i ? tail.heading(0) : startFace, last ? endFace : null, armed, shot, i > 0);
  });
}
/** The last metres of a way. */
function cutTo(track: Track, length: number): Vec2[] {
  if (track.length <= length) return track.line;
  const from = track.length - length;
  const out: Vec2[] = [track.at(from)];
  for (let i = 1, s = 0; i < track.line.length; i++) {
    s += dist(track.line[i - 1], track.line[i]);
    if (s > from) out.push(track.line[i]);
  }
  return out;
}

const spot: Vec2 = [0, 0];
const step: Boarding = { f: 0, l: 0, face: 0, up: 0 };
function act(g: GolferState, what: Act, t: number, speed: number, up: number, board: number, armed = g.armed, capped = false): void {
  g.act = what;
  g.t = t;
  g.speed = speed;
  g.up = up;
  g.board = board;
  g.armed = armed;
  g.capped = capped;
}

function stroll(track: Track, startFace: number, endFace: number | null, armed: boolean, shot: Shot, cut: boolean): Part {
  const pace = 2.2 + Math.min(3.2, track.length * 0.14);
  const dur = Math.max(0.35, track.length / pace);
  const ease = Math.min(0.3, 0.35 / dur);
  return {
    act: "walk", dur, shot, cut,
    run(k, t, g) {
      // Constant pace with a short run-in and run-out.
      const s = (k < ease ? (k * k) / (2 * ease) : k > 1 - ease ? 1 - ease - ((1 - k) * (1 - k)) / (2 * ease) + 0 : k - ease / 2) / (1 - ease);
      const m = clamp(s, 0, 1) * track.length;
      track.at(m, spot);
      g.x = spot[0];
      g.y = spot[1];
      const way = track.length > 0.05 ? track.heading(m) : startFace;
      const left = track.length - m;
      g.face = turn(startFace, way, smoothstep(t / 0.28));
      if (endFace !== null) g.face = turn(g.face, endFace, smoothstep(1 - left / Math.min(1.1, track.length * 0.6 + 0.01)));
      act(g, "walk", m, pace, 0, 0, armed);
    },
  };
}

function stand(what: Act, dur: number, shot: Shot, change: Partial<GolferState>, cut = false): Part {
  return {
    act: what, dur, shot, cut,
    run(_, t, g) {
      Object.assign(g, change);
      act(g, what, t, 0, 0, 0, change.armed, change.capped);
    },
  };
}

/** At the bag, where he takes a club or puts it back. */
const atClubs = (what: "draw" | "stow", place: Vec2, face: number, capped: boolean, club?: ClubId): Part => {
  const dur = what === "draw" ? (capped ? DRAW_CAPPED : DRAW) : capped ? STOW_CAPPED : STOW;
  return stand(what, dur, what === "draw" ? "arrive" : "golfer", { x: place[0], y: place[1], face, armed: true, capped, ...(club && { club }) });
};

/** Along a track with a soft start or a soft stop. */
function drive(track: Track, a: number, b: number, from: "stop" | "roll", to: "stop" | "roll", startYaw: number, shot: Shot, cut = false): Part {
  const len = b - a;
  const top = Math.min(TOP_SPEED, 4 + len * 0.35);
  const ramps = (from === "stop" ? RAMP : 0) + (to === "stop" ? RAMP : 0);
  const cruise = Math.max(0, len / top - ramps / 2);
  const dur = cruise + ramps;
  const v = cruise > 0 ? top : len / Math.max(0.01, ramps / 2);
  const slow = from === "stop" ? RAMP : 0;
  /** Metres after `t` seconds. */
  const way = (t: number): number => {
    const q = Math.min(t, slow);
    const c = Math.min(t - q, cruise);
    const e = to === "roll" ? 0 : Math.max(0, t - q - c);
    return (v * q * q) / (2 * RAMP) + v * c + v * e - (v * e * e) / (2 * RAMP);
  };
  const speedAt = (t: number): number => (t < slow ? (v * t) / RAMP : t <= slow + cruise || to === "roll" ? v : Math.max(0, v * (1 - (t - slow - cruise) / RAMP)));
  return {
    act: "drive", dur, shot, cut,
    run(_, t, g, c) {
      const now = Math.min(t, dur);
      const at = a + Math.min(len, way(now));
      track.at(at, spot);
      c.x = spot[0];
      c.y = spot[1];
      const ahead = track.heading(at, 1.3);
      const bend = track.heading(at + 2, 1.3) - ahead;
      c.yaw = turn(startYaw, ahead, from === "stop" ? smoothstep(at / 3.2) : 1);
      c.steer = Math.atan2(Math.sin(bend), Math.cos(bend));
      c.speed = speedAt(now);
      c.roll = at;
      g.x = placeX(c, SEAT[0], SEAT[1]);
      g.y = placeY(c, SEAT[0], SEAT[1]);
      g.face = c.yaw;
      act(g, "ride", t, c.speed, FLOOR, 1, false);
    },
  };
}

function climb(cart: CartState, into: boolean, shot: Shot): Part {
  return {
    act: "climb", dur: into ? 1.05 : 0.95, shot,
    run(k, t, g, c) {
      const q = into ? k : 1 - k;
      const { f, l, face, up } = boarding(q, step);
      g.x = placeX(cart, f, l);
      g.y = placeY(cart, f, l);
      g.face = cart.yaw + face;
      Object.assign(c, cart);
      c.speed = 0;
      act(g, "climb", t, 0, up, q, false);
    },
  };
}

export type Plan = {
  world: HoleWorld;
  golfer: GolferState;
  cart: CartState;
  /** Next ball position and the direction the player will aim to. */
  ball: Vec2;
  yaw: number;
  club: ClubId;
  mood: Mood;
  covered?: Covered;
};
/** Whether a club has a headcover. Without an answer none of them has. */
export type Covered = (club: ClubId) => boolean;
const bare: Covered = () => false;

/** Where the cart is left for a ball. */
export const parkFor = (world: HoleWorld, ball: Vec2, yaw: number, cart: Vec2): Vec2 => {
  const k = world.surfaceAt(ball[0], ball[1]);
  // Greens of other holes may lie on the way, only the one with our pin counts.
  const byGreen = dist(ball, world.hole.pin) < (k === Surf.Green || k === Surf.Fringe ? 60 : 24);
  return byGreen && dist(ball, world.parking.green) > 4.5 ? world.parking.green : world.parkNear(ball, yaw, cart);
};

/** Where the golfer celebrates. After a chip from far away that still happens at the flag. */
export function atFlag(world: HoleWorld, g: { x: number; y: number }, heading: number): { x: number; y: number } {
  const [px, py] = world.hole.pin;
  if (dist([g.x, g.y], [px, py]) <= 5) return { x: g.x, y: g.y };
  const a = heading + Math.PI - 0.5;
  return { x: px + Math.cos(a) * 2.6, y: py + Math.sin(a) * 2.6 };
}

function finish(parts: Part[], golfer: GolferState, cart: CartState, usesCart: boolean): Trip {
  const end = { golfer: { ...golfer }, cart: { ...cart } };
  for (const p of parts) p.run(1, p.dur, end.golfer, end.cart);
  end.cart.speed = 0;
  return { parts, total: parts.reduce((s, p) => s + p.dur, 0), cart: usesCart, end };
}

/** Carts pull out forwards if there is room for it. */
function driveFrom(world: HoleWorld, c: CartState, to: Vec2): Track | null {
  const { ways } = world;
  const start: Vec2 = [c.x, c.y];
  for (const d of [3.5, 2]) {
    const nose: Vec2 = [c.x + Math.cos(c.yaw) * d, c.y + Math.sin(c.yaw) * d];
    const way = ways.free(start, nose) && ways.drive(nose, to);
    if (way) return new Track([start, ...way]);
  }
  const way = ways.drive(start, to);
  return way && new Track(way);
}

/** Way away from a place, as far as it goes in that direction. */
function driveOff(world: HoleWorld, c: CartState, goal: Vec2): Track {
  const start: Vec2 = [c.x, c.y];
  const { ways } = world;
  for (const apart of [32, 18, 9, 4]) {
    const end = ways.nearest(ways.regionOf(start), goal, start, apart);
    const track = end && driveFrom(world, c, end);
    if (track) return track;
  }
  return new Track([start, start]);
}

/** Way to a parking place, coming from about there. */
function driveIn(world: HoleWorld, from: Vec2, spot: Vec2): Track {
  const { ways } = world;
  for (const apart of [38, 26, 16, 9, 4]) {
    const start = ways.nearest(ways.regionOf(spot), from, spot, apart);
    const way = start && ways.drive(start, spot);
    if (way) return new Track(way);
  }
  return new Track([spot, spot]);
}
const yawAtEnd = (t: Track, otherwise: number) => (t.length > 0.5 ? t.heading(t.length, 1.3) : otherwise);

/** From the seat to the ball. */
function getOut(world: HoleWorld, cart: CartState, ball: Vec2, yaw: number, club: ClubId, covered: Covered): Part[] {
  const door = onCart(cart, DOOR);
  const { place: bag, look } = atBag(cart);
  const s = stance(ball, yaw, club);
  return [
    climb(cart, false, "arrive"),
    ...walk(world, cart, door, bag, cart.yaw - Math.PI / 2, look, false, "arrive"),
    atClubs("draw", bag, look, covered(club), club),
    ...walk(world, cart, bag, [s.x, s.y], look, s.face, true, "ball"),
  ];
}

/** Between two strokes. Short ways are walked, the cart follows only when it would otherwise be left behind. */
export function planTrip(plan: Plan): Trip {
  // The parts keep looking at the cart as it stands now, while the one that was handed over drives on.
  const p = { ...plan, cart: { ...plan.cart } };
  const { world, ball, yaw, club, mood, covered = bare } = p;
  const golfer = { ...p.golfer };
  const from: Vec2 = [golfer.x, golfer.y];
  const s = stance(ball, yaw, club);
  const to: Vec2 = [s.x, s.y];
  const far = dist(from, to);
  const parts: Part[] = [];
  if (mood !== 0) parts.push(stand(mood > 0 ? "cheer" : "sad", mood === 2 ? 1.5 : 1.15, "golfer", { x: from[0], y: from[1], mood }, far > 14));
  else if (far > 30) parts.push(stand("watch", 0.4, "golfer", { x: from[0], y: from[1], mood }, true));

  const spot = parkFor(world, ball, yaw, [p.cart.x, p.cart.y]);
  const left = dist([p.cart.x, p.cart.y], spot);
  // A cart that stands on top of the ball has to go in any case.
  if ((far < 34 || left < 14) && dist([p.cart.x, p.cart.y], ball) > 3.4) {
    parts.push(...walk(world, p.cart, from, to, golfer.face, s.face, true, "ball"));
    return finish(parts, golfer, p.cart, false);
  }

  const { place: bag, look } = atBag(p.cart);
  parts.push(
    ...walk(world, p.cart, from, bag, golfer.face, look, true, "golfer"),
    atClubs("stow", bag, look, covered(golfer.club)),
    ...walk(world, p.cart, bag, onCart(p.cart, DOOR), look, p.cart.yaw - Math.PI / 2, false, "golfer"),
    climb(p.cart, true, "cart"),
  );
  const track = driveFrom(world, p.cart, spot);
  // A long way is cut like in a film: driving off, then pulling in. The same where there is no way at all, for example to an island.
  const [off, on] = track ? [track, track] : [driveOff(world, p.cart, spot), driveIn(world, [p.cart.x, p.cart.y], spot)];
  if (track && track.length < 78) parts.push(drive(track, 0, track.length, "stop", "stop", p.cart.yaw, "cart"));
  else {
    parts.push(drive(off, 0, Math.min(off.length, 27), "stop", "roll", p.cart.yaw, "cart"));
    parts.push(drive(on, Math.max(0, on.length - 34), on.length, "roll", "stop", yawAtEnd(on, yaw), "arrive", true));
  }
  const parked: CartState = { x: spot[0], y: spot[1], yaw: yawAtEnd(on, yaw), speed: 0, steer: 0, roll: on.length };
  parts.push(...getOut(world, parked, ball, yaw, club, covered));
  return finish(parts, golfer, p.cart, true);
}

/** Pulls in at the tee of a new hole. */
export function planArrival(world: HoleWorld, origin: Vec2 | null, ball: Vec2, yaw: number, club: ClubId, covered: Covered = bare): Trip {
  const spot = world.parking.tee;
  const [x0, y0, x1, y1] = world.box;
  const from: Vec2 = origin
    ? [clamp(origin[0], x0 + 4, x1 - 4), clamp(origin[1], y0 + 4, y1 - 4)]
    : [spot[0] - Math.cos(yaw) * 40, spot[1] - Math.sin(yaw) * 40];
  const track = driveIn(world, from, spot);
  const run = Math.min(track.length, 38);
  const parked: CartState = { x: spot[0], y: spot[1], yaw: yawAtEnd(track, yaw), speed: 0, steer: 0, roll: track.length };
  const golfer: GolferState = { x: spot[0], y: spot[1], face: yaw, act: "ride", t: 0, club, speed: 0, mood: 0, back: 0 };
  const parts = [drive(track, track.length - run, track.length, "roll", "stop", parked.yaw, "arrive", true), ...getOut(world, parked, ball, yaw, club, covered)];
  return finish(parts, golfer, parked, true);
}

/** Leaves the green towards the next tee. Ends while the cart is still rolling. */
export function planDeparture(world: HoleWorld, golfer: GolferState, parked: CartState, next: Vec2, covered: Covered = bare): Trip {
  const cart = { ...parked };
  const from: Vec2 = [golfer.x, golfer.y];
  const { place: bag, look } = atBag(cart);
  const track = driveOff(world, cart, next);
  const parts = [
    ...walk(world, cart, from, bag, golfer.face, look, true, "golfer"),
    atClubs("stow", bag, look, covered(golfer.club)),
    ...walk(world, cart, bag, onCart(cart, DOOR), look, cart.yaw - Math.PI / 2, false, "golfer"),
    climb(cart, true, "cart"),
    drive(track, 0, Math.min(track.length, 30), "stop", "roll", cart.yaw, "cart"),
  ];
  return finish(parts, golfer, cart, true);
}

/** Writes the state at time t into the golfer and the cart and returns which part is running. */
export function playTrip(trip: Trip, t: number, g: GolferState, c: CartState): number {
  let rest = t;
  let index = 0;
  while (index < trip.parts.length - 1 && rest >= trip.parts[index].dur) rest -= trip.parts[index++].dur;
  const part = trip.parts[index];
  rest = clamp(rest, 0, part.dur);
  part.run(part.dur > 0 ? rest / part.dur : 1, rest, g, c);
  if (part.act !== "drive") c.speed = 0;
  return index;
}

export function endTrip(trip: Trip, g: GolferState, c: CartState): void {
  Object.assign(g, trip.end.golfer);
  Object.assign(c, trip.end.cart);
}

/**
 * What the golfer and the cart do between two strokes and between two holes: react, walk to the cart, get in,
 * drive, get out, take a club and walk to the ball. A trip is planned once and then only read by time,
 * so it can be skipped at any moment by jumping to its end.
 */
import { clubById, type ClubId, type ClubKind } from "./clubs.ts";
import { clamp, dist, smoothstep, type Vec2 } from "./geom.ts";
import { Track } from "./route.ts";
import { Surf } from "./surface.ts";
import type { HoleWorld } from "./world.ts";

export type Act = "idle" | "address" | "swing" | "watch" | "walk" | "climb" | "ride" | "stow" | "draw" | "cheer" | "sad" | "shrug" | "dance" | "triumph";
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
  /** 0 standing, 1 sitting. */
  sit?: number;
  /** False while the club is in the bag. */
  armed?: boolean;
};
export type CartState = { x: number; y: number; yaw: number; speed: number; steer: number; roll: number };

/** Where the feet stand: distance to the ball and how far it lies towards the target. */
export const STANCE: Record<"driver" | "iron" | "wedge" | "putter", { far: number; ahead: number }> = {
  driver: { far: 1.07, ahead: 0.1 },
  iron: { far: 0.9, ahead: 0.04 },
  wedge: { far: 0.8, ahead: 0 },
  putter: { far: 0.7, ahead: 0.04 },
};
export type Grip = keyof typeof STANCE;
const GRIPS: Record<ClubKind, Grip> = { wood: "driver", iron: "iron", wedge: "wedge", putter: "putter" };
export const gripOf = (id: ClubId): Grip => GRIPS[clubById(id).kind];

/** Right-handed player: stands to the left of the line and looks across it. */
export function stance(ball: Vec2, yaw: number, club: ClubId): { x: number; y: number; face: number } {
  const { far, ahead } = STANCE[gripOf(club)];
  const face = yaw - Math.PI / 2;
  return { x: ball[0] - Math.cos(face) * far - Math.cos(yaw) * ahead, y: ball[1] - Math.sin(face) * far - Math.sin(yaw) * ahead, face };
}

/** Which way the camera looks during a part of the trip. */
export type Shot = "golfer" | "cart" | "arrive" | "ball";
type Part = { act: string; dur: number; shot: Shot; cut?: boolean; run(k: number, t: number, g: GolferState, c: CartState): void };
export type Trip = { parts: Part[]; total: number; cart: boolean; end: { golfer: GolferState; cart: CartState } };

/** Seat and boarding places in the frame of the cart: forwards, to the left. */
const SEAT: Vec2 = [-0.3, 0.27];
const DOOR: Vec2 = [-0.25, 1.15];
const BAG: Vec2 = [-1.5, 0.75];
const FLOOR = 0.5;
const TOP_SPEED = 13;
const RAMP = 0.9;

const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
export function onCart(c: { x: number; y: number; yaw: number }, p: Vec2): Vec2 {
  return [c.x + Math.cos(c.yaw) * p[0] - Math.sin(c.yaw) * p[1], c.y + Math.sin(c.yaw) * p[0] + Math.cos(c.yaw) * p[1]];
}

/** On foot: starts and stops softly, looks where it goes and at the end where it should. */
function walk(world: HoleWorld, from: Vec2, to: Vec2, startFace: number, endFace: number | null, armed: boolean, shot: Shot): Part {
  const d = dist(from, to);
  const dry = d < 7 && [0.2, 0.4, 0.6, 0.8].every((k) => world.surfaceAt(from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k) !== Surf.Water);
  const track = new Track(dry ? [from, to] : world.walkingWay(from, to));
  const pace = 3.4 + Math.min(3.4, track.length * 0.13);
  const dur = Math.max(0.35, track.length / pace);
  const ease = Math.min(0.3, 0.35 / dur);
  return {
    act: "walk", dur, shot,
    run(k, t, g) {
      // Constant pace with a short run-in and run-out.
      const s = (k < ease ? (k * k) / (2 * ease) : k > 1 - ease ? 1 - ease - ((1 - k) * (1 - k)) / (2 * ease) + 0 : k - ease / 2) / (1 - ease);
      const m = clamp(s, 0, 1) * track.length;
      [g.x, g.y] = track.at(m);
      const way = track.length > 0.05 ? track.heading(m) : startFace;
      const left = track.length - m;
      g.face = turn(startFace, way, smoothstep(t / 0.28));
      if (endFace !== null) g.face = turn(g.face, endFace, smoothstep(1 - left / Math.min(1.1, track.length * 0.6 + 0.01)));
      Object.assign(g, { act: "walk", t: m, speed: pace, armed, up: 0, sit: 0 });
    },
  };
}

function stand(act: Act, dur: number, shot: Shot, change: Partial<GolferState>, cut = false): Part {
  return {
    act, dur, shot, cut,
    run(_, t, g) {
      Object.assign(g, { speed: 0, up: 0, sit: 0 }, change, { act, t });
    },
  };
}

/** Along a track with a soft start or a soft stop. */
function drive(track: Track, a: number, b: number, from: "stop" | "roll", to: "stop" | "roll", startYaw: number, shot: Shot, cut = false): Part {
  const len = b - a;
  const top = Math.min(TOP_SPEED, 4 + len * 0.35);
  const ramps = (from === "stop" ? RAMP : 0) + (to === "stop" ? RAMP : 0);
  const cruise = Math.max(0, len / top - ramps / 2);
  const dur = cruise + ramps;
  const v = cruise > 0 ? top : len / Math.max(0.01, ramps / 2);
  const place = (t: number): [number, number] => {
    let s = 0;
    let rest = t;
    if (from === "stop") {
      const q = Math.min(rest, RAMP);
      s += (v * q * q) / (2 * RAMP);
      rest -= q;
      if (rest <= 0) return [s, (v * q) / RAMP];
    }
    const c = Math.min(rest, cruise);
    s += v * c;
    rest -= c;
    if (rest <= 0 || to === "roll") return [s, v];
    return [s + v * rest - (v * rest * rest) / (2 * RAMP), Math.max(0, v * (1 - rest / RAMP))];
  };
  return {
    act: "drive", dur, shot, cut,
    run(_, t, g, c) {
      const [s, speed] = place(Math.min(t, dur));
      const at = a + Math.min(len, s);
      [c.x, c.y] = track.at(at);
      const way = track.heading(at, 1.3);
      c.yaw = turn(startYaw, way, from === "stop" ? smoothstep(at / 3.2) : 1);
      c.steer = Math.atan2(Math.sin(track.heading(at + 2, 1.3) - way), Math.cos(track.heading(at + 2, 1.3) - way));
      c.speed = speed;
      c.roll = at;
      [g.x, g.y] = onCart(c, SEAT);
      Object.assign(g, { face: c.yaw, act: "ride", t, speed, up: FLOOR, sit: 1, armed: false });
    },
  };
}

function climb(cart: CartState, into: boolean, shot: Shot): Part {
  return {
    act: "climb", dur: 0.55, shot,
    run(k, t, g, c) {
      const q = into ? k : 1 - k;
      const [a, b] = [onCart(cart, DOOR), onCart(cart, SEAT)];
      const e = smoothstep(q);
      g.x = a[0] + (b[0] - a[0]) * e;
      g.y = a[1] + (b[1] - a[1]) * e;
      Object.assign(c, cart, { speed: 0 });
      Object.assign(g, {
        face: turn(cart.yaw - Math.PI / 2, cart.yaw, e), act: "climb", t, speed: 0, armed: false,
        up: FLOOR * smoothstep(q * 1.3) + 0.12 * Math.sin(Math.min(1, q * 1.1) * Math.PI), sit: smoothstep((q - 0.35) / 0.6),
      });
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
};

const PARK = (world: HoleWorld, ball: Vec2, yaw: number, cart: Vec2): Vec2 => {
  const k = world.surfaceAt(ball[0], ball[1]);
  // Greens of other holes may lie on the way, only the one with our pin counts.
  const byGreen = dist(ball, world.hole.pin) < (k === Surf.Green || k === Surf.Fringe ? 60 : 24);
  return byGreen ? world.parking.green : world.parkNear(ball, yaw, cart);
};

function finish(parts: Part[], golfer: GolferState, cart: CartState, usesCart: boolean): Trip {
  const end = { golfer: { ...golfer }, cart: { ...cart } };
  for (const p of parts) p.run(1, p.dur, end.golfer, end.cart);
  end.cart.speed = 0;
  return { parts, total: parts.reduce((s, p) => s + p.dur, 0), cart: usesCart, end };
}

/** Carts pull out forwards, unless there is water or a green right in front of them. */
function nose(world: HoleWorld, c: CartState): Vec2 {
  for (const d of [3.5, 2, 0.8]) {
    const p: Vec2 = [c.x + Math.cos(c.yaw) * d, c.y + Math.sin(c.yaw) * d];
    if (world.waterDistance(p[0], p[1]) > 1.2 && world.distanceTo("green", p[0], p[1]) > 1.5) return p;
  }
  return [c.x, c.y];
}

/** From the seat to the ball. */
function getOut(world: HoleWorld, cart: CartState, ball: Vec2, yaw: number, club: ClubId): Part[] {
  const door = onCart(cart, DOOR);
  const bag = onCart(cart, BAG);
  const look = Math.atan2(onCart(cart, [-1.15, -0.2])[1] - bag[1], onCart(cart, [-1.15, -0.2])[0] - bag[0]);
  const s = stance(ball, yaw, club);
  return [
    climb(cart, false, "arrive"),
    walk(world, door, bag, cart.yaw - Math.PI / 2, look, false, "arrive"),
    stand("draw", 0.75, "arrive", { x: bag[0], y: bag[1], face: look, club, armed: true }),
    walk(world, bag, [s.x, s.y], look, s.face, true, "ball"),
  ];
}

/** Between two strokes. Short ways are walked, the cart follows only when it would otherwise be left behind. */
export function planTrip(p: Plan): Trip {
  const { world, ball, yaw, club, mood } = p;
  const golfer = { ...p.golfer };
  const from: Vec2 = [golfer.x, golfer.y];
  const s = stance(ball, yaw, club);
  const to: Vec2 = [s.x, s.y];
  const far = dist(from, to);
  const parts: Part[] = [];
  if (mood !== 0) parts.push(stand(mood > 0 ? "cheer" : "sad", mood === 2 ? 1.5 : 1.15, "golfer", { x: from[0], y: from[1], mood }, far > 14));
  else if (far > 30) parts.push(stand("watch", 0.4, "golfer", { x: from[0], y: from[1], mood }, true));

  const spot = PARK(world, ball, yaw, [p.cart.x, p.cart.y]);
  const left = dist([p.cart.x, p.cart.y], spot);
  if (far < 34 || left < 14) {
    parts.push(walk(world, from, to, golfer.face, s.face, true, "ball"));
    return finish(parts, golfer, p.cart, false);
  }

  const bag = onCart(p.cart, BAG);
  const look = Math.atan2(onCart(p.cart, [-1.15, -0.2])[1] - bag[1], onCart(p.cart, [-1.15, -0.2])[0] - bag[0]);
  parts.push(
    walk(world, from, bag, golfer.face, look, true, "golfer"),
    stand("stow", 0.5, "golfer", { x: bag[0], y: bag[1], face: look, armed: true }),
    walk(world, bag, onCart(p.cart, DOOR), look, p.cart.yaw - Math.PI / 2, false, "golfer"),
    climb(p.cart, true, "cart"),
  );
  const track = new Track([[p.cart.x, p.cart.y], ...world.drivingWay(nose(world, p.cart), spot)]);
  if (track.length < 78) parts.push(drive(track, 0, track.length, "stop", "stop", p.cart.yaw, "cart"));
  else {
    // A long way is cut like in a film: driving off, then pulling in.
    parts.push(drive(track, 0, 27, "stop", "roll", p.cart.yaw, "cart"));
    parts.push(drive(track, track.length - 34, track.length, "roll", "stop", p.cart.yaw, "arrive", true));
  }
  const parked: CartState = { x: spot[0], y: spot[1], yaw: track.heading(track.length, 1.3), speed: 0, steer: 0, roll: track.length };
  parts.push(...getOut(world, parked, ball, yaw, club));
  return finish(parts, golfer, p.cart, true);
}

/** Pulls in at the tee of a new hole. */
export function planArrival(world: HoleWorld, origin: Vec2 | null, ball: Vec2, yaw: number, club: ClubId): Trip {
  const spot = world.parking.tee;
  const [x0, y0, x1, y1] = world.box;
  const from: Vec2 = origin
    ? [clamp(origin[0], x0 + 4, x1 - 4), clamp(origin[1], y0 + 4, y1 - 4)]
    : [spot[0] - Math.cos(yaw) * 40, spot[1] - Math.sin(yaw) * 40];
  // Right behind the tee there may be a pond or the last green, then the cart comes from the side.
  const ways = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6].map((a) => () => {
    const [dx, dy] = [from[0] - spot[0], from[1] - spot[1]];
    const start: Vec2 = [spot[0] + dx * Math.cos(a) - dy * Math.sin(a), spot[1] + dx * Math.sin(a) + dy * Math.cos(a)];
    return new Track(world.drivingWay(start, spot));
  });
  const clear = (t: Track) => {
    for (let s = Math.max(0, t.length - 38); s < t.length; s += 1.5) {
      const [x, y] = t.at(s);
      const k = world.surfaceAt(x, y);
      if (k === Surf.Green || (k === Surf.Water && world.deckAt(x, y) === null)) return false;
    }
    return true;
  };
  let track = ways[0]();
  for (let i = 1; i < ways.length && !clear(track); i++) {
    const other = ways[i]();
    if (clear(other)) track = other;
  }
  if (track.length < 9) track = new Track([[spot[0] - Math.cos(yaw) * 14, spot[1] - Math.sin(yaw) * 14], spot]);
  const run = Math.min(track.length, 38);
  const parked: CartState = { x: spot[0], y: spot[1], yaw: track.heading(track.length, 1.3), speed: 0, steer: 0, roll: track.length };
  const golfer: GolferState = { x: spot[0], y: spot[1], face: yaw, act: "ride", t: 0, club, speed: 0, mood: 0, back: 0 };
  const parts = [drive(track, track.length - run, track.length, "roll", "stop", parked.yaw, "arrive", true), ...getOut(world, parked, ball, yaw, club)];
  return finish(parts, golfer, parked, true);
}

/** Leaves the green towards the next tee. Ends while the cart is still rolling. */
export function planDeparture(world: HoleWorld, golfer: GolferState, cart: CartState, next: Vec2): Trip {
  const from: Vec2 = [golfer.x, golfer.y];
  const bag = onCart(cart, BAG);
  const look = Math.atan2(onCart(cart, [-1.15, -0.2])[1] - bag[1], onCart(cart, [-1.15, -0.2])[0] - bag[0]);
  const [x0, y0, x1, y1] = world.box;
  const goal: Vec2 = [clamp(next[0], x0 + 4, x1 - 4), clamp(next[1], y0 + 4, y1 - 4)];
  let track = new Track([[cart.x, cart.y], ...world.drivingWay(nose(world, cart), goal)]);
  if (track.length < 10) track = new Track([[cart.x, cart.y], [cart.x + Math.cos(cart.yaw) * 24, cart.y + Math.sin(cart.yaw) * 24]]);
  const parts = [
    walk(world, from, bag, golfer.face, look, true, "golfer"),
    stand("stow", 0.45, "golfer", { x: bag[0], y: bag[1], face: look, armed: true }),
    walk(world, bag, onCart(cart, DOOR), look, cart.yaw - Math.PI / 2, false, "golfer"),
    climb(cart, true, "cart"),
    drive(track, 0, Math.min(track.length, 30), "stop", "roll", cart.yaw, "cart"),
  ];
  return finish(parts, golfer, cart, true);
}

/** Writes the state at time t into the golfer and the cart and returns the running part. */
export function playTrip(trip: Trip, t: number, g: GolferState, c: CartState): { part: Part; index: number } {
  let rest = t;
  let index = 0;
  while (index < trip.parts.length - 1 && rest >= trip.parts[index].dur) rest -= trip.parts[index++].dur;
  const part = trip.parts[index];
  rest = clamp(rest, 0, part.dur);
  part.run(part.dur > 0 ? rest / part.dur : 1, rest, g, c);
  if (part.act !== "drive") c.speed = 0;
  return { part, index };
}

export function endTrip(trip: Trip, g: GolferState, c: CartState): void {
  Object.assign(g, trip.end.golfer);
  Object.assign(c, trip.end.cart);
}

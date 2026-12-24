/**
 * Finding a way around a whole hole takes longer than one picture may take. So the ways that will be needed after a stroke
 * are looked for in a worker while the ball is still in the air. The game later plans the very same trip and finds the
 * answers in the memo of its hole. Should they not be there in time, it looks for them itself.
 */
import type { Vec2 } from "./geom.ts";
import type { Answers } from "./memo.ts";
import { BallSim, type Launch } from "./physics.ts";
import { advise, settle } from "./rules.ts";
import { atFlag, planArrival, planDeparture, planTrip, type CartState, type GolferState } from "./trip.ts";
import type { Grounds, Wind } from "./weather.ts";
import type { HoleWorld } from "./world.ts";

/** A stroke and everything that has a say in what comes after it. */
export type Stroke = {
  ground: Grounds;
  wind: Wind;
  ball: Vec2;
  launch: Launch;
  /** Where the ball goes back to when it is lost. */
  from: Vec2;
  heading: number;
  golfer: GolferState;
  cart: CartState;
  /** Tee of the next hole. */
  next: Vec2 | null;
};

export function afterStroke(world: HoleWorld, s: Stroke): Answers {
  world.ground = s.ground;
  world.wind = s.wind;
  const sim = new BallSim(world, s.ball, s.launch);
  while (!sim.done) sim.step();
  const { outcome, ball } = settle(world, sim, s.from);
  if (outcome === "holed") {
    if (s.next) planDeparture(world, { ...s.golfer, ...atFlag(world, s.golfer, s.heading) }, s.cart, s.next);
  } else {
    const { yaw, club } = advise(world, ball, world.surfaceAt(ball[0], ball[1]));
    planTrip({ world, golfer: s.golfer, cart: s.cart, ball, yaw, club, mood: 0 });
  }
  return world.memo.take();
}

/** Where the cart comes from: the last hole, or the clubhouse. */
export function cameFrom({ course, hole, house }: HoleWorld): Vec2 | null {
  const n = course.holes.indexOf(hole);
  return n > 0 ? course.holes[n - 1].pin : house ? [house.x, house.y] : null;
}

/** The ways needed at the beginning of a hole. */
export function atStart(world: HoleWorld): Answers {
  const tee = world.hole.line[0];
  const { yaw, club } = advise(world, tee, world.surfaceAt(tee[0], tee[1]));
  planArrival(world, cameFrom(world), tee, yaw, club);
  return world.memo.take();
}

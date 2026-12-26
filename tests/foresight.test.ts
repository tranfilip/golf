/** The worker has to find the same answers as the page would, and all of them, or the picture stands still while the page looks for them itself. */
import { describe, expect, it, vi } from "vitest";
import { clubById, clubChoice, isPutter } from "../src/game/clubs.ts";
import { afterStroke, atBall, atFirst } from "../src/game/foresight.ts";
import { dist, type Vec2 } from "../src/game/geom.ts";
import { BallSim } from "../src/game/physics.ts";
import { cupPutt, pinPower } from "../src/game/reach.ts";
import { advise, settle, strike, targetPower } from "../src/game/rules.ts";
import { Surf } from "../src/game/surface.ts";
import { parkFor, stance } from "../src/game/trip.ts";
import { CALM, groundIn } from "../src/game/weather.ts";
import { HoleWorld } from "../src/game/world.ts";
import { loadCourse } from "./helpers.ts";

const course = loadCourse("hodkovicky");
/** What goes to the worker and back is copied on the way. */
const sent = <T>(value: T): T => structuredClone(value);

/** All that the strip of clubs and the gauge ask for at this ball. */
function askAll(world: HoleWorld, ball: Vec2) {
  const lie = world.surfaceAt(...ball);
  return clubChoice(lie).map((id) => (id === "putter" ? { ...cupPutt(world, ball) } : pinPower(world, ball, lie, clubById(id))));
}
const numbers = (answers: ReturnType<typeof askAll>) => answers.map((a) => (typeof a === "number" ? a : [a.load, a.metres]));

describe("what the worker finds out about a ball", () => {
  it.each([["on the tee of a short hole", 1, null], ["next to the green", 0, [14, 6]], ["on the green", 0, [5, 2]]] as const)("%s is all the page asks for, and the same", (_, n, off) => {
    const [page, worker, alone] = [0, 1, 2].map(() => new HoleWorld(course, course.holes[n]));
    const { pin, line } = page.hole;
    const ball: Vec2 = off ? [pin[0] + off[0], pin[1] + off[1]] : line[0];
    for (const kind of ["clear", "rain"] as const) {
      page.ground = alone.ground = groundIn(kind);
      page.memo.learn(sent(atBall(worker, sent(page.ground), ball)));
      const search = vi.spyOn(BallSim.prototype, "step");
      const told = numbers(askAll(page, ball));
      expect(search).not.toHaveBeenCalled();
      search.mockRestore();
      expect(told).toEqual(numbers(askAll(alone, ball)));
    }
  });

  it.each([["on the tee", 0, null], ["on the tee of a short hole", 1, null], ["next to the green", 0, [8, 3]], ["on the green", 0, [5, 2]]] as const)("%s is enough for the first picture", (_, n, off) => {
    const [page, worker, alone] = [0, 1, 2].map(() => new HoleWorld(course, course.holes[n]));
    const { pin, line } = page.hole;
    const ball: Vec2 = off ? [pin[0] + off[0], pin[1] + off[1]] : line[0];
    const lie = page.surfaceAt(...ball);
    /** What the page looks up as soon as the hole is there. */
    const first = (world: HoleWorld) => {
      const club = clubById(advise(world, ball, lie).club);
      return [clubChoice(lie).includes("putter") && { ...cupPutt(world, ball) }.metres, targetPower(world, ball, lie, club, dist(ball, pin)), isPutter(club) || pinPower(world, ball, lie, club)];
    };
    page.ground = alone.ground = groundIn("rain");
    page.memo.learn(sent(atFirst(worker, sent(page.ground), ball)));
    const search = vi.spyOn(BallSim.prototype, "step");
    const told = first(page);
    expect(search).not.toHaveBeenCalled();
    search.mockRestore();
    expect(told).toEqual(first(alone));
  });

  it("is there after a stroke as well", () => {
    const [page, worker] = [0, 1].map(() => new HoleWorld(course, course.holes[0]));
    const [tee] = page.hole.line;
    page.ground = groundIn("clear");
    page.wind = CALM;
    const { yaw, club } = advise(page, tee, Surf.Tee);
    const launch = strike(page, tee, Surf.Tee, club, yaw, 1);
    const [x, y] = parkFor(page, tee, yaw, page.parking.tee);
    const golfer = { ...stance(tee, yaw, club), club, act: "swing", mood: 0, t: 0, back: 1, speed: 0, up: 0, board: 0, armed: true } as unknown as Parameters<typeof afterStroke>[1]["golfer"];
    const cart = { x, y, yaw, speed: 0, steer: 0, roll: 0 } as Parameters<typeof afterStroke>[1]["cart"];
    page.memo.learn(sent(afterStroke(worker, sent({ ground: page.ground, wind: page.wind, ball: tee, launch, from: tee, heading: yaw, golfer, cart, next: null }))));
    const sim = new BallSim(page, tee, launch);
    while (!sim.done) sim.step();
    const { ball } = settle(page, sim, tee);
    const search = vi.spyOn(BallSim.prototype, "step");
    askAll(page, ball);
    expect(search).not.toHaveBeenCalled();
    search.mockRestore();
  });
});

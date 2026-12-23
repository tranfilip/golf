import { create } from "zustand";
import { clearRound, isStarted, loadRound, recordBest, saveRound } from "@/lib/storage";
import { CLUBS, clubById, isPutter, type ClubId } from "./clubs";
import type { CourseData } from "./course/types";
import { dist, type Vec2 } from "./geom";
import { live, nowSeconds } from "./live";
import { BallSim, foresee, preview, type Preview } from "./physics";
import { advise, newRound, reactionTo, settle, strike, targetPower, type Outcome, type Round } from "./rules";
import { sound } from "./sound";
import { Surf, type SurfId } from "./surface";
import { buildTerrain, type Terrain } from "./terrain";
import { endTrip, planArrival, planDeparture, planTrip, stance, type Act, type Mood } from "./trip";
import { HoleWorld } from "./world";

/**
 * intro   camera flies over the hole while the cart pulls in
 * travel  golfer walks or drives to the ball
 * aim     player turns the shot
 * power   meter is running
 * swing   club is on its way down
 * flight  ball is moving
 * pause   ball has stopped, a short breath (and a message after a penalty)
 * holed   result of the hole is on screen
 * leave   golfer drives off to the next tee
 * done    round is over
 */
export type Phase = "loading" | "intro" | "travel" | "aim" | "power" | "swing" | "flight" | "pause" | "holed" | "leave" | "done";
/** Phases that a single tap ends. */
export const canSkip = (p: Phase) => p === "intro" || p === "travel" || p === "leave";
/** Length of the fly-over in seconds. */
export const INTRO_SECONDS = 4;
/** The screen is covered for this long while one hole is swapped for the next, in milliseconds. */
export const CURTAIN = 260;

type Game = {
  phase: Phase;
  error: boolean;
  course: CourseData | null;
  world: HoleWorld | null;
  terrain: Terrain | null;
  round: Round | null;
  lie: SurfId;
  club: ClubId;
  yaw: number;
  /** Where the shot is meant to end up; moves with the aim. */
  range: number;
  /** Meter reading that reaches the target. */
  mark: number;
  guide: Preview | null;
  outcome: Outcome | null;
  newBest: boolean;
  overview: boolean;
  /** Covers the scene while the next hole is put in place. */
  curtain: boolean;

  open(courseId: string): Promise<void>;
  close(): void;
  /** Ends the fly-over or a ride at once. */
  skip(): void;
  /** Called when the golfer has reached the ball, or when he has left the hole. */
  arrive(): void;
  turn(delta: number): void;
  changeClub(step: number): void;
  startMeter(): void;
  cancelMeter(): void;
  hit(power: number): void;
  /** The club meets the ball. */
  impact(): void;
  shotEnded(): void;
  resume(): void;
  nextHole(): void;
  restart(): void;
  toggleOverview(on?: boolean): void;
};

/** Clubs the player may choose from the current ground. */
export function clubChoice(lie: SurfId): ClubId[] {
  if (lie === Surf.Green) return ["putter", "sw", "pw"];
  const all = CLUBS.map((c) => c.id);
  if (lie === Surf.Tee) return all.filter((c) => c !== "putter");
  if (lie === Surf.Fringe || lie === Surf.Fairway || lie === Surf.Semi) return all;
  return all.filter((c) => c !== "driver" && c !== "putter");
}

let request = 0;

type Built = { courseId: string; n: number; world: HoleWorld; terrain: Terrain };
let ahead: Built | null = null;
function build(course: CourseData, n: number): Built {
  if (ahead?.courseId === course.id && ahead.n === n) return ahead;
  const world = new HoleWorld(course, course.holes[n]);
  return (ahead = { courseId: course.id, n, world, terrain: buildTerrain(world) });
}

export const useGame = create<Game>((set, get) => {
  const enter = (phase: Phase) => {
    live.since = nowSeconds();
    set({ phase });
  };

  const placeBall = (p: Vec2) => {
    const { world, terrain } = get();
    if (!world || !terrain) return;
    const z = terrain.heightAt(p[0], p[1]);
    live.ball = { x: p[0], y: p[1], z, ground: z };
    live.sim = null;
  };

  const ballPos = (): Vec2 => [live.ball.x, live.ball.y];

  /** Recomputes the drawn path for the current club and direction. */
  const refresh = () => {
    const { world, club, yaw, lie, range } = get();
    if (!world) return;
    const from = ballPos();
    const c = clubById(club);
    const goal: Vec2 = [from[0] + Math.cos(yaw) * range, from[1] + Math.sin(yaw) * range];
    const mark = targetPower(world, from, lie, c, goal);
    const guide = preview(world, from, strike(world, from, lie, club, yaw, mark));
    live.landing = isPutter(c) ? null : guide.land;
    set({ mark, guide });
  };

  /** Gets everything ready for the next stroke. */
  const address = () => {
    const { world } = get();
    if (!world) return;
    const from = ballPos();
    const lie = world.surfaceAt(from[0], from[1]);
    const a = advise(world, from, lie);
    live.heading = a.yaw;
    live.lift = 0;
    set({ lie, club: a.club, yaw: a.yaw, range: dist(from, a.target), outcome: null, overview: false });
    refresh();
  };

  const pose = (act: Act, mood: Mood = 0) => Object.assign(live.golfer, { act, mood, t: 0, back: 0, speed: 0, up: 0, sit: 0, armed: true });

  /** Golfer at the ball, ready to swing. */
  const takeStance = () => {
    const { yaw, club } = get();
    pose("address");
    Object.assign(live.golfer, { club, ...stance(ballPos(), yaw, club) });
    live.trip = null;
    enter("aim");
  };

  /** `origin` is the place the cart comes from, null when the round begins. */
  const loadHole = (round: Round, origin: Vec2 | null) => {
    const { course } = get();
    if (!course) return;
    const { world, terrain } = build(course, round.scores.length);
    const { hole } = world;
    // Course data may have been regenerated since the round was saved.
    const b = round.ball;
    if (b && (world.isOut(b[0], b[1]) || world.surfaceAt(b[0], b[1]) === Surf.Water)) round = { ...round, ball: null };
    set({ world, terrain, round, outcome: null });
    placeBall(round.ball ?? hole.line[0]);
    address();
    const { yaw, club } = get();
    if (round.ball) {
      const lie = world.surfaceAt(round.ball[0], round.ball[1]);
      const spot = lie === Surf.Green || lie === Surf.Fringe ? world.parking.green : world.parkNear(round.ball, yaw, world.parking.tee);
      Object.assign(live.cart, { x: spot[0], y: spot[1], yaw, speed: 0, steer: 0, roll: 0 });
      return takeStance();
    }
    const from = origin ?? (world.house ? ([world.house.x, world.house.y] as Vec2) : null);
    live.trip = planArrival(world, from, ballPos(), yaw, club);
    enter("intro");
    // The cart comes into view just as the camera reaches the tee.
    live.tripAt = live.since + INTRO_SECONDS - live.trip.parts[0].dur;
  };

  /** Swaps the holes behind a closed curtain. */
  const change = (round: Round, origin: Vec2 | null) => {
    const ticket = request;
    set({ curtain: true });
    setTimeout(() => {
      if (ticket !== request) return;
      loadHole(round, origin);
      // Two frames later the new hole has been drawn at least once.
      requestAnimationFrame(() => requestAnimationFrame(() => set({ curtain: false })));
    }, CURTAIN);
  };

  return {
    phase: "loading",
    error: false,
    course: null,
    world: null,
    terrain: null,
    round: null,
    lie: Surf.Tee,
    club: "driver",
    yaw: 0,
    range: 100,
    mark: 1,
    guide: null,
    outcome: null,
    newBest: false,
    overview: false,
    curtain: false,

    async open(courseId) {
      const ticket = ++request;
      set({ phase: "loading", error: false, course: null, world: null, terrain: null, round: null, newBest: false, curtain: false });
      try {
        const res = await fetch(`/courses/${courseId}.json`);
        if (!res.ok) throw new Error(String(res.status));
        const course = (await res.json()) as CourseData;
        if (ticket !== request) return;
        set({ course });
        const saved = loadRound(courseId, course.holes.length);
        // Let the loading screen paint before the terrain is computed.
        await new Promise((r) => setTimeout(r, 30));
        if (ticket !== request) return;
        const round = saved ?? newRound(courseId);
        loadHole(round, round.scores.length ? course.holes[round.scores.length - 1].pin : null);
      } catch {
        if (ticket === request) set({ error: true });
      }
    },

    close() {
      request++;
      ahead = null;
      live.sim = live.trip = live.pending = live.fate = null;
      set({ phase: "loading", curtain: false, course: null, world: null, terrain: null, round: null, guide: null });
    },

    skip() {
      const { phase } = get();
      if (canSkip(phase)) get().arrive();
    },

    arrive() {
      const { phase, round, world, curtain } = get();
      if (phase === "leave") {
        if (round && world && !curtain) change(round, world.hole.pin);
        return;
      }
      if (phase !== "intro" && phase !== "travel") return;
      if (live.trip) endTrip(live.trip, live.golfer, live.cart);
      takeStance();
    },

    turn(delta) {
      if (get().phase !== "aim") return;
      const yaw = get().yaw + delta;
      live.heading = yaw;
      set({ yaw });
      refresh();
    },

    changeClub(step) {
      const { phase, club, lie, world } = get();
      if (phase !== "aim" || !world) return;
      const list = clubChoice(lie);
      const at = Math.max(0, list.indexOf(club));
      const next = list[(at + step + list.length) % list.length];
      sound.tick();
      set({ club: next });
      refresh();
    },

    startMeter() {
      if (get().phase !== "aim") return;
      live.meterStart = nowSeconds();
      set({ overview: false });
      enter("power");
    },

    cancelMeter() {
      if (get().phase === "power") enter("aim");
    },

    hit(power) {
      const { phase, world, club, yaw, lie, round } = get();
      if (phase !== "power" || !world || !round) return;
      const from = ballPos();
      const luck = Math.random() * 2 - 1;
      live.pending = strike(world, from, lie, club, yaw, Math.max(0.02, power), luck);
      live.fate = foresee(world, from, live.pending);
      live.heading = yaw;
      pose("swing");
      live.golfer.back = power;
      enter("swing");
      live.swungAt = live.since;
    },

    impact() {
      const { phase, world, club, lie } = get();
      if (phase !== "swing" || !world || !live.pending) return;
      live.sim = new BallSim(world, ballPos(), live.pending);
      live.pending = null;
      sound.hit(club, live.golfer.back, lie);
      enter("flight");
    },

    shotEnded() {
      const { world, round, course } = get();
      const sim = live.sim;
      if (!world || !round || !course || !sim) return;
      const from: Vec2 = round.ball ?? world.hole.line[0];
      const r = settle(world, sim, from);
      const strokes = round.strokes + r.strokes;
      live.sim = null;
      if (r.outcome === "holed") {
        const scores = [...round.scores, strokes];
        const next: Round = { ...round, scores, strokes: 0, ball: null };
        set({ round: next, outcome: "holed" });
        if (scores.length === course.holes.length) {
          set({ newBest: recordBest(course.id, scores.reduce((a, b) => a + b, 0)) });
          clearRound(course.id);
        } else saveRound(next);
        enter("pause");
        return;
      }
      const next: Round = { ...round, strokes, ball: r.ball };
      saveRound(next);
      set({ round: next, outcome: r.outcome });
      enter("pause");
    },

    /** Called when the short pause after a shot is over. */
    resume() {
      const { phase, outcome, round, world, course, lie } = get();
      if (phase !== "pause" || !round || !world || !course || !outcome) return;
      const { golfer, cart } = live;
      if (outcome === "holed") {
        const n = round.scores.length - 1;
        const over = round.scores[n] - course.holes[n].par;
        const [px, py] = world.hole.pin;
        // After a chip from far away the celebration still happens at the flag.
        if (Math.hypot(golfer.x - px, golfer.y - py) > 5) {
          const a = live.heading + Math.PI - 0.5;
          Object.assign(golfer, { x: px + Math.cos(a) * 2.6, y: py + Math.sin(a) * 2.6 });
        }
        // Beside the flag, not behind it.
        golfer.face = Math.atan2(py - golfer.y, px - golfer.x) + 1.2;
        pose("dance", over < 0 ? 2 : over === 0 ? 1 : -1);
        enter("holed");
        const next = round.scores.length;
        // The next hole is prepared while the player reads the result.
        if (next < course.holes.length) {
          const ticket = request;
          setTimeout(() => ticket === request && build(course, next), 700);
        }
        return;
      }
      const mood = reactionTo(world, outcome, [live.ball.x, live.ball.y], lie, live.fate?.cupAt != null);
      if (round.ball) placeBall(round.ball);
      address();
      const { yaw, club } = get();
      live.trip = planTrip({ world, golfer, cart, ball: ballPos(), yaw, club, mood });
      enter("travel");
      live.tripAt = live.since;
    },

    nextHole() {
      const { round, course, phase, world } = get();
      if (phase !== "holed" || !round || !course || !world) return;
      if (round.scores.length >= course.holes.length) {
        pose("dance", 2);
        return enter("done");
      }
      live.trip = planDeparture(world, live.golfer, live.cart, course.holes[round.scores.length].line[0]);
      enter("leave");
      live.tripAt = live.since;
    },

    restart() {
      const { course } = get();
      if (!course) return;
      clearRound(course.id);
      request++;
      set({ newBest: false });
      change(newRound(course.id), null);
    },

    toggleOverview(on) {
      if (get().phase !== "aim") return;
      set({ overview: on ?? !get().overview });
    },
  };
});

export { isStarted };

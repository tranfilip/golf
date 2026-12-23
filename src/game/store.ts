import { create } from "zustand";
import { clearRound, isStarted, loadRound, recordBest, saveRound } from "@/lib/storage";
import { CLUBS, clubById, isPutter, type ClubId } from "./clubs";
import type { CourseData } from "./course/types";
import { dist, type Vec2 } from "./geom";
import { live, nowSeconds } from "./live";
import { BallSim, preview, type Preview } from "./physics";
import { advise, newRound, settle, strike, targetPower, type Outcome, type Round } from "./rules";
import { sound } from "./sound";
import { Surf, type SurfId } from "./surface";
import { buildTerrain, type Terrain } from "./terrain";
import { HoleWorld } from "./world";

/**
 * intro   camera flies over the hole
 * aim     player turns the shot
 * power   meter is running
 * flight  ball is moving
 * pause   ball has stopped, a short breath (and a message after a penalty)
 * holed   result of the hole is on screen
 * done    round is over
 */
export type Phase = "loading" | "intro" | "aim" | "power" | "flight" | "pause" | "holed" | "done";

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

  open(courseId: string): Promise<void>;
  close(): void;
  skipIntro(): void;
  turn(delta: number): void;
  changeClub(step: number): void;
  startMeter(): void;
  cancelMeter(): void;
  hit(power: number): void;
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

  const loadHole = (round: Round) => {
    const { course } = get();
    if (!course) return;
    const hole = course.holes[round.scores.length];
    const world = new HoleWorld(course, hole);
    const terrain = buildTerrain(world);
    // Course data may have been regenerated since the round was saved.
    const b = round.ball;
    if (b && (world.isOut(b[0], b[1]) || world.surfaceAt(b[0], b[1]) === Surf.Water)) round = { ...round, ball: null };
    set({ world, terrain, round, outcome: null });
    placeBall(round.ball ?? hole.line[0]);
    address();
    enter(round.ball ? "aim" : "intro");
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

    async open(courseId) {
      const ticket = ++request;
      set({ phase: "loading", error: false, course: null, world: null, terrain: null, round: null, newBest: false });
      try {
        const res = await fetch(`/courses/${courseId}.json`);
        if (!res.ok) throw new Error(String(res.status));
        const course = (await res.json()) as CourseData;
        if (ticket !== request) return;
        set({ course });
        const saved = loadRound(courseId, course.holes.length);
        // Let the loading screen paint before the terrain is computed.
        await new Promise((r) => setTimeout(r, 30));
        if (ticket === request) loadHole(saved ?? newRound(courseId));
      } catch {
        if (ticket === request) set({ error: true });
      }
    },

    close() {
      request++;
      live.sim = null;
      set({ phase: "loading", course: null, world: null, terrain: null, round: null, guide: null });
    },

    skipIntro() {
      if (get().phase === "intro") enter("aim");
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
      live.sim = new BallSim(world, from, strike(world, from, lie, club, yaw, Math.max(0.02, power), luck));
      live.heading = yaw;
      sound.hit(club, power, lie);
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
      const { phase, outcome, round } = get();
      if (phase !== "pause" || !round) return;
      if (outcome === "holed") return enter("holed");
      if (round.ball) placeBall(round.ball);
      address();
      enter("aim");
    },

    nextHole() {
      const { round, course, phase } = get();
      if (phase !== "holed" || !round || !course) return;
      if (round.scores.length >= course.holes.length) return enter("done");
      loadHole(round);
    },

    restart() {
      const { course } = get();
      if (!course) return;
      clearRound(course.id);
      set({ newBest: false });
      loadHole(newRound(course.id));
    },

    toggleOverview(on) {
      if (get().phase !== "aim") return;
      set({ overview: on ?? !get().overview });
    },
  };
});

export { isStarted };

import { create } from "zustand";
import { useSettings } from "@/lib/settings";
import { course as opened, lookForNew, takeNew } from "@/lib/version";
import { gate } from "@/lib/account/gate";
import { saveNow, saveSoon, warmUp } from "@/lib/account/save";
import { report } from "@/lib/report/trap";
import { clearRound, countRound, isLearning, isStarted, loadRound, loadWritten, recordBest, recordRound, saveLast, saveRound } from "@/lib/storage";
import { trophies } from "@/lib/trophies";
import { useWardrobe } from "@/lib/wardrobe";
import { clubById, clubChoice, isPutter, puttSwing, type ClubId } from "./clubs";
import type { CourseData } from "./course/types";
import { DAYLIGHT, DAYTIMES, lightAt, lightOf, timeOf, type Daytime, type Light } from "./daylight";
import { knownWeather, weatherAt } from "./forecast";
import { cameFrom } from "./foresight";
import { dist, type Vec2 } from "./geom";
import { diary, type Written } from "./log";
import { holdClock, live, nowSeconds } from "./live";
import { finishLoading, loaded, startLoading, stepsDone } from "./loading";
import { isCapped } from "./outfit";
import { BallSim, Foresight, preview, type Launch, type Preview } from "./physics";
import { courseUrl, lookAhead, lookAround, makeAhead, prepare, stockUp, type Place, type Ready } from "./prepare";
import { cupPutt, lengths, pinPower } from "./reach";
import { advise, count, cupPower, isFeat, isGimme, moveAim, newRound, onGreen, playOut, puttAim, reactionTo, rollLuck, roundWind, scoreKey, settle, sizeUpStroke, strike, tapIn, targetPower, type Outcome, type Round } from "./rules";
import { sound } from "./sound";
import { rhythmOf } from "./stroke";
import { BREATH } from "./strokeconfig";
import { Surf, type SurfId } from "./surface";
import type { Terrain } from "./terrain";
import { inventedWind, rulesOf, weatherOver, windOver } from "./themes";
import { atFlag, endTrip, parkFor, planArrival, planDeparture, planTrip, stance, type Act, type Mood } from "./trip";
import { footingAt } from "./footing";
import { CALM, groundIn, PRESETS, type Weather, type WeatherKind, type Wind } from "./weather";
import { CLOCK_SECONDS, LOADING_WAIT_SECONDS } from "./weatherconfig";
import type { HoleWorld } from "./world";

/**
 * intro   camera flies over the hole while the cart pulls in
 * travel  golfer walks or drives to the ball
 * aim     player turns the shot and picks a club
 * line    aiming line swings to the sides until it is stopped
 * locked  the line has stopped, for a moment the bar shows where
 * power   gauge is running
 * tap     a ball right next to the hole is about to be tapped in, nobody has to do anything
 * swing   club is on its way down
 * flight  ball is moving
 * pause   ball has stopped, a short breath (and a message after a penalty)
 * holed   result of the hole is on screen
 * leave   golfer drives off to the next tee
 * done    round is over
 */
export type Phase = "loading" | "intro" | "travel" | "aim" | "line" | "locked" | "power" | "tap" | "swing" | "flight" | "pause" | "holed" | "leave" | "done";
/** The player stands over the ball. */
export const isAiming = (p: Phase) => p === "aim" || p === "line" || p === "locked" || p === "power";
/** Seconds the golfer needs to settle over a ball that is tapped in. */
export const TAP_SECONDS = 0.7;
/** Phases that a single tap ends. */
export const canSkip = (p: Phase) => p === "intro" || p === "travel" || p === "leave";
/** Length of the fly-over in seconds. */
export const INTRO_SECONDS = 4;
/** The screen is covered for at least this long while one hole is swapped for the next, in milliseconds. */
export const CURTAIN = 260;
/** The ball on the loading screen gets this long to roll up to the hole and drop into it before the hole is shown, in milliseconds. */
const FILL = 600;
/** A hole is shown when all of it is ready, however long that takes. Only when nothing at all has happened for this many milliseconds it is shown as it is. */
const STUCK = 8000;
const LOOK = 500;
/** Milliseconds that the page works on the ground of a hole before it takes a breath, behind the loading screen or the curtain. */
const SURVEY = 6;
/** So much of the flight is worked out ahead in one picture while the club comes down: milliseconds, and steps of the simulation between two looks at the clock. */
const PONDER = { time: 1, steps: 12 };
/** Milliseconds after the golfer has reached the first ball of a hole until the next hole is made. */
const AHEAD_AFTER = 900;
/** Milliseconds after a shot until it is saved that it is over. */
const KEEP_AFTER = 160;

type Game = {
  phase: Phase;
  error: boolean;
  course: CourseData | null;
  /** The hole with everything that can be seen of it. `world` and `terrain` are parts of it. */
  place: Place | null;
  world: HoleWorld | null;
  terrain: Terrain | null;
  round: Round | null;
  /** The real round, put aside while the player only tries things. `round` is a copy then, which nobody counts or saves. */
  kept: Round | null;
  /** Light and weather over the course. The scene runs softly from one to the next. */
  light: Light;
  weather: Weather;
  /** Wind on this hole, the real one or the one the game has made up. */
  wind: Wind;
  lie: SurfId;
  club: ClubId;
  /** Club that fits the distance. */
  tip: ClubId;
  /** Where the aiming line was stopped: 0 in the middle, 1 far left, −1 far right. */
  sway: number;
  /** Where the shot is meant to end up; moves with the aim. */
  range: number;
  /** Metres to the hole. That is what a putt at 100 % is made for. Less where no putt gets there. */
  putt: number;
  /** Gauge reading that stops the ball at the hole, see `live.mark`. */
  mark: number;
  /** Length of the last shot and what is left to the pin, in metres. */
  shot: { length: number; left: number } | null;
  outcome: Outcome | null;
  newBest: boolean;
  overview: boolean;
  /** The golfer finishes the hole on his own, from the moment he bends over the ball until it is in. */
  auto: boolean;
  /** Covers the scene while the next hole is put in place. */
  curtain: boolean;
  /** Whether there has been a picture of this hole yet. Until then the clock stands still. */
  drawn: boolean;
  /** One of the first rounds of this player, in which the hints next to the controls are shown. */
  learning: boolean;

  open(courseId: string): Promise<void>;
  close(): void;
  /** Called when the hole has been drawn: from now on everything runs smoothly. */
  show(): void;
  /** Ends the fly-over or a ride at once. */
  skip(): void;
  /** Called when the golfer has reached the ball, or when he has left the hole. */
  arrive(): void;
  /** Turns the shot. Cheap enough for every move of a finger, the way of the ball follows with the next picture. */
  turn(delta: number): void;
  /** Works out the way of the ball for the direction the player has turned to. */
  renew(): void;
  /** Moves the point that shows the direction of a putt away from the ball or closer. The power has nothing to do with it. As cheap as `turn`. */
  stretch(step: number): void;
  changeClub(step: number): void;
  pickClub(club: ClubId): void;
  /** Sets the aiming line swinging. */
  startStroke(): void;
  /** Back to aiming. Possible only until the direction is locked. */
  cancelStroke(): void;
  lockDirection(sway: number): void;
  /** Called when the stopped line has been looked at long enough. */
  startPower(): void;
  /** Way of the ball if the aiming line stopped at `sway` now. */
  look(sway: number): Preview | null;
  hit(power: number): void;
  /** Finishes the hole from a short distance. */
  tapIn(): void;
  /** Called with every picture while the club comes down: a little of what has to be known when it meets the ball. */
  ponder(): void;
  /** The club meets the ball. */
  impact(): void;
  shotEnded(): void;
  resume(): void;
  nextHole(): void;
  restart(): void;
  /** Puts the ball somewhere on the hole for strokes that do not count. After each of them it comes back to this place. */
  practise(spot: Vec2): void;
  /** Back to the real round, just as it was. */
  endPractice(): void;
  toggleOverview(on?: boolean): void;
};

let request = 0;
/** What the weather service has said about the open course. The last answer holds until there is a newer one. */
let real: Weather | null = null;
let clock: ReturnType<typeof setInterval> | undefined;
/** Seconds the golfer looks at a newly picked club before he takes its cover off. Whoever leafs through the bag does not keep him busy. */
const HESITATES = 0.16;
/** Whether the player has given this club a headcover. */
const covered = (club: ClubId) => isCapped(club) && useWardrobe.getState().outfit.covers[club].id !== "none";
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/**
 * What would otherwise be fetched in the middle of a hole, when it is needed for the first time: the code for the next hole, and
 * the letters. A browser fetches a font only when it has to write with it, and one with Czech letters only for the first of those.
 */
const rest = (): Promise<unknown> => Promise.allSettled([import("@/scene/ahead"), warmUp(), ...[...(globalThis.document?.fonts ?? [])].map((font) => font.load())]);

/** Weather that the ground of the hole is in. The sky may have changed since. */
let underfoot: WeatherKind = "clear";

/** Where a stroke that does not count is made from. */
let practice: Vec2 = [0, 0];

/** The hole that is being played or prepared. On the home page it is the one that would be played, see `foresee`. */
let ahead: { course: CourseData; n: number; time: Daytime; place: Promise<Ready> } | null = null;
/** The one after that, which the worker makes in the meantime, and the time of the day it is made for. */
let early: { courseId: string; n: number; time: Daytime } | null = null;
function begin(course: CourseData, n: number, time: Daytime): Promise<Ready> {
  // Nobody looks at the bar before the course is open.
  const mine = { course, n, time, place: prepare(course, n, time, (share) => ahead === mine && opened.open && !useGame.getState().place && loaded("hole", share)) };
  // Whoever tries again after a failure must not get the same failure.
  mine.place.catch(() => ahead === mine && (ahead = null));
  ahead = mine;
  return mine.place;
}
function ready(course: CourseData, n: number): Promise<Ready> {
  if (ahead?.course === course && ahead.n === n) return ahead.place;
  // The sun may have gone on since, but what is there already is there at once.
  return begin(course, n, early?.courseId === course.id && early.n === n ? early.time : timeOf(useGame.getState().light));
}

async function courseData(id: string): Promise<CourseData> {
  const res = await fetch(courseUrl(id));
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

/** Sky over a course as it was picked in the settings, or as it really is as far as anybody knows. */
function skyOver(course: CourseData, real: Weather | null): { light: Light; weather: Weather } {
  const { realWeather, daytime, weather: picked } = useSettings.getState();
  const [lon, lat] = course.origin;
  return {
    // Without an answer from the service it is a clear day, whatever the clock says.
    light: !realWeather ? lightOf(daytime) : real ? lightAt(new Date(), lat, lon) : DAYLIGHT,
    weather: weatherOver(rulesOf(course), realWeather ? (real ?? PRESETS.clear) : PRESETS[picked], realWeather),
  };
}

/**
 * On the home page: has the hole made that this player would play on a course. `open` finds all of it here.
 * The graphics chip gets nothing of it before that.
 * @param quiet waits for a moment in which the page has nothing to do
 */
export async function foresee(courseId: string, quiet: () => Promise<void>, gone: () => boolean): Promise<void> {
  const over = () => gone() || opened.open;
  await stockUp();
  if (over()) return;
  const course = ahead?.course.id === courseId ? ahead.course : await courseData(courseId);
  if (over()) return;
  const sky = skyOver(course, useSettings.getState().realWeather ? await weatherAt(course.id, course.origin) : null);
  if (over()) return;
  const round = loadRound(courseId, course.holes.length);
  const n = round?.scores.length ?? 0;
  const time = timeOf(sky.light);
  const made = await (ahead?.course === course && ahead.n === n && ahead.time === time ? ahead.place : begin(course, n, time));
  if (over()) return;
  await made.look(groundIn(sky.weather.kind, course.theme), round?.ball ?? null);
  await quiet();
  if (over()) return;
  // Its shapes, one at a time. The hole itself is put together behind the loading screen: that cannot be split up, and the cards would wait for it.
  const { thingsOf } = await import("@/scene/groundwork");
  const things = thingsOf(made.parts);
  do await quiet();
  while (!over() && !things.next().done);
}

export const useGame = create<Game>((set, get) => {
  const enter = (phase: Phase) => {
    live.since = nowSeconds();
    set({ phase });
  };

  const placeBall = (p: Vec2) => {
    const { world, terrain } = get();
    if (!world || !terrain) return;
    const z = terrain.topAt(p[0], p[1]);
    live.ball = { x: p[0], y: p[1], z, ground: z };
    live.sim = null;
  };

  const ballPos = (): Vec2 => [live.ball.x, live.ball.y];
  /** The same for whoever only looks at it and does not keep it. The next call writes over it. */
  const ballHere = (): Vec2 => {
    here[0] = live.ball.x;
    here[1] = live.ball.y;
    return here;
  };
  const here: Vec2 = [0, 0];
  /** Where a putt is aimed at, see `live.target`. */
  const goal: Vec2 = [0, 0];

  /** Way of the ball while the line swings. Always written into the same place, like the one in `live`. */
  let swung: Preview | null = null;
  /** Way of the ball with the aiming line stopped at `sway`, without wind and luck. */
  const plan = (power: number, sway: number, out: Preview | null): Preview | null => {
    const { world, club, lie } = get();
    const from = ballHere();
    return world && preview(world, from, strike(world, from, lie, club, live.yaw, power, sway), out ?? undefined);
  };

  /** Recomputes the drawn path for the current club and direction. */
  const refresh = () => {
    const { world, club, lie, range } = get();
    if (!world) return;
    const { yaw } = live;
    const from = ballHere();
    const c = clubById(club);
    const putting = isPutter(c);
    live.power = targetPower(world, from, lie, c, range);
    // The strip of clubs shows the length of a putt even while another club is chosen.
    if (clubChoice(lie).includes("putter")) {
      live.aim = onGreen(world, from, yaw, live.wish);
      const { load, metres } = cupPutt(world, from);
      live.load = load;
      // Not rounded, or the club could show another length than the flag.
      if (metres !== get().putt) set({ putt: metres });
    }
    live.target = null;
    if (putting) {
      goal[0] = from[0] + Math.cos(yaw) * live.aim;
      goal[1] = from[1] + Math.sin(yaw) * live.aim;
      live.target = goal;
    }
    live.mark = putting ? cupPower(world, from) : pinPower(world, from, lie, c);
    live.guide = plan(live.power, 0, live.guide)!;
    live.landing = putting ? null : live.guide.land;
    live.stale = false;
    live.labels.carry?.();
  };

  const snowy = () => get().weather.snow > 0.1;

  /** Lets the weather act on the hole. Never while a stroke is on its way, the ball must meet what the player has seen. */
  const settleWeather = () => {
    const { world, round, weather } = get();
    if (!world || !round) return;
    underfoot = weather.kind;
    world.ground = soil(world.course);
    world.wind = windOver(world.rules, weather.wind ?? inventedWind(world.course, roundWind(round)));
    // What the player reads is the wind around the ball.
    set({ wind: { ...world.wind, speed: world.wind.speed * world.gust(live.ball.z) } });
  };

  /** What the ball will meet on this course in the weather that there is now. */
  const soil = (course: CourseData) => groundIn(get().weather.kind, course.theme);

  /** Sky as it is over the course right now or as it was picked in the settings. */
  const setSky = () => {
    const { course, phase, light: old, weather: was } = get();
    if (!course) return;
    const { light, weather } = skyOver(course, real);
    if (DAYTIMES.some((t) => Math.abs(light[t] - old[t]) > 1e-4)) set({ light });
    if (weather === was) return;
    set({ weather });
    if (phase !== "intro" && phase !== "travel" && phase !== "aim") return;
    settleWeather();
    refresh();
  };

  /** Looks up the weather when it is wanted and not known well enough. */
  const askSky = async (course: CourseData) => {
    if (!useSettings.getState().realWeather) return setSky();
    const known = knownWeather(course.id);
    if (known) {
      if (JSON.stringify(known) !== JSON.stringify(real)) real = known;
      return setSky();
    }
    const found = await weatherAt(course.id, course.origin);
    if (get().course !== course) return;
    if (found) real = found;
    setSky();
  };

  /** Gets everything ready for the next stroke. */
  const address = () => {
    const { world } = get();
    if (!world) return;
    settleWeather();
    const from = ballPos();
    const lie = world.surfaceAt(from[0], from[1]);
    const a = advise(world, from, lie);
    live.yaw = live.heading = a.yaw;
    live.lift = 0;
    live.turnedAt = null;
    live.wish = puttAim(from, world.hole.pin);
    set({ lie, club: a.club, tip: a.club, sway: 0, range: dist(from, a.target), outcome: null, overview: false });
    refresh();
  };

  /**
   * What has to be known when the club meets the ball: how it is struck and where it will go. All of that at once would hold
   * up the picture that shows the tap, so it is done a little at a time while the club comes down.
   */
  let swinging: Iterator<void> | null = null;
  function* think(world: HoleWorld, struck: () => Launch, before?: Iterable<void>): Generator<void> {
    if (before) yield* before;
    const launch = (live.pending = struck());
    const way = new Foresight(world, ballPos(), launch);
    while (!(live.fate = way.look(PONDER.steps))) yield;
  }
  const startThinking = (all: Iterator<void>) => {
    live.pending = live.fate = null;
    swinging = all;
    all.next();
  };
  /** False when nothing is left. */
  const thinkOn = () => !!swinging && (!swinging.next().done || ((swinging = null), false));

  const pose = (act: Act, mood: Mood = 0) => Object.assign(live.golfer, { act, mood, t: 0, back: 0, speed: 0, up: 0, board: 0, armed: true });

  /** The golfer has a club at the ball that he has not taken out of the bag before everybody's eyes, so its cover still has to come off. */
  const unveil = () => {
    live.unveilAt = covered(get().club) && !useSettings.getState().skipMoves ? nowSeconds() + HESITATES : null;
  };

  /** Golfer at the ball, ready to swing. Next to the hole the game goes on by itself. */
  const takeStance = () => {
    const { club, world, round } = get();
    live.unveilAt = null;
    // From a trip on foot he comes with the club of the last stroke.
    if (get().phase === "travel" && live.golfer.club !== club) unveil();
    pose("address");
    Object.assign(live.golfer, { club, ...stance(ballPos(), live.yaw, club) });
    live.trip = null;
    const auto = !!world && !!round?.ball && useSettings.getState().gimme && isGimme(world, round.ball);
    set({ shot: null, auto });
    enter(auto ? "tap" : "aim");
    prepareNext();
  };

  /**
   * Has the next hole made in the background, long before it is needed.
   * @param over whether this one is over. Before that the worker keeps to itself what it has made: while somebody plays nothing
   * may hold up a picture, neither the data of a whole hole nor the graphics chip that gets it.
   */
  const prepareNext = (over = false) => {
    const { course, world } = get();
    if (!course || !world) return;
    const next = course.holes.indexOf(world.hole) + 1;
    const ticket = request;
    if (next >= course.holes.length) return;
    const same = () => ticket === request && get().world === world;
    const make = async () => {
      if (!same()) return;
      // First comes the hole that somebody is waiting for.
      if (!get().drawn) return void setTimeout(make, AHEAD_AFTER);
      if (!over) {
        if (early?.courseId !== course.id || early.n !== next) early = { courseId: course.id, n: next, time: timeOf(get().light) };
        return makeAhead(course, next, early.time, soil(course));
      }
      const { calm, sendAhead } = await import("@/scene/ahead");
      await calm();
      if (!same()) return;
      // Whatever goes wrong here will be told when the hole is really needed.
      const made = await ready(course, next).catch(() => null);
      if (!made || !same()) return;
      void made.look(soil(course), null);
      await sendAhead(made.parts);
    };
    setTimeout(make, AHEAD_AFTER);
  };

  /** Golfer, cart and camera are at another ball of the same hole at once. */
  const moveTo = (ball: Vec2) => {
    const { world } = get();
    if (!world) return;
    live.sim = live.pending = live.fate = live.trip = null;
    placeBall(ball);
    address();
    const { yaw } = live;
    const spot = parkFor(world, ball, yaw, world.parking.tee);
    Object.assign(live.cart, { x: spot[0], y: spot[1], yaw, speed: 0, steer: 0, roll: 0 });
    live.leap = true;
    takeStance();
  };

  /** The hole is finished: the golfer stands by the flag and shows what he thinks of it. */
  const celebrate = () => {
    const { world, course, round } = get();
    if (!world || !course || !round) return;
    const { golfer } = live;
    const n = round.scores.length - 1;
    const over = round.scores[n] - course.holes[n].par;
    const [px, py] = world.hole.pin;
    Object.assign(golfer, atFlag(world, golfer, live.heading));
    // Beside the flag, not behind it.
    golfer.face = Math.atan2(py - golfer.y, px - golfer.x) + 1.2;
    const feat = isFeat(scoreKey(round.scores[n], course.holes[n].par));
    pose(feat ? "triumph" : "dance", over < 0 ? 2 : over === 0 ? 1 : -1);
    enter("holed");
    prepareNext(true);
    // Nobody plays now, and the answer is there before the curtain closes.
    void lookForNew();
    gate.unlock();
    trophies.hole(round, parsOf(course), written(round).log);
    saveSoon(course.id);
  };

  const parsOf = (course: CourseData) => course.holes.map((h) => h.par);
  /** The strokes of the round as they are saved. */
  const written = (round: Round): Written => diary.write(round.scores.length, underfoot, timeOf(get().light));
  /** Saves the round after a shot, or its result when that was the last one. */
  const keep = (course: CourseData, next: Round) => {
    const strokes = written(next);
    if (next.scores.length < course.holes.length) return saveRound(next, strokes);
    set({ newBest: recordBest(course.id, next.scores.reduce((a, b) => a + b, 0)) });
    recordRound(course.id, next.scores, parsOf(course), strokes.log);
    clearRound(course.id);
  };
  /**
   * The same a moment later: the picture in which the ball comes to rest has enough to do already. Until then the round is
   * known with the shot that is on its way, see `comeBack`, so nothing gets lost with the page.
   */
  let owed: { timer: ReturnType<typeof setTimeout>; keep(): void } | null = null;
  const keepSoon = (course: CourseData, next: Round) => {
    keepNow();
    owed = { timer: setTimeout(() => keepNow(), KEEP_AFTER), keep: () => keep(course, next) };
  };
  const keepNow = () => {
    if (!owed) return;
    const { timer, keep } = owed;
    owed = null;
    clearTimeout(timer);
    keep();
  };

  /** A ball next to the hole is always tapped in with the putter, whatever is in the hand. */
  const clubNow = (): ClubId => (get().auto ? "putter" : get().club);

  /** Shows a round that somebody comes back to. A ball that was on its way then has come to its end in the meantime. */
  const comeBack = (place: Place, saved: Round) => {
    const { shot, ...round } = saved;
    const { course } = get();
    if (!shot || !course) return loadHole(place, round);
    const { world } = place;
    const from = round.ball ?? world.hole.line[0];
    const lie = world.surfaceAt(from[0], from[1]);
    const end = playOut(world, round, shot);
    // From before strokes were written down.
    if (!shot.club) diary.miss();
    else diary.note(shot.club, lie, end.outcome, world.surfaceAt(end.round.ball?.[0] ?? end.sim.x, end.round.ball?.[1] ?? end.sim.y), dist(from, [end.sim.x, end.sim.y]), shot.wind.speed);
    keep(course, end.round);
    if (end.outcome !== "holed") return loadHole(place, end.round);
    // The hole as it was before that shot, and then the ball is in.
    loadHole(place, round, () => {
      const { x, y, z } = end.sim;
      live.ball = { x, y, z, ground: place.terrain.topAt(x, y) };
      set({ round: end.round, outcome: "holed" });
      celebrate();
    });
  };

  /** @param sunk what to do instead of letting the player play on */
  const loadHole = (place: Place, round: Round, sunk?: () => void) => {
    const { world, terrain } = place;
    const { hole } = world;
    // Course data may have been regenerated since the round was saved.
    const b = round.ball;
    if (b && (world.isOut(b[0], b[1]) || world.surfaceAt(b[0], b[1]) === Surf.Water)) round = { ...round, ball: null };
    else if (b) round = { ...round, ball: world.relief(b) };
    // Nothing moves before it can be seen.
    holdClock(true, "hole");
    const ticket = request;
    let [steps, quiet] = [-1, 0];
    const watch = setInterval(() => {
      if (ticket !== request || get().place !== place || get().drawn) return clearInterval(watch);
      // In a tab that nobody looks at there is no hurry either.
      quiet = steps === stepsDone() && !document.hidden ? quiet + LOOK : 0;
      steps = stepsDone();
      if (quiet < STUCK) return;
      clearInterval(watch);
      get().show();
    }, LOOK);
    set({ place, world, terrain, drawn: false, round, learning: isLearning(round), outcome: null, shot: null, auto: false });
    placeBall(round.ball ?? hole.line[0]);
    address();
    // Nobody sees anything yet, so this is the time for it.
    const all = (function* () {
      yield* world.survey();
      yield* lengths(world.ground);
    })();
    const survey = () => {
      if (ticket !== request || get().place !== place) return;
      const until = performance.now() + SURVEY;
      while (performance.now() < until) if (all.next().done) return;
      setTimeout(survey);
    };
    setTimeout(survey);
    void lookAround(world, ballPos());
    const { club } = get();
    const { yaw } = live;
    if (round.ball || sunk) {
      const ball = ballPos();
      const spot = parkFor(world, ball, yaw, world.parking.tee);
      Object.assign(live.cart, { x: spot[0], y: spot[1], yaw, speed: 0, steer: 0, roll: 0 });
      if (!sunk) return takeStance();
      Object.assign(live.golfer, { club, ...stance(ball, yaw, club) });
      return sunk();
    }
    live.trip = planArrival(world, cameFrom(world), ballPos(), yaw, club, covered);
    enter("intro");
    // The cart comes into view just as the camera reaches the tee.
    live.tripAt = live.since + INTRO_SECONDS - live.trip.parts[0].dur;
    hurry();
  };

  /** Whoever does not want to watch golfer and cart on their way is there at once. */
  const hurry = () => {
    if (useSettings.getState().skipMoves) get().skip();
  };

  /** Swaps the holes behind a closed curtain. */
  const change = (round: Round) => {
    const { course, world } = get();
    if (!course) return;
    const ticket = request;
    const n = round.scores.length;
    set({ curtain: true });
    gate.unlock();
    // Whoever begins the same hole anew needs another place for it. With the one that is there the scene would not notice anything.
    if (ahead?.n === n && world?.hole === course.holes[n]) ahead = null;
    const made = ready(course, n).then(async (place) => {
      await place.look(soil(course), round.ball, true);
      return place;
    });
    // The best moment for a newer version: what has been played is saved, and a page that is loaded again goes on right here.
    const renewed = wait(CURTAIN).then(() => {
      keepNow();
      trophies.now();
      saveNow();
      return takeNew(() => ticket === request);
    });
    void Promise.all([made, renewed]).then(([place]) => {
      if (ticket !== request) return;
      loadHole(place.build(), round);
      void askSky(course);
    }).catch((error: unknown) => {
      report(error, "change");
      if (ticket === request) set({ curtain: false, error: true });
    });
  };

  useSettings.subscribe((s, old) => {
    // Holds from this moment on, also for a trip that has already begun.
    if (s.skipMoves && !old.skipMoves) get().skip();
    const { course } = get();
    if (!course || (s.realWeather === old.realWeather && s.daytime === old.daytime && s.weather === old.weather)) return;
    setSky();
    if (s.realWeather && !old.realWeather) void askSky(course);
  });

  return {
    phase: "loading",
    error: false,
    course: null,
    place: null,
    world: null,
    terrain: null,
    round: null,
    kept: null,
    light: DAYLIGHT,
    weather: PRESETS.clear,
    wind: CALM,
    lie: Surf.Tee,
    club: "driver",
    tip: "driver",
    sway: 0,
    range: 100,
    putt: 1,
    mark: 1,
    shot: null,
    outcome: null,
    newBest: false,
    overview: false,
    auto: false,
    curtain: false,
    drawn: false,
    learning: false,

    async open(courseId) {
      keepNow();
      const ticket = ++request;
      opened.open = true;
      startLoading();
      void rest();
      void stockUp((share) => loaded("stock", share)).then(() => ticket === request && loaded("stock"));
      set({ phase: "loading", error: false, course: null, place: null, world: null, terrain: null, round: null, kept: null, newBest: false, curtain: false, drawn: false });
      try {
        // The hole that waits here belongs to the very same data.
        const course = ahead?.course.id === courseId ? ahead.course : await courseData(courseId);
        if (ticket !== request) return;
        loaded("course");
        saveLast(courseId);
        real = null;
        set({ course });
        const sky = askSky(course);
        clearInterval(clock);
        clock = setInterval(setSky, CLOCK_SECONDS * 1000);
        const saved = loadRound(courseId, course.holes.length);
        const round = saved ?? newRound(courseId);
        // Let the loading screen paint first, the hole may have to be made right here.
        await wait(30);
        if (ticket !== request) return;
        const [place] = await Promise.all([
          ready(course, round.scores.length),
          Promise.race([rest(), wait(LOADING_WAIT_SECONDS * 1000)]),
          Promise.race([sky, wait(LOADING_WAIT_SECONDS * 1000)]).then(() => ticket === request && loaded("sky")),
        ]);
        await place.look(soil(course), round.ball, true);
        if (ticket !== request) return;
        // Nobody sees anything yet, so this is the time to go through all that has been played before.
        diary.open(round.scores, round.strokes, saved && loadWritten(courseId));
        trophies.begin(courseId);
        loaded("hole");
        comeBack(place.build(), round);
      } catch (error) {
        report(error, "open");
        if (ticket === request) set({ error: true });
      }
    },

    close() {
      keepNow();
      trophies.now();
      request++;
      opened.open = false;
      gate.unlock();
      ahead = null;
      holdClock(false, "hole");
      real = null;
      clearInterval(clock);
      startLoading();
      live.sim = live.trip = live.pending = live.fate = live.guide = null;
      set({ phase: "loading", curtain: false, drawn: false, course: null, place: null, world: null, terrain: null, round: null, kept: null, light: DAYLIGHT, weather: PRESETS.clear, wind: CALM });
    },

    show() {
      const { drawn, curtain, place } = get();
      if (drawn) return;
      const start = () => {
        // From now on nothing goes to the account or comes from it.
        gate.lock();
        holdClock(false, "hole");
        set({ drawn: true, curtain: false });
        sound.ready();
      };
      // Behind the curtain there is no bar to wait for.
      if (curtain) return start();
      finishLoading();
      const ticket = request;
      setTimeout(() => ticket === request && get().place === place && !get().drawn && start(), FILL);
    },

    skip() {
      const { phase } = get();
      if (!canSkip(phase)) return;
      get().arrive();
      // Who has skipped the way does not want to wait for this either.
      live.unveilAt = null;
    },

    arrive() {
      const { phase, round, world, curtain } = get();
      if (phase === "leave") {
        if (round && world && !curtain) change(round);
        return;
      }
      if (phase !== "intro" && phase !== "travel") return;
      if (live.trip) endTrip(live.trip, live.golfer, live.cart);
      takeStance();
    },

    turn(delta) {
      if (get().phase !== "aim") return;
      live.heading = live.yaw += delta;
      live.turnedAt ??= nowSeconds();
      live.stale = true;
    },

    stretch(step) {
      const { phase, world } = get();
      if (phase !== "aim" || !world) return;
      live.wish = moveAim(world, ballHere(), live.yaw, live.wish, step);
      live.turnedAt ??= nowSeconds();
      live.stale = true;
    },

    renew() {
      if (live.stale) refresh();
    },

    changeClub(step) {
      const { club, lie } = get();
      const list = clubChoice(lie);
      const at = Math.max(0, list.indexOf(club));
      get().pickClub(list[Math.min(list.length - 1, Math.max(0, at + step))]);
    },

    pickClub(club) {
      const { phase, club: old, lie } = get();
      if (phase !== "aim" || club === old || !clubChoice(lie).includes(club)) return;
      sound.tick();
      // With the putter the finger moves the target, so nobody could lower a raised camera again.
      if (isPutter(clubById(club))) live.lift = 0;
      set({ club });
      refresh();
      unveil();
    },

    startStroke() {
      const { phase, club, lie } = get();
      if (phase !== "aim") return;
      get().renew();
      live.rhythm = rhythmOf(club, lie, Math.random());
      live.strokeStart = nowSeconds();
      live.unveilAt = null;
      set({ overview: false, sway: 0, mark: live.mark });
      enter("line");
    },

    cancelStroke() {
      if (get().phase !== "line") return;
      refresh();
      enter("aim");
    },

    lockDirection(sway) {
      if (get().phase !== "line") return;
      live.guide = plan(live.power, sway, live.guide);
      if (live.landing && live.guide) live.landing = live.guide.land;
      set({ sway });
      enter("locked");
    },

    startPower() {
      if (get().phase !== "locked") return;
      // Whoever is told of the phase wants to know at once when the gauge begins to fill.
      live.strokeStart = nowSeconds() + BREATH;
      enter("power");
    },

    look: (sway) => (swung = plan(live.power, sway, swung)),

    hit(power) {
      const { phase, world, club, lie, sway, round } = get();
      const { yaw } = live;
      if (phase !== "power" || !world || !round) return;
      const [hard, luck] = [Math.max(0.02, power), rollLuck()];
      startThinking(think(world, () => strike(world, ballPos(), lie, club, yaw, hard, sway, luck), sizeUpStroke(world, lie, club, hard)));
      live.heading = yaw;
      pose("swing");
      live.golfer.back = isPutter(clubById(club)) ? puttSwing(power, live.load) : power;
      enter("swing");
      live.swungAt = live.since;
    },

    tapIn() {
      const { phase, world } = get();
      if (phase !== "tap" || !world) return;
      const l = tapIn(world, ballPos());
      // A slope that no putt could hold does not exist on any green, but the player must never be stuck.
      if (!l) {
        set({ auto: false });
        return enter("aim");
      }
      startThinking(think(world, () => l));
      pose("swing");
      live.golfer.back = 0.12;
      enter("swing");
      live.swungAt = live.since;
    },

    ponder() {
      const until = performance.now() + PONDER.time;
      while (performance.now() < until && thinkOn());
    },

    impact() {
      const { phase, world, club, lie, round, course, kept } = get();
      if (phase !== "swing" || !world || !round || !course) return;
      // Mostly all of it is known by now.
      while (thinkOn());
      if (!live.pending) return;
      live.sim = new BallSim(world, ballPos(), live.pending);
      // From now on the stroke counts, even if the page is closed before the ball stops.
      keepNow();
      if (!kept && !isStarted(round)) countRound();
      if (!kept) saveRound({ ...round, shot: { launch: live.pending, wind: world.wind, weather: underfoot, club: clubNow() } }, written(round));
      void lookAhead(world, {
        ground: world.ground, wind: world.wind, ball: ballPos(), launch: live.pending, from: round.ball ?? world.hole.line[0], heading: live.heading,
        golfer: { ...live.golfer }, cart: { ...live.cart }, next: course.holes[round.scores.length + 1]?.line[0] ?? null,
      });
      live.pending = null;
      const { x, y } = live.ball;
      sound.hit(club, live.golfer.back, footingAt(world, x, y, snowy()), !!world.ground.puddles && world.puddleAt(x, y) > 0.5);
      enter("flight");
    },

    shotEnded() {
      const { world, round, course, kept, lie } = get();
      const sim = live.sim;
      if (!world || !round || !course || !sim) return;
      const from: Vec2 = round.ball ?? world.hole.line[0];
      const r = settle(world, sim, from);
      live.sim = null;
      set({ shot: { length: dist(from, [sim.x, sim.y]), left: r.outcome === "holed" ? 0 : dist(r.ball, world.hole.pin) } });
      const next = count(round, r);
      // One that is only tried counts for nothing, see `practise`.
      if (!kept) {
        const [x, y] = r.outcome === "rest" ? r.ball : from;
        diary.note(clubNow(), lie, r.outcome, world.surfaceAt(x, y), dist(from, [sim.x, sim.y]), get().wind.speed);
        keepSoon(course, next);
      }
      set({ round: next, outcome: r.outcome });
      enter("pause");
    },

    /** Called when the short pause after a shot is over. */
    resume() {
      const { phase, outcome, round, world, course, lie, kept } = get();
      if (phase !== "pause" || !round || !world || !course || !outcome) return;
      if (kept) return get().practise(practice);
      const { golfer, cart } = live;
      if (outcome === "holed") return celebrate();
      const near = !!round.ball && useSettings.getState().gimme && isGimme(world, round.ball);
      // Nobody sulks over a ball that is as good as in.
      const mood = Math.max(near ? 0 : -1, reactionTo(world, outcome, [live.ball.x, live.ball.y], lie, live.fate?.cupAt != null)) as Mood;
      if (round.ball) placeBall(round.ball);
      address();
      live.trip = planTrip({ world, golfer, cart, ball: ballPos(), yaw: live.yaw, club: get().club, mood, covered });
      enter("travel");
      live.tripAt = live.since;
      hurry();
    },

    nextHole() {
      const { round, course, phase, world } = get();
      if (phase !== "holed" || !round || !course || !world) return;
      if (round.scores.length >= course.holes.length) {
        pose("dance", 2);
        return enter("done");
      }
      // Without a way to go everybody stays where he is until the curtain has closed.
      live.trip = useSettings.getState().skipMoves ? null : planDeparture(world, live.golfer, live.cart, course.holes[round.scores.length].line[0], covered);
      enter("leave");
      live.tripAt = live.since;
      hurry();
    },

    restart() {
      const { course, round, kept } = get();
      if (!course) return;
      keepNow();
      const real = kept ?? round;
      const holes = real?.scores.length ?? 0;
      // The holes have been played, even if the round is never finished.
      if (real && holes && holes < course.holes.length) recordRound(course.id, real.scores, parsOf(course).slice(0, holes), written(real).log, true);
      trophies.anew();
      diary.open([], 0);
      clearRound(course.id);
      saveSoon(course.id);
      request++;
      // Nothing of the old round may still finish and be saved behind the curtain.
      live.sim = live.pending = live.fate = live.trip = null;
      set({ newBest: false, phase: "leave", kept: null });
      change(newRound(course.id));
    },

    practise(spot) {
      const { round, kept, world } = get();
      const real = kept ?? round;
      if (!real || !world) return;
      practice = spot;
      set({ kept: real, round: { ...real, strokes: 0, ball: spot }, auto: false });
      moveTo(spot);
    },

    endPractice() {
      const { kept, world } = get();
      if (!kept || !world) return;
      set({ kept: null, round: kept });
      moveTo(kept.ball ?? world.hole.line[0]);
    },

    toggleOverview(on) {
      if (get().phase !== "aim") return;
      set({ overview: on ?? !get().overview });
    },
  };
});

export { isStarted };

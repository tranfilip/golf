/**
 * The one loop of the page: every turn of the display asks for the next one once, whoever wants to do something with it
 * does so in here, one after the other. All of them get the same time, and that is the time everything moves by.
 *
 * It is not simply the time that has passed. When a picture comes a turn too late, whoever goes by the clock takes a step
 * twice as long with the next one, and that can be seen as a jerk of the camera, the ball and the needle. So the steps are
 * evened out, see `Even`.
 */
import { beat, lastTurn, turnOf } from "./beat";

/** The steps are the mean of so many, about an eighth of a second. */
const STEPS = 8;
/** A single wait counts for no more than so many usual ones. What is beyond that is forgotten, the game goes on where it has stopped. */
const MOST = 2;

/**
 * Evens out the steps of a clock: a turn that is missed makes the next few steps a little longer, and none of them much. On
 * a device that needs two turns for every picture all of them are twice as long. All times are in milliseconds.
 */
export class Even {
  private readonly gaps = new Float64Array(STEPS).fill(1000 / 60);
  private readonly sorted = new Float64Array(STEPS);
  /** What each of them counts for. */
  private readonly steps = new Float64Array(STEPS).fill(1000 / 60);
  private at = 0;
  private real = 0;
  /** The time that is shown. */
  time = 0;

  /** How far the time that is shown is behind the clock. */
  get behind(): number {
    return this.real - this.time;
  }
  /**
   * Goes on after a while without any turns, and as much later as the clock says.
   * @param least a time that somebody has been told already, it never runs backwards
   */
  wake(now: number, least = -Infinity): number {
    const { behind } = this;
    this.real = now;
    return (this.time = Math.max(this.time, least, now - behind));
  }
  turn(now: number): number {
    const { gaps, sorted, steps } = this;
    const gap = Math.max(0, now - this.real);
    this.real = now;
    const k = this.at++ % STEPS;
    gaps[k] = gap;
    sorted.set(gaps);
    sorted.sort();
    steps[k] = Math.min(gap, MOST * sorted[STEPS >> 1]);
    let sum = 0;
    for (let i = 0; i < STEPS; i++) sum += steps[i];
    return (this.time += sum / STEPS);
  }
}

/** One turn of the display. The very same object each time. */
export type Frame = {
  /** When it was, as the browser tells it, and on the beat of the display, see beat.ts. */
  stamp: number;
  turn: number;
  /** Whether the display had to show the picture before the last one once more, though the time does not tell. */
  slipped: boolean;
  /** The time that everything moves by, in even steps. */
  time: number;
};
type Work = { do(frame: Frame): void; order: number; gone: boolean };

const even = new Even();
const frame: Frame = { stamp: 0, turn: 0, slipped: false, time: 0 };
let works: Work[] = [];
let asked = 0;
/** Whether the display has turned since then. */
let running = false;
/** The last time that anybody has been told while it did not. */
let told = -Infinity;

function turn(stamp: number): void {
  // First of all, so that whatever goes wrong here ends with this picture.
  asked = requestAnimationFrame(turn);
  frame.stamp = stamp;
  frame.turn = turnOf(stamp);
  frame.slipped = beat.slipped;
  frame.time = running ? even.turn(frame.turn) : even.wake(frame.turn, told);
  running = true;
  const all = works;
  for (const work of all) if (!work.gone) work.do(frame);
  if (!works.length) rest();
}
function rest(): void {
  cancelAnimationFrame(asked);
  asked = 0;
  running = false;
}

/**
 * Does something with every turn of the display until it is told to stop.
 * @param order whoever has the smaller number comes first: the page before the scene, which is all that counts
 * @returns what ends it
 */
export function onFrame(work: (frame: Frame) => void, order = 0): () => void {
  const mine: Work = { do: work, order, gone: false };
  // A new list, the old one may just be gone through.
  works = [...works, mine].sort((a, b) => a.order - b.order);
  if (!asked) asked = requestAnimationFrame(turn);
  return () => {
    if (mine.gone) return;
    mine.gone = true;
    works = works.filter((w) => w !== mine);
    if (!works.length) rest();
  };
}
/** Does something with the next turn of the display only. */
export function nextFrame(work: (frame: Frame) => void): () => void {
  const stop = onFrame((now) => {
    stop();
    work(now);
  });
  return stop;
}

/** The time of the current picture in milliseconds, the same for everybody who asks before the next one. */
export function frameTime(): number {
  if (running) return frame.time;
  const now = performance.now();
  const line = Number(globalThis.document?.timeline?.currentTime ?? now);
  return (told = (now - line >= 0 && now - line < 60 ? lastTurn(line) : now) - even.behind);
}

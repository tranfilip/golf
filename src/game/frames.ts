/**
 * The one loop of the page, as plain as it gets: every turn of the display asks for the next one once, everything moves on by
 * one step, and one picture is drawn. Whoever wants to do something with a picture does so in here, one after the other, and
 * all of them get the same time.
 *
 * The step is the time that one turn of the display takes, and not the time that has passed since the last picture. Safari
 * tells the time in whole milliseconds and a little late, each time by another amount, so whoever goes by it moves by a bit
 * more in one picture and by a bit less in the next one. And after a missed turn he would take a step twice as long.
 */
import { WEBKIT } from "@/lib/engine";
import { watcher } from "@/lib/watcher";
import { beat, lastTurn, Tick, turnOf } from "./beat";

/** So many turns tell whether the pictures take longer than one turn all the time, about a second. */
const TURNS = 64;
/** Up to this share of time may be missing before that counts. A few missed turns are over in no time, and nobody sees that a ball flies a little slower. */
const MISSED = 0.1;
/** One turn of the fastest display there is, in milliseconds. */
const FASTEST = 1000 / 240;
/** From one step to the next they change by this share of a turn at most, so nobody sees it. */
const GENTLE = 0.015;
/** A single wait counts for no more than so many steps. What is beyond that is forgotten, the game goes on where it has stopped. */
const MOST = 2;

/**
 * Counts the time in steps, one for each picture and all of them the same. A turn that is missed is not made up for: the game
 * stands still for that moment and goes on as before. Only when a device misses so many that the game would be slow, the steps
 * get longer, all of them by the same. All times are in milliseconds.
 */
export class Steps {
  private readonly tick = new Tick();
  /** Whether it is known by now how long a turn takes. A device that is always late never tells. */
  private known = false;
  private readonly gaps = new Float64Array(TURNS).fill(1000 / 60);
  private sum = TURNS * (1000 / 60);
  private at = 0;
  private real = 0;
  /** The time that is shown. */
  time = 0;
  /** The last step. */
  step = 1000 / 60;

  /** How far the time that is shown is behind the clock. */
  get behind(): number {
    return this.real - this.time;
  }
  /** One turn of the display. */
  get turnTime(): number {
    return this.tick.time;
  }
  /**
   * Goes on after a while without any turns, and as much later as the clock says.
   * @param least a time that somebody has been told already, it never runs backwards
   */
  wake(now: number, least = -Infinity): number {
    const { behind } = this;
    this.real = now;
    this.tick.forget();
    return (this.time = Math.max(this.time, least, now - behind));
  }
  turn(now: number): number {
    const { tick, gaps } = this;
    const gap = Math.max(0, now - this.real);
    this.real = now;
    const before = tick.time;
    if (tick.learn(gap)) {
      // Another display, or the same one at another speed. What was before says nothing about it.
      if (!this.known || tick.time !== before) {
        gaps.fill(tick.time);
        this.sum = TURNS * tick.time;
        this.step = tick.time;
      }
      this.known = true;
    }
    const counted = Math.min(gap, MOST * Math.max(tick.time, this.step));
    if (!this.at) this.sum = TURNS * (this.step = gaps.fill(Math.max(counted, FASTEST))[0]);
    const k = this.at++ % TURNS;
    this.sum += counted - gaps[k];
    gaps[k] = counted;
    const usual = this.sum / TURNS;
    // As long as nobody knows the display, what the turns have taken so far is the best there is, but never a single one of them.
    const aim = this.known && Math.abs(usual / tick.time - 1) <= MISSED ? tick.time : usual;
    const most = GENTLE * tick.time;
    this.step += Math.min(most, Math.max(-most, aim - this.step));
    return (this.time += this.step);
  }
}

/** One turn of the display. The very same object each time. */
export type Frame = {
  /** When it was, as the browser tells it, and on the beat of the display, see beat.ts. */
  stamp: number;
  turn: number;
  /** Whether the display had to show the picture before the last one once more, though the time does not tell. */
  slipped: boolean;
  /** The time that everything moves by, in even steps, and how long a turn of the display takes. */
  time: number;
  tick: number;
};
type Work = { do(frame: Frame): void; order: number; gone: boolean };

const steps = new Steps();
const frame: Frame = { stamp: 0, turn: 0, slipped: false, time: 0, tick: 1000 / 60 };
let works: Work[] = [];
let asked = 0;
/** Whether the display has turned since then. */
let running = false;
/** The last time that anybody has been told while it did not. */
let told = -Infinity;

/**
 * Whether the scene is drawn right after a turn of the display instead of in the middle of it. The picture is shown with the
 * next turn then.
 *
 * Safari hands a picture on only when the graphics chip has finished it, and until then the page waits as well. Whatever is
 * drawn during a turn has to be ready before the next one, the work of the game, that of the chip and that of Safari
 * together. If it is late by a millisecond, the display shows the old picture once more, though no clock of the game tells
 * so. A picture that is drawn right after a turn is long finished when Safari comes to fetch it with the next one. So the
 * chip may take as long for one of them as there is time between two. Other browsers have a queue for that.
 */
export const early = { on: WEBKIT };
let port: MessagePort | null = null;
/** Whether the scene has not been drawn yet since the last turn. */
let owed = false;
/** Tells the page to do something as soon as this turn is over. */
function soon(): void {
  if (!port) {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => void (owed && scene());
    port = port2;
  }
  owed = true;
  port.postMessage(0);
}

function turn(stamp: number): void {
  // First of all, so that whatever goes wrong here ends with this picture.
  asked = requestAnimationFrame(turn);
  // The page had no time for the last picture. It is shown with this turn, and nobody misses a step.
  if (owed) scene();
  frame.stamp = stamp;
  frame.turn = turnOf(stamp);
  frame.slipped = beat.slipped;
  frame.time = running ? steps.turn(frame.turn) : steps.wake(frame.turn, told);
  frame.tick = steps.turnTime;
  running = true;
  const all = works;
  watcher.begin?.("page");
  for (let i = 0; i < all.length; i++) if (!all[i].order && !all[i].gone) all[i].do(frame);
  watcher.end?.();
  if (!early.on) scene();
  watcher.settle?.();
  if (early.on) soon();
  if (!works.length) rest();
}
function scene(): void {
  owed = false;
  const all = works;
  for (let i = 0; i < all.length; i++) if (all[i].order && !all[i].gone) all[i].do(frame);
}
function rest(): void {
  cancelAnimationFrame(asked);
  asked = 0;
  running = owed = false;
}

/**
 * Does something with every turn of the display until it is told to stop.
 * @param order 0 for the page, which comes first and right with the turn, and 1 for the scene
 * @returns what ends it
 */
export function onFrame(work: (frame: Frame) => void, order: 0 | 1 = 0): () => void {
  const mine: Work = { do: work, order, gone: false };
  // A new list, the old one may just be gone through.
  works = [...works, mine];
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
  return (told = (now - line >= 0 && now - line < 60 ? lastTurn(line) : now) - steps.behind);
}

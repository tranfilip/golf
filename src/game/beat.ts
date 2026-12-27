/**
 * The time at which the display has turned. Other browsers say it with every picture. Safari says when it has got round
 * to its work instead, in whole milliseconds: a little later each time, and much later after a picture that took long.
 * And because the next picture then comes early, the pictures seem to be in time on average, so nobody would notice that the
 * device cannot keep up.
 */
import { WEBKIT } from "@/lib/engine";

/** Turns a second that there are displays for. */
const RATES = [240, 165, 144, 120, 100, 90, 75, 60, 50, 48, 30];
/** So many turns tell how fast the display is, if most of them take the same time but for so many milliseconds. */
const TURNS = 20;
const EVEN = 3;
/** The ones in the middle, sorted by their time. The others are stalls and the turns after them. */
const [FIRST, LAST] = [TURNS * 0.15, TURNS * 0.85 - 1];
/** Share by which a speed may be off to be one of those above. */
const NEAR = 0.03;
/** Longer than this is no turn but a pause, in milliseconds. */
const PAUSE = 250;
/** Shares of a turn: this much too early is still the next one, but hardly any after a picture that took long. This much too late means that the one before was not ready in time. */
const [EARLY, HARDLY, LATE] = [0.1, 0.04, 0.25];
/** Nothing ever comes before its turn, so what does moves the beat at once. What comes after it is mostly just late, it moves the beat by so many milliseconds at most. */
const PULL = { back: 0.5, on: 0.02, most: 0.08 };

/** Finds out how long a turn of the display takes, from the times between them. Whoever moves by it moves evenly. All times are in milliseconds. */
export class Tick {
  /** One turn, that of most displays until it is known better. */
  time = 1000 / 60;
  private readonly gaps = new Float64Array(TURNS);
  private n = 0;

  /** Takes note of the time between two turns. True when that has told how fast the display is. */
  learn(gap: number): boolean {
    const { gaps } = this;
    gaps[this.n++] = gap;
    if (this.n < TURNS) return false;
    this.n = 0;
    gaps.sort();
    if (gaps[LAST] - gaps[FIRST] > EVEN) return false;
    let mean = 0;
    for (let i = FIRST; i <= LAST; i++) mean += gaps[i] / (LAST - FIRST + 1);
    for (let i = 0; i < RATES.length; i++)
      if (Math.abs((mean * RATES[i]) / 1000 - 1) < NEAR) {
        this.time = 1000 / RATES[i];
        return true;
      }
    return false;
  }
  forget(): void {
    this.n = 0;
  }
}

/**
 * The turns of the display themselves, found again in what the browser says about them. The size of the pictures goes by
 * that, see scene/pace.ts, and so does whoever asks for the time while nothing moves. All times are in milliseconds.
 */
export class Beat {
  private readonly tick = new Tick();
  /** The last turn of the display, and when the browser told of it. */
  private last = -1;
  private heard = -1;
  private late = false;
  /** Whether the display has turned once without a new picture just now, though the time does not show it. */
  slipped = false;

  /** Called at every turn of the display with the time that the browser tells. Whoever comes first tells it, all others get the same answer. */
  turn(stamp: number): number {
    if (stamp === this.heard) return this.last;
    const gap = stamp - this.heard;
    this.heard = stamp;
    if (this.last < 0 || !(gap > 0 && gap < PAUSE)) {
      this.tick.forget();
      this.late = this.slipped = false;
      return (this.last = stamp);
    }
    this.tick.learn(gap);
    const tick = this.tick.time;
    const even = gap < tick * (1 + LATE);
    let next = this.last + Math.max(1, Math.floor((stamp - this.last) / tick + (even ? EARLY : HARDLY))) * tick;
    let off = stamp - next;
    // The display is faster than it seemed.
    if (off < -EARLY * tick - 1) off = (next = stamp) - stamp;
    const late = off > LATE * tick;
    this.slipped = late && !this.late;
    this.late = late;
    if (off > 0) next += Math.min(PULL.most, off * PULL.on);
    else if (even) next += off * PULL.back;
    return (this.last = Math.max(this.last, next));
  }

  /** The last turn at any other moment. */
  time(stamp: number): number {
    if (this.last < 0) return stamp;
    if (stamp === this.heard) return this.last;
    return this.last + Math.max(0, Math.floor((stamp - this.last) / this.tick.time + EARLY)) * this.tick.time;
  }
}

/** The beat of the display that the game is on. Only Safari needs it. */
export const beat = new Beat();
/** Time of a picture, from what the browser says about it. */
export const turnOf = (stamp: number): number => (WEBKIT ? beat.turn(stamp) : stamp);
/** The same for everybody who asks in between. */
export const lastTurn = (stamp: number): number => (WEBKIT ? beat.time(stamp) : stamp);

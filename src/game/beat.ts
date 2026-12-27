/**
 * The time at which the display has turned. Other browsers say it with every picture. Safari says when it has got round
 * to its work instead, in whole milliseconds: a little later each time, and much later after a picture that took long.
 * Whatever moves by that time jerks, even when no picture is missing. And because the next picture then comes early, the
 * pictures seem to be in time on average, so nobody would notice that the device cannot keep up.
 */
import { WEBKIT } from "@/lib/engine";

/** Turns a second that there are displays for. */
const RATES = [240, 165, 144, 120, 100, 90, 75, 60, 50, 48, 30];
/** So many turns tell how fast the display is, if most of them take the same time but for so many milliseconds. */
const TURNS = 20;
const EVEN = 3;
/** Share by which a speed may be off to be one of those above. */
const NEAR = 0.03;
/** Longer than this is no turn but a pause, in milliseconds. */
const PAUSE = 250;
/** Shares of a turn: this much too early is still the next one, but hardly any after a picture that took long. This much too late means that the one before was not ready in time. */
const [EARLY, HARDLY, LATE] = [0.1, 0.04, 0.25];
/** Nothing ever comes before its turn, so what does moves the beat at once. What comes after it is mostly just late, it moves the beat by so many milliseconds at most. */
const PULL = { back: 0.5, on: 0.02, most: 0.08 };

/** All times are in milliseconds. */
export class Beat {
  private tick = 1000 / 60;
  /** The last turn of the display, and when the browser told of it. */
  private last = -1;
  private heard = -1;
  private readonly gaps: number[] = [];
  private late = false;
  /** Whether the display has turned once without a new picture just now, though the time does not show it. */
  slipped = false;

  /** Called at every turn of the display with the time that the browser tells. Whoever comes first tells it, all others get the same answer. */
  turn(stamp: number): number {
    if (stamp === this.heard) return this.last;
    const gap = stamp - this.heard;
    this.heard = stamp;
    if (this.last < 0 || !(gap > 0 && gap < PAUSE)) {
      this.gaps.length = 0;
      this.late = this.slipped = false;
      return (this.last = stamp);
    }
    this.learn(gap);
    const { tick } = this;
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
    return this.last + Math.max(0, Math.floor((stamp - this.last) / this.tick + EARLY)) * this.tick;
  }

  private learn(gap: number): void {
    const { gaps } = this;
    if (gaps.push(gap) < TURNS) return;
    gaps.sort((a, b) => a - b);
    const middle = gaps.slice(TURNS * 0.15, TURNS * 0.85);
    gaps.length = 0;
    if (middle[middle.length - 1] - middle[0] > EVEN) return;
    const mean = middle.reduce((sum, g) => sum + g, 0) / middle.length;
    const rate = RATES.find((r) => Math.abs((mean * r) / 1000 - 1) < NEAR);
    if (rate) this.tick = 1000 / rate;
  }
}

/** The beat of the display that the game is on. Only Safari needs it. */
export const beat = new Beat();
/** Time of a picture, from what the browser says about it. */
export const turnOf = (stamp: number): number => (WEBKIT ? beat.turn(stamp) : stamp);
/** The same for everybody who asks in between. */
export const lastTurn = (stamp: number): number => (WEBKIT ? beat.time(stamp) : stamp);

/**
 * When a picture is drawn, and with how many pixels. Both only ever change how much work there is and never what can be
 * seen: everything that moves goes by the time that has passed, not by the number of pictures.
 */

/** Seconds between two pictures: as often as anybody needs them, and while nothing moves but wind, water and birds. */
const FULL = 1 / 60;
const CALM = 1 / 30;
/** Seconds for which every picture is still drawn after the last thing has come to rest. */
const LINGER = 0.6;
/** So many turns of the display tell how fast it is. */
const TURNS = 24;
/** Longer than this is no slow picture but a pause. */
const PAUSE = 0.25;

/** Share of its own size to which the picture may shrink on each side when the device cannot keep up otherwise. */
export const SCALES = [1, 0.92, 0.85] as const;
/** One measurement: this many pictures at full pace, fewer right after some pixels have come back or when a second is over. One in so many is a hiccup and does not count. */
const WINDOW = { pictures: 50, bold: 20, fewest: 10, seconds: 1, hiccup: 14 };
/** Pictures that take this many times longer than they should are too slow, and those below the second number are in time. */
const [LATE, FINE] = [1.1, 1.03];
/** A display that is faster than anybody needs may miss this much before it gets fewer but even pictures. */
const UNEVEN = 1.35;
/** When they take this many times longer, fewer pixels alone cannot make up for it. */
const HOPELESS = 1.5;
/** Fewer pixels have to save this share of the time, or they are not what takes so long. */
const GAIN = 0.1;
/** Where a late picture does not have to wait for a whole turn of the display, as in Safari, that is a lot. There it is enough when no more than this share of the delay is left. */
const LEFT = 0.75;
/** Seconds without a late picture before more is tried again. Whenever that was too early, the next wait is twice as long. */
const WAIT = { first: 10, most: 160 };
/** Seconds after a change that are not looked at. */
const SETTLE = 0.3;

/**
 * Keeps the pictures coming evenly. While they are late it takes the smallest of these steps that helps, and takes them back
 * when there is room again: on a very fast display every second picture only, then a few pixels less.
 */
export class Pace {
  /** Place in `SCALES`. */
  private step = 0;
  /** Seconds between two turns of the display, as far as it is known. */
  private tick = FULL;
  /** Turns of the display right after one without a picture, which nothing can have held up, and all others. */
  private readonly honest: number[] = [];
  private readonly busy: number[] = [];
  /** Whether there was a picture at the last turn. */
  private painted = false;
  /** Whether a display that is faster than needed gets fewer pictures than it could show. */
  private halved = false;
  /** Pictures of this measurement and how long all of them took. */
  private readonly times: number[] = [];
  private spent = 0;
  private turned = -1;
  private drawn = -1;
  private until = 0;
  private stirred = true;
  /** Whether the last picture belongs to the full pace, and whether the one before did so as well. */
  private steady = false;
  private second = false;
  private skip = SETTLE;
  /** Mean time of a picture before its first pixels were taken away. */
  private before = 0;
  private good = 0;
  private wait: number = WAIT.first;
  /** True right after something has been given back. */
  private bold = false;
  /** Seconds in which nothing is tried, because it has been of no use. */
  private useless = 0;
  private late: boolean | null = null;
  private hopeless = false;

  /** Share of its full size that the picture has right now. */
  get scale(): number {
    return SCALES[this.step];
  }
  /** True for a picture that came right after the one before it, only these say how fast the device is. */
  get full(): boolean {
    return this.second;
  }
  /** True while there is still something to try before a lower level of detail is the answer. */
  get open(): boolean {
    return !this.hopeless && (this.late === null || (this.late && this.useless <= 0 && this.step < SCALES.length - 1));
  }

  /** Something has happened: from the very next turn of the display on every picture is drawn. */
  stir(): void {
    this.stirred = true;
  }
  /** There have been no pictures on purpose, so the next one says nothing about the device. */
  rest(): void {
    this.steady = false;
  }
  /** Starts all over, with another level of detail or another scene. */
  reset(): void {
    this.step = 0;
    this.tick = FULL;
    this.halved = this.bold = this.steady = this.second = this.hopeless = false;
    this.good = this.before = this.useless = 0;
    this.wait = WAIT.first;
    this.settle();
  }
  private settle(): void {
    this.times.length = this.spent = 0;
    this.skip = SETTLE;
    this.late = null;
  }

  /** So many turns of the display fit into this time. */
  private turns(seconds: number): number {
    return Math.max(1, Math.floor(seconds / this.tick + 0.1));
  }
  /** So many of them belong to one picture. */
  private every(calm: boolean): number {
    return calm ? this.turns(CALM) : this.halved ? this.turns(FULL) : 1;
  }

  /**
   * Called at every turn of the display.
   * @param at     time in seconds
   * @param moving whether anything in the picture moves that would look less smooth with fewer pictures
   * @param slipped whether the display had to show the picture before the last one once more, though the time does not tell, see beat.ts
   * @returns whether it is time for a picture
   */
  turn(at: number, moving: boolean, slipped = false): boolean {
    if (this.stirred || moving) {
      this.until = at + LINGER;
      this.stirred = false;
    }
    const calm = at >= this.until;
    this.watch(at - this.turned);
    this.turned = at;
    this.painted = false;
    const since = at - this.drawn;
    // The clock of a browser is never quite even, half a turn too early is still in time.
    if (this.drawn >= 0 && since >= 0 && since < (this.every(calm) - 0.5) * this.tick) return false;
    this.second = this.steady && !calm && since > 0;
    if (this.second) this.look(since + (slipped ? this.tick : 0));
    this.steady = !calm;
    this.drawn = at;
    return (this.painted = true);
  }

  /** Finds out how fast the display is. A picture that takes long holds up the next turn, so after one of those it can only be faster than it seems. */
  private watch(dt: number): void {
    if (!(dt > 0.002 && dt < PAUSE)) return;
    const list = this.painted ? this.busy : this.honest;
    if (list.push(dt) < TURNS) return;
    const middle = list.sort((a, b) => a - b)[TURNS >> (this.painted ? 2 : 1)];
    list.length = 0;
    if (!this.painted || middle < this.tick) this.tick = middle;
  }

  /** Takes note of one picture at full pace. */
  private look(dt: number): void {
    if (dt > PAUSE) return this.settle();
    this.useless = Math.max(0, this.useless - dt);
    if (this.skip > 0) return void (this.skip -= dt);
    const all = this.times;
    all.push(dt);
    this.spent += dt;
    if (all.length < (this.bold ? WINDOW.bold : WINDOW.pictures) && !(this.spent > WINDOW.seconds && all.length >= WINDOW.fewest)) return;
    all.sort((a, b) => a - b);
    const counted = all.length - Math.floor(all.length / WINDOW.hiccup);
    let time = 0;
    for (let i = 0; i < counted; i++) time += all[i] / counted;
    const { spent } = this;
    this.spent = all.length = 0;
    const fast = !this.halved && this.turns(FULL) > 1;
    const goal = fast ? this.tick * UNEVEN : Math.max(FULL, this.every(false) * this.tick);
    this.late = time > goal * (fast ? 1 : LATE);
    this.hopeless = !fast && time > goal * HOPELESS;
    if (this.late) this.lower(time, fast, goal);
    else if (time <= (fast ? this.tick : goal) * FINE) this.raise(spent);
  }

  private lower(time: number, fast: boolean, goal: number): void {
    this.good = 0;
    if (this.bold) this.wait = Math.min(WAIT.most, this.wait * 2);
    this.bold = false;
    if (fast) this.halved = true;
    else if (this.useless > 0) return;
    else if (this.step < SCALES.length - 1) {
      if (!this.step) this.before = time;
      this.step = this.hopeless ? SCALES.length - 1 : this.step + 1;
    } else if (this.before && time > this.before * (1 - GAIN) && time - goal > (this.before - goal) * LEFT) {
      // It was not the pixels, so they come back. Perhaps the display does not show more, as on a phone that saves power.
      this.step = 0;
      this.tick = Math.max(this.tick, time);
      this.useless = this.wait = Math.min(WAIT.most, Math.max(60, this.wait * 2));
    } else return;
    this.before = this.step ? this.before : 0;
    this.settle();
  }

  private raise(seconds: number): void {
    this.good += seconds;
    // What has been given back seems to hold.
    if (this.bold && this.good > WAIT.first / 2) this.bold = false;
    if (this.good < this.wait || (!this.step && !this.halved)) return;
    this.good = 0;
    this.bold = true;
    if (this.step) this.step--;
    else this.halved = false;
    this.settle();
  }
}

/** The pace of the scene that is on the page. */
export const pace = new Pace();

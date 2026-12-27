/**
 * When a picture is drawn, and with how many pixels. Both only ever change how much work there is and never what can be
 * seen: everything that moves goes by the time that has passed, not by the number of pictures.
 *
 * What counts is how long the pictures really take. Sixty of them a second are the goal on every display, whatever the
 * browser says about its speed: Safari calls the game less often as soon as the graphics chip falls behind, so there a chip
 * that is too slow looks just like a slow display.
 */

/** Seconds between two pictures, as often as anybody needs them. */
const FULL = 1 / 60;
/** So many turns of the display tell how fast it is. */
const TURNS = 24;
/** Longer than this is no slow picture but a pause. */
const PAUSE = 0.25;

/** The size of the picture on each side, as a share of its own, comes in steps this small. */
const STEP = 1 / 40;
/** Pixels of the picture for one of the page that are left on a fine display at least, and the smallest share of its own size any picture may shrink to. Between two and one and a half nobody sees a difference. */
const [DENSE, LEAST, COARSE] = [1.4, 0.7, 0.85];
export const floorOf = (sharp: number): number => Math.min(COARSE, Math.max(LEAST, DENSE / sharp));

/** One measurement: this many pictures, fewer right after some pixels have come back or when a second is over. One in so many is a hiccup and does not count. */
const WINDOW = { pictures: 50, bold: 20, fewest: 10, seconds: 1, hiccup: 14 };
/** Pictures that take this many times longer than they should are too slow, and those below the second number are in time. */
const [LATE, FINE] = [1.045, 1.03];
/** A display that is faster than anybody needs may miss this much before it gets fewer but even pictures. */
const UNEVEN = 1.35;
/** When they take this many times longer, fewer pixels alone cannot make up for it. */
const HOPELESS = 1.6;
/** Share of the time of a picture that goes by its pixels, as a guess, and the share of the goal that the next size aims at, so that some room is left. */
const [BY_PIXELS, AIM] = [0.75, 0.92];
/** Whether a picture of the smaller size `to` has been faster by enough to tell that it was the pixels. */
const saves = (from: number, before: number, to: number, after: number) => after <= before * (1 - GAIN * BY_PIXELS * (1 - (to / from) ** 2));
/** Fewer pixels have to save this share of what they should, or they are not what takes so long. */
const GAIN = 0.15;
/**
 * Seconds without a late picture before a few pixels are given back. A size that has been too large already gets its next
 * chance after the second number. Whenever that was too early, the next wait is twice as long.
 */
const WAIT = { first: 10, again: 90, most: 900 };
/** Seconds in which nothing is tried after fewer pixels have been of no use. They get twice as many each time. */
const USELESS = 60;
/** Seconds after a change that are not looked at. */
const SETTLE = 0.3;
/** Seconds of a picture, measured before anybody sees it, that leave no room for anything else the device has to do. */
const TIGHT = 0.0155;

/** Why the size of the picture has changed: what a picture cost behind the loading screen, what was right the last time, late pictures, no use of fewer pixels, or room for more. */
export type Why = "cost" | "known" | "late" | "useless" | "room";
export type Change = { why: Why; from: number; to: number; /** Milliseconds a picture took. */ time: number; /** When it happened, in seconds. */ at: number };

/**
 * Keeps the pictures coming evenly with a budget of pixels: as many millions as the device can draw sixty times a second.
 * The budget does not depend on the window, a small one may have all of its pixels where a large one may not.
 */
export class Pace {
  /** Pixels of the picture at its full size, and how many of them there are for one of the page. */
  private pixels = 0;
  private sharp = 1;
  /** Pixels there may be. Infinite until some have been too many. */
  private budget = Infinity;
  private share = 1;
  /** Fewest pixels that have been too many. */
  private over = Infinity;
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
  /** Whether the last picture came at its time, and whether the one before did so as well. */
  private steady = false;
  private second = false;
  private skip = SETTLE;
  /** The size before some pixels were taken away and how long a picture took then, until it is known whether that has been of any use. */
  private before: { share: number; time: number } | null = null;
  /** The size that seemed to be of no use, and how long a picture took then. If they take longer again without it, it has been of use after all. */
  private doubt: { share: number; time: number } | null = null;
  private good = 0;
  private again: number = WAIT.again;
  /** The size before something has been given back just now, 1 for a fast display that gets all pictures again. Null once that seems to hold. */
  private bold: number | null = null;
  /** Seconds in which nothing is tried, because it has been of no use. */
  private useless = 0;
  private rest: number = USELESS;
  private late: boolean | null = null;
  private hopeless = false;
  /** The slowest measurement while nothing may change. */
  private worst = 0;

  /** True while nothing about the pictures may change, because the player is watching a needle or the ball. What is measured then counts afterwards. */
  hold = false;
  /** The last change of the size, for the panel. */
  last: Change | null = null;
  /** Called with every change of the budget, in pixels. */
  onBudget: (pixels: number) => void = () => {};

  /** Share of its full size that the picture has right now, on each side. */
  get scale(): number {
    return this.share;
  }
  /** Pixels the picture may have, infinite while there is no reason for a limit. */
  get limit(): number {
    return this.budget;
  }
  /** True for a picture that came right after the one before it, only these say how fast the device is. */
  get full(): boolean {
    return this.second;
  }
  /** True while there is still something to try before a lower level of detail is the answer. */
  get open(): boolean {
    return !this.hopeless && (this.late === null || (this.late && this.useless <= 0 && this.share > floorOf(this.sharp)));
  }

  /** There have been no pictures on purpose, so the next one says nothing about the device. */
  skipOne(): void {
    this.steady = false;
  }
  /** Starts all over, with another level of detail or another scene. `budget` is what the device could do the last time. */
  reset(budget = Infinity): void {
    const measured = this.last?.why === "cost" && budget === this.budget ? this.last : null;
    this.tick = FULL;
    this.halved = this.steady = this.second = this.hopeless = false;
    this.good = this.useless = this.worst = 0;
    this.before = this.doubt = this.last = this.bold = null;
    this.over = Infinity;
    this.again = WAIT.again;
    this.rest = USELESS;
    this.budget = budget;
    this.share = this.fitting();
    if (measured) this.last = measured;
    else if (this.share < 1) this.last = { why: "known", from: 1, to: this.share, time: 0, at: this.turned };
    this.settle();
  }
  /** Tells how large the picture is at its full size: how many pixels it has, and how many of them for one of the page. */
  stage(pixels: number, sharp: number): void {
    if (pixels === this.pixels && sharp === this.sharp) return;
    this.pixels = pixels;
    this.sharp = sharp;
    this.share = this.fitting();
    this.settle();
  }
  /** Takes what a picture of full size has cost behind the loading screen as a first guess, in seconds. What is known from the last time is worth more, and only the real pictures tell for sure. */
  guess(time: number): void {
    if (time > TIGHT && this.pixels && this.share === 1) this.change("cost", Math.max(COARSE, this.smaller(time)), time);
  }

  private settle(): void {
    this.times.length = this.spent = 0;
    this.skip = SETTLE;
    this.late = null;
  }

  /** The largest size that the budget allows. */
  private fitting(): number {
    if (!this.pixels || this.budget >= this.pixels) return 1;
    return Math.max(floorOf(this.sharp), Math.floor(Math.sqrt(this.budget / this.pixels) / STEP + 1e-6) * STEP);
  }
  /** The size at which such a picture would be in time, no larger than one step below the one it has. */
  private smaller(time: number): number {
    const saved = (time - FULL * AIM) / (BY_PIXELS * time);
    const share = this.share * Math.sqrt(Math.max(0.1, 1 - saved));
    return Math.max(floorOf(this.sharp), Math.min(Math.round(share / STEP) * STEP, this.share - STEP));
  }
  private change(why: Why, to: number, time: number): void {
    this.last = { why, from: this.share, to, time: time * 1000, at: this.turned };
    this.share = to;
    this.budget = to < 1 ? Math.ceil(this.pixels * to * to) : Infinity;
    this.onBudget(this.budget);
  }

  /** So many turns of the display fit into one picture. */
  private get turns(): number {
    return Math.max(1, Math.floor(FULL / this.tick + 0.1));
  }

  /**
   * Called at every turn of the display.
   * @param at      time in seconds
   * @param slipped whether the display had to show the picture before the last one once more, though the time does not tell, see beat.ts
   * @returns whether it is time for a picture. That is always so, but for a display which is faster than needed and too fast for this device.
   */
  turn(at: number, slipped = false): boolean {
    this.watch(at - this.turned);
    this.turned = at;
    this.painted = false;
    if (!this.hold && this.worst) {
      const time = this.worst;
      this.worst = 0;
      this.lower(time);
    }
    const since = at - this.drawn;
    // The clock of a browser is never quite even, half a turn too early is still in time.
    if (this.halved && this.drawn >= 0 && since >= 0 && since < (this.turns - 0.5) * this.tick) return false;
    this.second = this.steady && since > 0;
    if (this.second) this.look(since, slipped ? this.tick : 0);
    this.steady = true;
    this.drawn = at;
    return (this.painted = true);
  }

  /** Finds out whether the display is faster than needed. A picture that takes long holds up the next turn, so after one of those it can only be faster than it seems. */
  private watch(dt: number): void {
    if (!(dt > 0.002 && dt < PAUSE)) return;
    const list = this.painted ? this.busy : this.honest;
    if (list.push(dt) < TURNS) return;
    const middle = list.sort((a, b) => a - b)[TURNS >> (this.painted ? 2 : 1)];
    list.length = 0;
    if (!this.painted || middle < this.tick) this.tick = Math.min(FULL, middle);
  }

  /** Takes note of one picture. `more` is how much longer than that the one before could be seen. */
  private look(dt: number, more: number): void {
    if (dt > PAUSE) return this.settle();
    this.useless = Math.max(0, this.useless - dt);
    if (this.skip > 0) return void (this.skip -= dt);
    const all = this.times;
    all.push(dt + more);
    this.spent += dt;
    if (all.length < (this.bold === null ? WINDOW.pictures : WINDOW.bold) && !(this.spent > WINDOW.seconds && all.length >= WINDOW.fewest)) return;
    all.sort((a, b) => a - b);
    const counted = all.length - Math.floor(all.length / WINDOW.hiccup);
    let seen = 0;
    for (let i = 0; i < counted; i++) seen += all[i] / counted;
    const { spent, fast } = this;
    /** What the device needs for one. */
    const time = Math.min(seen, spent / all.length);
    this.spent = all.length = 0;
    this.late = seen > (fast ? this.tick * UNEVEN : FULL * LATE);
    this.hopeless = time > FULL * HOPELESS;
    if (this.late) {
      if (this.hold) this.worst = Math.max(this.worst, time);
      else this.lower(time);
    } else if (seen <= (fast ? this.tick : FULL) * FINE) this.raise(spent);
  }

  /** True while a display that is faster than needed gets all the pictures it can show. */
  private get fast(): boolean {
    return !this.halved && this.turns > 1;
  }

  private lower(time: number): void {
    this.good = 0;
    const { share, fast, bold } = this;
    this.bold = null;
    if (bold !== null) {
      // It was too early for more. The next try has to wait longer, and the size before has been just right.
      this.again = Math.min(WAIT.most, this.again * 2);
      if (bold < share) return this.shrink(bold, time, false);
    }
    const floor = floorOf(this.sharp);
    if (fast && time < FULL * LATE) return this.halve();
    if (this.doubt) {
      const { share: less, time: then } = this.doubt;
      this.doubt = null;
      if (saves(share, time, less, then)) {
        this.useless = 0;
        this.rest = USELESS;
        return this.shrink(less, time, false);
      }
    }
    if (this.useless > 0) return;
    if (this.before) {
      const { share: from, time: old } = this.before;
      if (!saves(from, old, share, time)) {
        // Perhaps there was only more to be drawn in the meantime. The smallest size tells for sure.
        if (share > floor) return this.shrink(floor, time);
        // It was not the pixels, so they come back. Perhaps the display does not show more, as on a phone that saves power.
        this.useless = this.rest;
        this.rest = Math.min(WAIT.most, this.rest * 2);
        this.before = null;
        this.doubt = { share, time };
        this.change("useless", from, time);
        return this.settle();
      }
      this.before = null;
    }
    if (share > floor) this.shrink(this.hopeless ? floor : this.smaller(time), time);
    else if (fast) this.halve();
  }
  private shrink(to: number, time: number, unsure = true): void {
    const { share } = this;
    this.over = Math.min(this.over, this.pixels * share * share);
    if (unsure) this.before ??= { share, time };
    this.change("late", to, time);
    this.settle();
  }
  /** Half as many pictures, but all at the same distance. */
  private halve(): void {
    this.halved = true;
    this.settle();
  }

  private raise(seconds: number): void {
    this.good += seconds;
    // The size before is no longer needed to tell whether fewer pixels are of any use: they are.
    this.before = null;
    // What has been given back seems to hold.
    if (this.good > WAIT.first / 2) this.bold = null;
    if (this.hold || (this.share === 1 && !this.halved)) return;
    const next = Math.min(1, this.share + STEP * 2);
    const known = this.share < 1 ? this.pixels * next * next >= this.over * 0.98 : true;
    if (this.good < (known ? this.again : WAIT.first)) return;
    this.good = 0;
    this.bold = this.share;
    if (this.share < 1) this.change("room", next, FULL);
    else this.halved = false;
    this.settle();
  }
}

/** The pace of the scene that is on the page. */
export const pace = new Pace();

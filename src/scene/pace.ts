/**
 * When a picture is drawn, and with how many pixels. Both only ever change how much work there is and never what can be
 * seen: everything that moves goes by the time that has passed, not by the number of pictures.
 *
 * What counts is how long the pictures really take. Sixty of them a second are the goal on every display, whatever the
 * browser says about its speed: Safari calls the game less often as soon as the graphics chip falls behind, so there a chip
 * that is too slow looks just like a slow display.
 *
 * A single picture that takes long says nothing about the chip: something has just been counted, sent or cleaned up. So
 * only what the pictures take all the time makes them smaller.
 *
 * Another size means another canvas, and while the browser gets the memory for it a picture or two are missing. So there is
 * one time for it: behind the curtain between two holes, see `between`. What a whole hole has told decides there, in large
 * steps and with some room left, so that the size does not go back and forth. Only on the first hole of a visit nobody knows
 * anything yet, so there it may happen once on the way to the ball.
 *
 * What is known from the last visit is only a guess to begin with. As soon as a hole has gone by in time the pixels come
 * back, a step after each hole up to all of them. They go only when picture after picture has been late for seconds, and
 * nothing counts that has not been the game: a screenshot, another app, or the panel that measures something, see `rest`.
 */

/** Seconds between two pictures, as often as anybody needs them. */
const FULL = 1 / 60;
/** So many turns of the display tell how fast it is. */
const TURNS = 24;
/** Longer than this is no slow picture but a pause. */
const PAUSE = 0.25;

/** The size of the picture on each side, as a share of its own, comes in steps this small. */
const STEPS = 40;
/** The size next to this one that is a whole number of steps. */
const snap = (share: number, how: (v: number) => number = Math.round): number => how(share * STEPS) / STEPS;
/** Pixels of the picture for one of the page that are left on a fine display at least, and the smallest share of its own size any picture may shrink to. Between two and one and a half nobody sees a difference. */
const [DENSE, LEAST, COARSE] = [1.4, 0.7, 0.85];
/** @param least pixels for one of the page that have to be left whatever happens, see `leastOf` in quality.ts */
export const floorOf = (sharp: number, least = 0): number =>
  Math.min(1, snap(Math.max(Math.min(COARSE, Math.max(LEAST, DENSE / sharp)), least / sharp), (v) => Math.ceil(v - 1e-6)));

/** One measurement: this many pictures, or fewer when a second is over. */
const WINDOW = { pictures: 50, fewest: 10, seconds: 1 };
/**
 * Its pictures are taken in so many groups, one after the other, and the group in the middle counts. A few stalls spoil no
 * more than their own groups, but a display that misses one turn in three shows in all of them.
 */
const GROUPS = 5;
/** So many measurements in a row have to be too slow before anybody believes it. */
const SURE = 2;
/** Pictures that take this many times longer than they should are too slow, and those below the second number are in time. */
const [LATE, FINE] = [1.045, 1.03];
/** A display that is faster than anybody needs may miss this much before it gets fewer but even pictures. */
const UNEVEN = 1.35;
/** When they take this many times longer, fewer pixels alone cannot make up for it. Nobody should have to wait for the end of the hole then. */
const HOPELESS = 1.6;
/** Share of the time of a picture that goes by its pixels, as a guess, and the share of the goal that the next size aims at. The rest is room for the harder parts of the next hole. */
const [BY_PIXELS, AIM] = [0.75, 0.85];
/** Whether a picture of the smaller size `to` has been faster by enough to tell that it was the pixels. */
const saves = (from: number, before: number, to: number, after: number) => after <= before * (1 - GAIN * BY_PIXELS * (1 - (to / from) ** 2));
/** Fewer pixels have to save this share of what they should, or they are not what takes so long. */
const GAIN = 0.15;
/** The size changes by this much at least, or by as much as there is left. */
const BIG = 0.15;
/**
 * What a hole has to tell: so many measurements, or it says nothing. When more than the first share of them were too slow, and
 * at least so many, the next hole gets fewer pixels. It is an easy hole when there were only a few, and after so many of those
 * in a row some pixels come back. Once a size has been too large on this visit it takes much longer, and twice as long
 * whenever that was too early.
 */
const HOLE = { fewest: 8, slow: 0.2, many: 5, easy: 0.08, row: 1, burnt: 6 };
/** So many measurements in a row have to be hopeless before something is done in the middle of a hole. Those are seconds, and a screenshot is over by then. */
const DIRE = 4;
/** Seconds in which a fast display has to be in time before it gets all of its pictures again. Whenever that was too early, the next wait is twice as long. */
const WAIT = { fast: 90, most: 900 };
/** Seconds after a change that are not looked at. */
const SETTLE = 0.3;
/** The same after a disturbance that has nothing to do with the game. The browser needs a moment to find its pace again. */
const REST = 1.5;

/** Why the size of the picture has changed: what was right the last time, late pictures, no use of fewer pixels, or room for more. */
export type Why = "known" | "late" | "useless" | "room";
export type Change = { why: Why; from: number; to: number; /** Milliseconds a picture took. */ time: number; /** When it happened, in seconds. */ at: number };

/**
 * Keeps the pictures coming evenly with a budget of pixels: as many millions as the device can draw sixty times a second.
 * The budget does not depend on the window, a small one may have all of its pixels where a large one may not.
 */
export class Pace {
  /** Pixels of the picture at its full size, and how many of them there are for one of the page. */
  private pixels = 0;
  private sharp = 1;
  /** The smallest share of its size it may shrink to. */
  private floor = floorOf(1);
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
  /** Pictures of this measurement, how much longer than that the ones before them could be seen, and how long all of them took. */
  private readonly times: number[] = [];
  private readonly more: number[] = [];
  private spent = 0;
  private turned = -1;
  private drawn = -1;
  /** Whether the last picture came at its time, and whether the one before did so as well. */
  private steady = false;
  private second = false;
  private skip = SETTLE;
  /** How many measurements of this hole there were, and how long a picture took in those that were too slow. */
  private looks = 0;
  private readonly slows: number[] = [];
  /** Easy holes in a row, and how many of them it takes once a size has been too large. */
  private easy = 0;
  private burnt: number = HOLE.burnt;
  /** Seconds of pictures that are still not looked at after a disturbance. */
  private deaf = 0;
  /** Whether the last picture came after a pause. */
  private paused = false;
  /** The size before some pixels were taken away and how long a picture took then, until it is known whether that has been of any use. */
  private before: { share: number; time: number } | null = null;
  /** Fewer pixels have been of no use, so nothing is tried any more. */
  private useless = false;
  /** Seconds that the pictures have been in time, and how many of them are needed for all pictures of a fast display. */
  private good = 0;
  private again: number = WAIT.fast;
  private late: boolean | null = null;
  /** Measurements in a row that have been too slow. */
  private slow = 0;
  private hopeless = false;
  /** The first hole of a visit, as long as nothing has been changed on it. */
  private first = true;
  /** How long a picture takes when that cannot wait for the end of the hole, and whether something has been done about it on this hole already. */
  private urgent = 0;
  private helped = false;

  /** True while nothing at all about the pictures may change, because the player aims, or watches a needle or the ball. */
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
  /** Seconds between the last picture and the one before it. */
  took = 0;
  /** True for a picture that came right after the one before it, only these say how fast the device is. */
  get full(): boolean {
    return this.second;
  }
  /** True while there is still something to try before a lower level of detail is the answer. */
  get open(): boolean {
    return !this.hopeless && (this.late === null || (this.late && !this.useless && this.share > this.floor));
  }

  /** There have been no pictures on purpose, so the next one says nothing about the device. */
  skipOne(): void {
    this.steady = false;
  }
  /** Something has held up the pictures that is not the game. Whatever comes right after it says nothing about the device either. */
  rest(): void {
    this.steady = this.second = false;
    this.deaf = REST;
    this.settle();
  }
  /** Starts all over, with another level of detail or another scene. `budget` is what the device could do the last time. */
  reset(budget = Infinity): void {
    this.tick = FULL;
    this.halved = this.steady = this.second = this.hopeless = this.useless = this.helped = false;
    this.first = true;
    this.good = this.easy = this.urgent = 0;
    this.before = this.last = null;
    this.over = Infinity;
    this.again = WAIT.fast;
    this.burnt = HOLE.burnt;
    this.deaf = 0;
    this.budget = budget;
    this.share = this.fitting();
    this.recall();
    this.settle();
    this.forget();
  }
  /** Tells the panel about a size that comes from the last time. */
  private recall(): void {
    if (!this.last && this.share < 1) this.last = { why: "known", from: 1, to: this.share, time: 0, at: this.turned };
  }
  /** Tells how large the picture is at its full size: how many pixels it has, how many of them for one of the page, and how many of those have to be left. */
  stage(pixels: number, sharp: number, least = 0): void {
    const floor = floorOf(sharp, least);
    if (pixels === this.pixels && sharp === this.sharp && floor === this.floor) return;
    this.pixels = pixels;
    this.sharp = sharp;
    this.floor = floor;
    this.share = this.fitting();
    this.recall();
    this.settle();
  }

  private settle(): void {
    this.times.length = this.more.length = this.spent = this.slow = 0;
    this.skip = SETTLE;
    this.late = null;
  }
  private forget(): void {
    this.looks = this.slows.length = 0;
  }

  /** The largest size that the budget allows. */
  private fitting(): number {
    if (!this.pixels || this.budget >= this.pixels) return 1;
    return Math.max(this.floor, snap(Math.sqrt(this.budget / this.pixels), (v) => Math.floor(v + 1e-6)));
  }
  /** The size at which such a picture would be in time, at least one large step below the one it has. */
  private smaller(time: number): number {
    const saved = (time - FULL * AIM) / (BY_PIXELS * time);
    const share = this.share * Math.sqrt(Math.max(0.1, 1 - saved));
    return Math.max(this.floor, snap(Math.min(share, this.share - BIG)));
  }
  private change(why: Why, to: number, time: number): void {
    this.last = { why, from: this.share, to, time: time * 1000, at: this.turned };
    this.share = to;
    this.budget = to < 1 ? Math.ceil(this.pixels * to * to) : Infinity;
    this.onBudget(this.budget);
    this.settle();
  }

  /**
   * Nobody can see the scene, and the next hole is about to be drawn for the first time. What the last one has told decides
   * how large the pictures are from now on.
   * @returns whether they have another size
   */
  between(): boolean {
    const { looks, slows, share } = this;
    const [many, times] = [slows.length, slows.sort((a, b) => a - b).slice()];
    this.forget();
    this.helped = this.first = false;
    this.urgent = 0;
    this.settle();
    if (looks < HOLE.fewest) return false;
    if (isMuch(many, looks)) {
      this.easy = 0;
      this.lower(times[many >> 1]);
    } else {
      this.before = null;
      this.easy = many <= looks * HOLE.easy ? this.easy + 1 : 0;
      if (this.easy >= (this.over < Infinity ? this.burnt : HOLE.row)) this.raise();
    }
    return this.share !== share;
  }
  /** The scene goes away in the middle of a hole. What that has told holds for the next game. */
  leave(): void {
    this.between();
  }

  private get isHard(): boolean {
    return this.looks >= HOLE.fewest && isMuch(this.slows.length, this.looks);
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
    if (this.urgent && !this.hold) this.help();
    else if (this.first && !this.hold && this.isHard) this.between();
    const since = at - this.drawn;
    // The clock of a browser is never quite even, half a turn too early is still in time.
    if (this.halved && this.drawn >= 0 && since >= 0 && since < (this.turns - 0.5) * this.tick) return false;
    this.took = this.drawn >= 0 ? Math.max(0, since) : 0;
    // The page was away, or something has stopped all of it. One pause after the other is simply a very slow device.
    const paused = this.took > PAUSE;
    if (paused && !this.paused) this.rest();
    this.paused = paused;
    this.second = this.steady && since > 0 && this.deaf <= 0;
    this.deaf = Math.max(0, this.deaf - Math.min(this.took, PAUSE));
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
    if (this.skip > 0) return void (this.skip -= dt);
    const { times, more: held, fast } = this;
    times.push(dt);
    held.push(dt + more);
    this.spent += dt;
    if (times.length < WINDOW.pictures && !(this.spent > WINDOW.seconds && times.length >= WINDOW.fewest)) return;
    const seen = usual(held);
    /** What the device needs for one. */
    const time = usual(times);
    const { spent } = this;
    this.spent = times.length = held.length = 0;
    const late = seen > (fast ? this.tick * UNEVEN : FULL * LATE);
    this.slow = late ? this.slow + 1 : 0;
    const sure = this.slow >= SURE;
    this.late = late && !sure ? null : late;
    this.hopeless = sure && time > FULL * HOPELESS;
    // Fewer pictures on a fast display cost nothing, so whatever they put right says nothing about the pixels.
    if (fast && late) {
      this.good = 0;
      if (sure) this.urgent = time;
      return;
    }
    this.looks++;
    if (late) this.slows.push(time);
    if (this.hopeless && this.slow >= DIRE) this.urgent = time;
    this.good = !late && seen <= (fast ? this.tick : FULL) * FINE ? this.good + spent : 0;
    if (!this.halved || this.hold || this.good < this.again) return;
    // Perhaps the display can have all of its pictures again.
    this.halved = false;
    this.again = Math.min(WAIT.most, this.again * 2);
    this.good = 0;
    this.settle();
  }

  /** True while a display that is faster than needed gets all the pictures it can show. */
  private get fast(): boolean {
    return !this.halved && this.turns > 1;
  }

  /** Something has to be done at once: a fast display gets half as many pictures, all at the same distance. If the pictures are far too slow, they lose all the pixels they can, but only once on each hole. */
  private help(): void {
    const time = this.urgent;
    this.urgent = 0;
    if (this.fast) {
      this.halved = true;
      return this.settle();
    }
    if (this.helped || this.useless || this.share <= this.floor) return;
    this.helped = true;
    this.shrink(this.floor, time);
  }

  private lower(time: number): void {
    const { share, before } = this;
    if (this.useless) return;
    if (before && !saves(before.share, before.time, share, time)) {
      // It was not the pixels, so they come back. Perhaps the display does not show more, as on a phone that saves power.
      this.useless = true;
      this.before = null;
      return this.change("useless", before.share, time);
    }
    if (share > this.floor) this.shrink(this.smaller(time), time);
  }
  private shrink(to: number, time: number): void {
    const { share } = this;
    this.over = Math.min(this.over, this.pixels * share * share);
    this.before = { share, time };
    this.forget();
    this.change("late", to, time);
  }
  private raise(): void {
    const { share } = this;
    const to = Math.min(1, snap(share + BIG));
    if (share === 1) return;
    this.easy = 0;
    // It gets another chance, but should that be too much again, the next one is a long time off.
    if (this.over < Infinity) this.burnt *= 2;
    this.over = Infinity;
    this.change("room", to, FULL);
  }
}

/** Whether so many slow measurements are more than a bad moment. */
const isMuch = (slow: number, looks: number): boolean => slow >= HOLE.many && slow > looks * HOLE.slow;

/** How long a picture takes as a rule: the mean of the middle one of some groups. */
function usual(times: readonly number[]): number {
  const means = Array.from({ length: GROUPS }, (_, g) => {
    const group = times.slice(Math.round((g * times.length) / GROUPS), Math.round(((g + 1) * times.length) / GROUPS));
    return group.reduce((sum, t) => sum + t, 0) / group.length;
  });
  return means.sort((a, b) => a - b)[GROUPS >> 1];
}

/** The pace of the scene that is on the page. */
export const pace = new Pace();

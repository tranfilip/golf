/** How the strip of cards on the home page moves. Places are pixels from its beginning, times are milliseconds. */

/** How hard the strip is pulled to where it stops, for 1 ms: after a swipe it runs out slowly, after a click it hurries. */
export const PULL = { swipe: 0.007, click: 0.013 };
/** A strip that is let go gets this many milliseconds of its speed further. With this pull it then slows down evenly. */
const RUN = 2 / PULL.swipe;
/** Pixels in a millisecond that are a flick, and the share of a card that is far enough without one. Either brings the next card at least. */
const FLICK = 0.15;
const ENOUGH = 0.2;
/** Beyond its ends the strip follows a finger only by this share. */
const TOUGH = 0.35;
/** Nobody sees a smaller distance or a slower movement than these. */
const STILL = { way: 0.4, speed: 0.01 };

const nearest = (stops: number[], x: number) => stops.reduce((best, s) => (Math.abs(s - x) < Math.abs(best - x) ? s : best), stops[0] ?? 0);

/** Where a strip stops that is let go. `from` is where it was taken. One that has been flicked never turns round. */
export function stopFor(stops: number[], from: number, at: number, speed: number): number {
  const flick = Math.abs(speed) > FLICK;
  if (flick) {
    const ahead = stops.filter((s) => (speed > 0 ? s > at : s < at));
    return nearest(ahead.length ? ahead : stops, at + speed * RUN);
  }
  const [start, goal] = [nearest(stops, from), nearest(stops, at)];
  if (goal !== start) return goal;
  const next = (at > start ? stops.find((s) => s > start + 1) : stops.filter((s) => s < start - 1).pop()) ?? start;
  return Math.abs(at - start) > Math.abs(next - start) * ENOUGH ? next : start;
}

/** Runs to a place and stops there without ever passing it, whatever speed it begins with. */
export class Glide {
  at = 0;
  speed = 0;
  /** Where it is running to, null while it stands or a hand holds it. */
  goal: number | null = null;
  private pull = PULL.click;
  private from = 0;
  private begun = 0;
  private since: number | null = null;
  /** Time of the last picture. */
  private seen = -Infinity;

  to(goal: number, pull: number, speed = this.speed): void {
    const left = goal - this.at;
    // Faster than this it would run over the end and come back.
    const most = pull * Math.abs(left);
    this.begun = left > 0 ? Math.min(speed, most) : Math.max(speed, -most);
    [this.goal, this.pull, this.from, this.since] = [goal, pull, this.at, null];
  }

  /** A hand has it, or it is put somewhere at once. */
  put(at: number): void {
    this.at = at;
    this.speed = 0;
    this.goal = null;
  }

  /**
   * Called for every picture, also while a hand holds it.
   * @returns whether it still moves
   */
  step(now: number): boolean {
    const before = this.seen;
    this.seen = now;
    if (this.goal === null) return false;
    // It has been let go right after the picture before, and goes on from there without a pause.
    this.since ??= now - before < 60 ? before : now - 8;
    const t = Math.max(0, now - this.since);
    const fade = Math.exp(-this.pull * t);
    const off = this.from - this.goal;
    const push = this.begun + this.pull * off;
    this.at = this.goal + (off + push * t) * fade;
    this.speed = (this.begun - this.pull * push * t) * fade;
    if (Math.abs(this.at - this.goal) > STILL.way || Math.abs(this.speed) > STILL.speed) return true;
    this.put(this.goal);
    return false;
  }
}

/** Where a finger puts the strip that has been taken at `from` and pulled by `by`. */
export function pulled(from: number, by: number, end: number): number {
  const at = from + by;
  return at < 0 ? at * TOUGH : at > end ? end + (at - end) * TOUGH : at;
}

/** Speed of a hand over its last moments. Single events come too unevenly for that, one that is late brings the way of two. */
export class Hand {
  private marks: { x: number; at: number }[] = [];
  add(x: number, at: number): void {
    this.marks = [...this.marks.filter((m) => at - m.at < 100), { x, at }];
  }
  speed(at: number): number {
    const [first] = this.marks;
    const last = this.marks[this.marks.length - 1];
    // One that has rested before it left has no speed.
    return !first || at - last.at > 60 || last === first ? 0 : (last.x - first.x) / Math.max(16, last.at - first.at);
  }
}

/** Longest time between two events of the same swipe. */
const TOGETHER = 140;
/** A swipe that has once been fast and so many milliseconds later is down to this share of its best speed has been let go. */
const EBB = { fast: 0.35, share: 0.6, after: 60 };
/**
 * What the system sends after a swipe gets slower by itself at least like this, in milliseconds. Only so many events in a
 * row that are clearly faster are fingers again.
 */
const ECHO = { fade: 500, above: 1.6, least: 0.12, events: 3 };

/**
 * Two fingers on a touchpad. The page only hears of pixels, and the system goes on sending some when the fingers have left
 * long ago. So whoever listens is told when to follow and when to let go: what comes after that is only an echo.
 */
export class Swipe {
  speed = 0;
  private last = -Infinity;
  private way = 0;
  private hand = new Hand();
  private best = 0;
  private bestAt = 0;
  private again = 0;
  /** How fast it was when it was let go, and when. */
  private echo: { speed: number; at: number } | null = null;

  /** @returns what to do with these pixels */
  turn(by: number, at: number): "begin" | "follow" | "let go" | "ignore" {
    const gap = at - this.last;
    this.last = at;
    if (gap > TOGETHER) this.hand = new Hand();
    this.hand.add((this.way += by), at);
    const now = this.hand.speed(at);
    let begin = gap > TOGETHER;
    if (this.echo && !begin) {
      const expected = Math.abs(this.echo.speed) * Math.exp(-(at - this.echo.at) / ECHO.fade);
      const back = now * this.echo.speed < 0 && Math.abs(now) > ECHO.least;
      this.again = back || Math.abs(now) > expected * ECHO.above + ECHO.least ? this.again + 1 : 0;
      if (this.again < ECHO.events) return "ignore";
      begin = true;
    }
    const slower = Math.abs(now) <= Math.abs(this.speed);
    this.speed = now;
    if (begin) {
      this.echo = null;
      this.best = this.again = 0;
      return "begin";
    }
    const fast = Math.abs(now);
    if (fast > this.best) [this.best, this.bestAt] = [fast, at];
    if (this.best < EBB.fast || fast > this.best * EBB.share || at - this.bestAt < EBB.after || !slower) return "follow";
    this.release(at);
    return "let go";
  }

  /** The events have stopped, or the strip has been let go. */
  release(at: number): void {
    this.echo = { speed: this.speed, at };
  }
}

/**
 * How evenly the pictures come, for the hidden panel: how many of them had one turn of the display between them, how many
 * two and how many anything else, and how far all of that is from the display on average. Counted on its own for each part
 * of a stroke, because the eye looks for something else in each of them. So one browser can be compared with another one.
 */

/** Turns a second of a display. A slower one is a fast one that misses some, or a browser that saves power. */
const RATES = [60, 75, 90, 100, 120, 144, 165, 240];
/** So many turns tell how fast it is, and by what share they may be off. */
const TURNS = 60;
const NEAR = 0.06;

export type Even = {
  /** Pictures, and how many of them came after one turn, after two, and after any other time. */
  all: number; one: number; two: number; other: number;
  /** Milliseconds between a picture and where the display wants it, on average. */
  off: number;
};
const none = (): Even => ({ all: 0, one: 0, two: 0, other: 0, off: 0 });

export class Rhythm {
  /** Milliseconds for one turn of the display. */
  tick = 1000 / RATES[0];
  private readonly parts = new Map<string, Even>();
  private readonly gaps = new Float64Array(TURNS);
  private n = 0;

  /** Starts to count anew. */
  clear(): void {
    this.parts.clear();
  }
  /** The time since the turn before, whether there was a picture or not. */
  turn(gap: number): void {
    this.gaps[this.n++] = gap;
    if (this.n < TURNS) return;
    this.n = 0;
    // Safari tells the time in whole milliseconds and a little early or late, so a single gap means little.
    const middle = this.gaps.sort().subarray(TURNS >> 2, TURNS - (TURNS >> 2)).reduce((sum, g) => sum + g, 0) / (TURNS - 2 * (TURNS >> 2));
    const rate = RATES.find((r) => Math.abs((middle * r) / 1000 - 1) < NEAR);
    // Another display is another beat, so nothing from before can be compared with it.
    if (rate && this.tick !== 1000 / rate) {
      this.tick = 1000 / rate;
      this.clear();
    }
  }
  /** The time since the picture before. */
  picture(part: string, gap: number): void {
    let p = this.parts.get(part);
    if (!p) this.parts.set(part, (p = none()));
    const turns = Math.round(gap / this.tick);
    p.all++;
    if (turns === 1) p.one++;
    else if (turns === 2) p.two++;
    else p.other++;
    p.off += (Math.abs(gap - this.tick) - p.off) / p.all;
  }
  of(part: string): Even {
    return this.parts.get(part) ?? none();
  }
}

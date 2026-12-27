/**
 * What a stall was made of. Between two turns of the display there is first the work of the game on its picture: the game
 * itself, and then all that is told to the graphics chip. After that the page belongs to everybody else: taps, timers,
 * React, the layout, the collector of garbage, and whatever the browser or a toolbar does there. The rest of the time the
 * page has nothing to do and waits for the chip and the display.
 *
 * No browser tells how long everybody else has taken, Safari least of all. So a clock beats every few milliseconds, and
 * for as long as it falls silent somebody has kept the page busy. It only runs while the panel is open.
 */
import type { Fresh, Job, Made, Turn } from "./watcher.ts";

/** Milliseconds between two beats of the clock, and how late one may be before that means anything. */
export const BEAT = 4;
const SLACK = 3;
/** So many stalls are kept. */
export const KEPT = 5;

export type Stall = {
  /** When it was over, and how long it was, in milliseconds. */
  at: number;
  long: number;
  /** What was being played when it began and when it was over. */
  from: string;
  to: string;
  /** Milliseconds for the game, for telling the chip what to draw, for everybody else, and without anything to do. */
  game: number;
  drawing: number;
  others: number;
  waiting: number;
  /** What the chip has got anew meanwhile, and whether the picture has got another size. */
  made: Made;
  resized: boolean;
  /** Names of what was drawn for the first time in the picture that took so long, and of the parts of the page that got a layer of their own meanwhile. */
  fresh: Fresh;
  page: string[];
  /** Work that is known by its name, with the milliseconds it took. All of it is a part of the numbers above. */
  jobs: [Job, number][];
};

const busyFor = (since: number): number => (since > BEAT + SLACK ? since - BEAT : 0);

export class Stalls {
  /** The last few, the newest one first. */
  readonly list: Stall[] = [];
  private before: { turn: Turn; phase: string } | null = null;
  private size = "";
  private resized = false;
  private beaten = -1;
  private busy = 0;
  private jobs: [Job, number][] = [];
  private page: string[] = [];

  /** The clock beats. */
  beat(now: number): void {
    if (this.beaten >= 0) this.busy += busyFor(now - this.beaten);
    this.beaten = now;
  }
  /** Something with a name has been done. */
  did(job: Job, time: number): void {
    this.jobs.push([job, time]);
  }
  /** A part of the page has got a layer of its own. */
  layer(name: string): void {
    if (!this.page.includes(name)) this.page.push(name);
  }
  /** Forgets the last turn, because the next one says nothing about it: the page was hidden, or the scene stood still. */
  skip(): void {
    this.before = null;
    this.clear();
  }
  private clear(): void {
    this.busy = 0;
    this.jobs = [];
    this.page = [];
  }

  /**
   * One turn of the display, told when the work on its picture is done.
   * @param phase what is being played now
   * @param most  the longest time between two turns that is no stall
   */
  turn(turn: Turn, phase: string, most: number): void {
    // The page has been free until its picture began, or somebody else was still busy then.
    this.beat(turn.began);
    const { before } = this;
    const long = before && !turn.first ? turn.at - before.turn.at : 0;
    if (before && long > most) {
      const { work, drawing, made } = before.turn;
      const others = Math.max(0, this.busy - work);
      this.list.unshift({
        at: turn.at, long, from: before.phase, to: phase, game: work - drawing, drawing, others, waiting: Math.max(0, long - work - others),
        made: { shaders: turn.made.shaders - made.shaders, maps: turn.made.maps - made.maps, shapes: turn.made.shapes - made.shapes },
        resized: this.resized, fresh: before.turn.fresh, page: this.page, jobs: this.jobs,
      });
      this.list.length = Math.min(this.list.length, KEPT);
    }
    this.clear();
    // The work on this picture belongs to the time until the next turn, just like what comes after it.
    this.beaten = turn.began;
    const size = turn.size.join();
    this.resized = !!this.size && size !== this.size;
    this.size = size;
    this.before = { turn, phase };
  }
}

/**
 * What a stall was made of. Between two turns of the display there is first the work of the game on its picture: the game
 * itself, and then all that is told to the graphics chip. After that the page belongs to everybody else: taps, timers,
 * React, the layout, the collector of garbage, and whatever the browser or a toolbar does there. The rest of the time the
 * page has nothing to do and waits for the chip and the display.
 *
 * No browser tells how long everybody else has taken, Safari least of all. So a clock beats every few milliseconds, and
 * for as long as it falls silent somebody has kept the page busy. It only runs while the panel is open.
 *
 * Some of everybody else say themselves when they begin and when they are done, and the panel measures what the browser makes of
 * the page: its style, its layout, and its layers. What is left then is mostly the collector of garbage. It does not say how long it has taken, but at
 * least it can be found out that it was there, see scales.ts.
 */
import type { Sweep } from "./scales.ts";
import type { Fresh, Job, LongFrame, Made, Turn, Who } from "./watcher.ts";

/** Milliseconds between two beats of the clock, and how late one may be before that means anything. */
export const BEAT = 4;
const SLACK = 3;
/** The browser may tell a moment later that it has tidied up, when the next picture is there already. So many milliseconds later it still belongs to the stall. */
const TOLD = 30;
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
  /** What `others` were made of, in milliseconds. */
  shares: Shares;
  /** How many things on the page have changed, and the components that React has drawn. */
  changes: number;
  drawn: string[];
  /** Names of the parts of the page that have changed. */
  touched: string[];
  /** The browser has tidied up its memory meanwhile. */
  sweep: Sweep | null;
  /** What the browser itself says about it, where it does. */
  frame: LongFrame | null;
};
/** React, what listens to fingers and keys, the sounds, what the game writes on the page, the browser with style and layout and with the layers, all jobs with a name, and what nobody has said anything about. */
export type Shares = { react: number; events: number; sounds: number; page: number; layout: number; paint: number; jobs: number; rest: number };
const noShares = (): Shares => ({ react: 0, events: 0, sounds: 0, page: 0, layout: 0, paint: 0, jobs: 0, rest: 0 });
const isShare = (who: Who): who is Exclude<Who, Job> => who in noShares();
/** Somebody who has begun and is not done yet, and the milliseconds that others have worked in between. */
type Open = { who: Who; from: number; inner: number; scene: boolean };

const busyFor = (since: number): number => (since > BEAT + SLACK ? since - BEAT : 0);

/** How many things on the page have changed, which parts, and what React has drawn. */
type News = { n: number; touched: string[]; drawn: string[] };
const nothing = (): News => ({ n: 0, touched: [], drawn: [] });
/** Every name once. */
function add(to: Pick<News, "touched" | "drawn">, { touched, drawn }: News): void {
  for (const name of touched) if (!to.touched.includes(name)) to.touched.push(name);
  for (const name of drawn) if (!to.drawn.includes(name)) to.drawn.push(name);
}
/** Whether most of a long turn lies in this stall. */
const within = (f: LongFrame, s: Stall): boolean => Math.min(f.at + f.long, s.at) - Math.max(f.at, s.at - s.long) > f.long / 2;

export class Stalls {
  /** The last few, the newest one first. */
  readonly list: Stall[] = [];
  private before: { turn: Turn; phase: string } | null = null;
  private size = "";
  private resized = false;
  private beaten = -1;
  private busy = 0;
  private jobs: [Job, number][] = [];
  /** Jobs that were done for the picture that is being worked on. They belong to the time after it. */
  private next: [Job, number][] = [];
  private page: string[] = [];
  private shares = noShares();
  private changes = 0;
  drawn: string[] = [];
  touched: string[] = [];
  /** What has changed since the browser has laid out the page the last time, and those of it that came before the last picture. The work that they make is still to come. */
  private unlaid = nothing();
  private owed = nothing();
  private frames: LongFrame[] = [];
  private sweep: Sweep | null = null;
  private readonly open: Open[] = [];

  /** The clock beats. */
  beat(now: number): void {
    if (this.beaten >= 0) this.busy += busyFor(now - this.beaten);
    this.beaten = now;
  }
  /**
   * Somebody begins to work. Every millisecond counts for one of them only: whatever begins before the first one is done is not his time.
   * @param scene whether it is a part of the work on a picture, which is counted on its own
   */
  begin(who: Who, now: number, scene = false): void {
    // Nobody hears the end of an event that somebody has kept to himself.
    if (who === "events" && this.open.at(-1)?.who === who) this.open.pop();
    if (who === "layout") {
      this.note(this.owed);
      this.unlaid = nothing();
      this.owed = nothing();
    }
    this.open.push({ who, from: now, inner: 0, scene });
  }
  end(now: number): void {
    const done = this.open.pop();
    if (!done) return;
    const { who, from, inner, scene } = done;
    const outer = this.open.at(-1);
    if (outer) outer.inner += now - from;
    const time = Math.max(0, now - from - inner);
    if (isShare(who)) {
      if (!scene) this.shares[who] += time;
    } else if (scene) this.next.push([who, time]);
    else {
      this.jobs.push([who, time]);
      this.shares.jobs += time;
    }
  }
  /** So many things on the page have changed, and these are the names of the parts. */
  changed(n: number, names: string[] = []): void {
    this.note({ n, touched: names, drawn: [] });
  }
  private note(news: News): void {
    add(this, news);
    this.changes += news.n;
    add(this.unlaid, news);
    this.unlaid.n += news.n;
  }
  /** The browser tells of a long turn. It may do so before the stall is known here, or a moment after it. */
  frame(frame: LongFrame): void {
    const stall = this.list.find((s) => within(frame, s));
    if (!stall) return void (this.frames = [...this.frames, frame].slice(-KEPT));
    if (!stall.frame || stall.frame.long < frame.long) stall.frame = frame;
  }
  /** React has drawn these components. */
  drew(names: string[]): void {
    this.note({ n: 0, touched: [], drawn: names });
  }
  /** The browser has just tidied up its memory. */
  swept(sweep: Sweep): void {
    const [last] = this.list;
    if (last && !last.sweep && sweep.at - last.at < TOLD) last.sweep = sweep;
    else this.sweep = sweep;
  }
  /** A part of the page has got a layer of its own. */
  layer(name: string): void {
    if (!this.page.includes(name)) this.page.push(name);
  }
  /** Forgets the last turn, because the next one says nothing about it: the page was hidden, or the scene stood still. */
  skip(): void {
    this.before = null;
    this.next = [];
    this.clear();
  }
  /** @param kept share of the time so far that belongs to what comes now */
  private clear(kept = 0): void {
    const { shares } = this;
    this.busy *= kept;
    this.shares = noShares();
    this.jobs = this.next;
    this.next = [];
    this.open.length = 0;
    if (kept) {
      for (const who of Object.keys(shares) as (keyof Shares)[]) this.shares[who] = shares[who] * kept;
      return;
    }
    this.owed = this.unlaid;
    this.unlaid = nothing();
    this.page = [];
    this.changes = 0;
    this.drawn = [];
    this.touched = [];
    this.sweep = null;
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
      const { shares } = this;
      const known = Object.values(shares).reduce((sum, time) => sum + time, 0);
      const others = Math.max(known, this.busy - work);
      shares.rest = others - known;
      this.list.unshift({
        at: turn.at, long, from: before.phase, to: phase, game: work - drawing, drawing, others, waiting: Math.max(0, long - work - others),
        made: { shaders: turn.made.shaders - made.shaders, maps: turn.made.maps - made.maps, shapes: turn.made.shapes - made.shapes },
        resized: this.resized, fresh: before.turn.fresh, page: this.page, jobs: this.jobs, shares, changes: this.changes, drawn: this.drawn, touched: this.touched, sweep: this.sweep, frame: null,
      });
      const [stall] = this.list;
      for (const f of this.frames) if (within(f, stall) && (stall.frame?.long ?? 0) < f.long) stall.frame = f;
      this.frames = [];
      this.list.length = Math.min(this.list.length, KEPT);
    }
    // Somebody was still busy when it was time for this picture, so the picture is late. A browser may tell the time when it should have been, and
    // then the wait seems to come after it. Whoever has held it up has held up the next one as well.
    const late = turn.began - turn.at;
    const jobs = late > BEAT + SLACK ? this.jobs : [];
    this.clear(jobs === this.jobs && this.busy ? Math.min(1, late / this.busy) : 0);
    this.jobs.unshift(...jobs);
    // The work on this picture belongs to the time until the next turn, just like what comes after it.
    this.beaten = turn.began;
    const size = turn.size.join();
    this.resized = !!this.size && size !== this.size;
    this.size = size;
    this.before = { turn, phase };
  }
}

/**
 * Whether the game itself moves evenly, for the hidden panel. When the pictures came is told in rhythm.ts, and here it is what
 * was in them: by how many steps the game has moved on from one to the next, and how far the camera and the ball went. On a
 * display that shows every picture once, each of them has to be one step further. One that is shown twice stands still for
 * a step, and one that makes up for it is a jump.
 */

/** Meters in a sixtieth of a second beyond which nothing has moved there: the picture has been cut. */
const CUT = 3;
/** Meters from one picture to the next that count as standing still, on average. */
const STILL = 1e-4;

export type Place = readonly [number, number, number];
/** How far something went from one picture to the next, the last three times. */
class Way {
  private at: Place | null = null;
  private last = NaN;
  private before = NaN;
  private sum = 0;
  private off = 0;
  private n = 0;

  /** Whatever comes next has nothing to do with it. */
  cut(): void {
    this.at = null;
    this.last = this.before = NaN;
  }
  to(now: Place, most: number): void {
    const { at, last, before } = this;
    this.at = now;
    if (!at) return;
    const far = Math.hypot(now[0] - at[0], now[1] - at[1], now[2] - at[2]);
    if (far > most) return this.cut();
    this.before = last;
    this.last = far;
    // Speeding up and slowing down is no fault. What counts is a way that does not fit in between the one before and the one after.
    const off = Math.abs(last - (before + far) / 2);
    if (Number.isNaN(off)) return;
    this.sum += last;
    this.off += off;
    this.n++;
  }
  /** By which share of itself it is off, on average. Not a number when nothing has moved. */
  get uneven(): number {
    return this.sum / this.n > STILL ? this.off / this.sum : NaN;
  }
}

/** A picture that was shown for this many milliseconds was a stall, which has a log of its own. */
const HELD = 49;

/** Pictures in which the game stood still, in which it moved by one step, and by more than that. `held` are those of the first kind that belong to a stall. */
type Part = { none: number; held: number; one: number; more: number; camera: Way; ball: Way };
export type Flow = { none: number; held: number; one: number; more: number; camera: number; ball: number };

export class Smooth {
  private readonly parts = new Map<string, Part>();
  private now = "";

  clear(): void {
    this.parts.clear();
    this.now = "";
  }
  /** What was before says nothing about the next picture. */
  cut(): void {
    this.now = "";
  }
  /**
   * One new picture.
   * @param turns turns of the display since the one before
   * @param steps how far the game has moved on since then, in turns of the display
   * @param tick  milliseconds for one of them
   */
  picture(part: string, turns: number, steps: number, tick: number, camera: Place, ball: Place): void {
    let p = this.parts.get(part);
    if (!p) this.parts.set(part, (p = { none: 0, held: 0, one: 0, more: 0, camera: new Way(), ball: new Way() }));
    if (part !== this.now) {
      p.camera.cut();
      p.ball.cut();
    }
    this.now = part;
    // For as long as there was no new picture the display has shown the old one again.
    const again = Math.max(0, Math.round(turns) - 1);
    p.none += again;
    if (again && turns * tick > HELD) p.held += again;
    const moved = Math.round(steps);
    if (moved < 1) p.none++;
    else if (moved === 1) p.one++;
    else p.more++;
    const most = (CUT * tick * Math.max(1, moved)) / (1000 / 60);
    p.camera.to(camera, most);
    p.ball.to(ball, most);
  }
  of(part: string): Flow {
    const p = this.parts.get(part);
    return p ? { none: p.none, held: p.held, one: p.one, more: p.more, camera: p.camera.uneven, ball: p.ball.uneven } : { none: 0, held: 0, one: 0, more: 0, camera: NaN, ball: NaN };
  }
}

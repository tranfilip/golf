import { HERO } from "@/lib/pictures";

/** Milliseconds in which one picture becomes the other. */
export const FADE = 550;

/** What the gallery needs to know of a picture on the page. `hang` puts it there, and only then it takes up a layer. */
export interface Picture {
  /** Whether it has come and has been unpacked. False when that has failed. */
  readonly ready: Promise<boolean>;
  readonly hangs: boolean;
  hang(): void;
  /** Takes it off the page and forgets it. */
  drop(): void;
  /** Its place in the pile, a higher one lies over a lower one. */
  lift(place: number): void;
  /** Shows or hides it at once. */
  show(on: boolean): void;
  /** Lets it come up, or go again when it was coming, from wherever it is right now. `done` is called when it has got there. */
  fade(on: boolean, done: () => void): void;
}

type Hung = { name: string; it: Picture; going: boolean };

/**
 * The pictures behind the cards. The picked one lies over the others and comes up softly, and only opacity changes meanwhile, which
 * browsers do without the page. Those of the next cards hang there already, unpacked and out of sight, so nothing has to come first.
 */
export class Gallery {
  private readonly all = new Map<string, Picture>();
  /** What can be seen, from the bottom to the top. */
  private pile: Hung[] = [];
  private top = 0;
  private want: string | null = null;

  /**
   * @param make    fetches a picture and unpacks it
   * @param hero    hangs there from the start
   * @param settled waits until nothing on the page moves that would notice a new layer
   */
  constructor(private readonly make: (name: string) => Picture, hero: Picture, private readonly settled: () => Promise<void>) {
    this.all.set(HERO, hero);
    this.pile.push({ name: HERO, it: hero, going: false });
  }

  private get(name: string): Picture {
    let it = this.all.get(name);
    if (!it) {
      const made = (it = this.make(name));
      this.all.set(name, it);
      // Whoever comes back to it later tries again.
      void made.ready.then((there) => !there && this.all.get(name) === made && this.forget(name));
    }
    return it;
  }
  private forget(name: string): void {
    this.all.get(name)?.drop();
    this.all.delete(name);
  }

  /** Gets these ready, one after the other and the first one first, and lets go of all others that nobody sees. */
  async keep(names: readonly string[], quiet: () => Promise<void>): Promise<void> {
    for (const name of [...this.all.keys()])
      if (!names.includes(name) && name !== this.want && !this.pile.some((p) => p.name === name)) this.forget(name);
    const mine = (this.kept = names);
    for (const name of names) {
      await quiet();
      if (this.kept !== mine) return;
      const it = this.get(name);
      if (!(await it.ready)) continue;
      await quiet();
      if (this.kept !== mine) return;
      if (this.all.get(name) === it) it.hang();
    }
  }
  private kept: readonly string[] = [];

  /** Lets this picture come up as soon as it is there. Whoever goes through the cards quickly sees only the last one. */
  async show(name: string): Promise<void> {
    this.want = name;
    const it = this.get(name);
    // Without a connection the one before stays.
    if (!(await it.ready) || this.want !== name) return;
    // A new layer has to be painted. One that is there only becomes visible, and nothing has to stand still for that.
    if (!it.hangs) await this.settled();
    if (this.want !== name || this.all.get(name) !== it) return;
    it.hang();
    const at = this.pile.findIndex((p) => p.name === name);
    if (at < 0) {
      this.pile.push({ name, it, going: false });
      it.lift(++this.top);
      return it.fade(true, () => this.bare(name));
    }
    // It is on its way already, or lies below others that have just begun to come up. They go back.
    for (const [i, p] of this.pile.entries()) {
      const going = i > at;
      if (p.going === going) continue;
      p.going = going;
      p.it.fade(!going, going ? () => this.gone(p) : () => this.bare(p.name));
    }
  }

  /** Nothing below it can be seen any more. */
  private bare(name: string): void {
    const at = this.pile.findIndex((p) => p.name === name);
    for (const p of this.pile.splice(0, Math.max(0, at))) p.it.show(false);
    // Nobody picks this one, so it never comes back.
    if (name !== HERO && this.all.has(HERO)) this.forget(HERO);
  }
  private gone(p: Hung): void {
    this.pile = this.pile.filter((q) => q !== p);
    p.it.show(false);
  }
}

/** Milliseconds in which one picture becomes the other. */
export const FADE = 320;
/** So many of the closest cards have their picture hanging on the page: the one in front and two on each side of it. The rest is unpacked and waits. */
export const HUNG = 5;

/** What the gallery needs to know of a picture on the page. `hang` puts it there, and only then it takes up a layer. */
export interface Picture {
  /** Whether it has come and has been unpacked. False when that has failed. */
  readonly ready: Promise<boolean>;
  /** Whether that is so already. */
  readonly there: boolean;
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
 * The pictures behind the cards. The one of the card in front lies over the one before and comes up softly, and only opacity changes meanwhile,
 * which browsers do without the page. Those of the next cards hang there already, unpacked and out of sight, so nothing has to be waited for: the
 * picture begins to come in the very moment in which the card does.
 */
export class Gallery {
  private readonly all = new Map<string, Picture>();
  /** What can be seen, from the bottom to the top. */
  private pile: Hung[];
  private top = 0;
  private want: string;
  private near: readonly string[] = [];

  /**
   * @param make   fetches a picture and unpacks it
   * @param name   the one that hangs there from the start
   * @param moving whether the cards are on their way right now
   */
  constructor(private readonly make: (name: string) => Picture, name: string, first: Picture, private readonly moving: () => boolean = () => false) {
    this.all.set(name, first);
    this.pile = [{ name, it: first, going: false }];
    this.want = name;
  }

  /**
   * Shows the first one of these, and gets all others ready as soon as it is there and the cards stand still. Call it again when they do. Lets go of all
   * that are not among them, unless they can still be seen.
   */
  show(names: readonly string[]): void {
    const [name] = names;
    if (!name) return;
    this.want = name;
    this.near = names;
    for (const old of [...this.all.keys()]) if (!names.includes(old) && !this.pile.some((p) => p.name === old)) this.forget(old);
    const it = this.get(name);
    if (it.there) this.raise(name, it);
  }

  private get(name: string): Picture {
    const known = this.all.get(name);
    if (known) return known;
    const made = this.make(name);
    this.all.set(name, made);
    void made.ready.then((there) => {
      if (this.all.get(name) !== made) return;
      // Whoever comes back to it later tries again. Until then the one before stays.
      if (!there) return this.forget(name);
      if (this.want === name) this.raise(name, made);
      else this.hang(name);
    });
    return made;
  }
  private forget(name: string): void {
    this.all.get(name)?.drop();
    this.all.delete(name);
  }
  private hang(name: string): void {
    const at = this.near.indexOf(name);
    const it = this.all.get(name);
    if (it?.there && at >= 0 && at < HUNG && !this.moving()) it.hang();
  }

  /**
   * Lets the wanted picture come up, which is there, and then turns to its neighbours. Not in the middle of a swipe: every one of them is as large as
   * the page, and to unpack it and to hand it to the chip takes the time that the cards need. Those of the next two cards hang there since the last rest.
   */
  private raise(name: string, it: Picture): void {
    it.hang();
    this.lay(name, it);
    if (this.moving()) return;
    for (const other of this.near) this.get(other);
    for (const other of this.near) this.hang(other);
  }
  private lay(name: string, it: Picture): void {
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
    for (const p of this.pile.splice(0, Math.max(0, at))) this.leave(p);
  }
  private gone(p: Hung): void {
    this.pile = this.pile.filter((q) => q !== p);
    this.leave(p);
  }
  /** It cannot be seen any more, but its card may still be close. */
  private leave({ name, it }: Hung): void {
    it.show(false);
    if (name !== this.want && !this.near.includes(name) && this.all.get(name) === it) this.forget(name);
  }
}

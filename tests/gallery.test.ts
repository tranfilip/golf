/** The pictures behind the home page: which one can be seen, and which ones are ready to come next. */
import { beforeEach, describe, expect, it } from "vitest";
import { Gallery, HUNG, type Picture } from "../src/ui/gallery.ts";

class Fake implements Picture {
  hangs = false;
  there = false;
  seen = 0;
  place = 0;
  dropped = false;
  fading: { on: boolean; done(): void } | null = null;
  private tell!: (there: boolean) => void;
  readonly ready = new Promise<boolean>((done) => (this.tell = done));
  come(there: boolean) {
    this.there = there;
    this.tell(there);
  }
  hang() { this.hangs = true; }
  drop() { this.hangs = false; this.dropped = true; this.seen = 0; }
  lift(place: number) { this.place = place; }
  show(on: boolean) { this.fading = null; this.seen = on ? 1 : 0; }
  fade(on: boolean, done: () => void) {
    this.seen = 0.5;
    this.fading = { on, done };
  }
  end() {
    const { on, done } = this.fading!;
    this.show(on);
    done();
  }
}

const turn = () => new Promise((done) => setTimeout(done));

describe("the pictures behind the cards", () => {
  let made: Map<string, Fake>;
  let first: Fake;
  let gallery: Gallery;
  let moving: boolean;
  beforeEach(() => {
    moving = false;
    made = new Map();
    first = new Fake();
    first.hangs = true;
    first.show(true);
    first.come(true);
    gallery = new Gallery((name) => {
      const it = new Fake();
      made.set(name, it);
      return it;
    }, "first", first, () => moving);
  });
  const get = (name: string) => made.get(name)!;
  const pick = async (...names: string[]) => {
    gallery.show(names);
    made.get(names[0])?.come(true);
    await turn();
    for (const name of names) made.get(name)?.come(true);
    await turn();
  };

  it("begins with the picture that has come with the page", () => {
    gallery.show(["first", "a"]);
    expect([first.seen, first.fading]).toEqual([1, null]);
    expect([...made.keys()]).toEqual(["a"]);
  });

  it("shows a picture only when it has been unpacked, over the one before", async () => {
    gallery.show(["a"]);
    await turn();
    expect([get("a").hangs, first.seen]).toEqual([false, 1]);
    get("a").come(true);
    await turn();
    expect(get("a").fading?.on).toBe(true);
    expect(first.seen, "the one before stays below it").toBe(1);
    get("a").end();
    expect([get("a").seen, first.seen, first.dropped]).toEqual([1, 0, true]);
  });

  it("lets the picture of a neighbour come up in the very same moment", async () => {
    await pick("first", "a", "b");
    expect([get("a").hangs, get("a").seen]).toEqual([true, 0]);
    gallery.show(["a", "first", "b"]);
    // Nothing has been waited for.
    expect(get("a").fading?.on).toBe(true);
  });

  it("does nothing for the neighbours in the middle of a swipe, but shows the one in front at once", async () => {
    await pick("a", "b", "c");
    moving = true;
    gallery.show(["b", "c", "a", "d"]);
    expect(get("b").fading?.on).toBe(true);
    expect(made.has("d")).toBe(false);
    moving = false;
    gallery.show(["b", "c", "a", "d"]);
    expect(made.has("d")).toBe(true);
    moving = true;
    get("d").come(true);
    await turn();
    expect(get("d").hangs).toBe(false);
    moving = false;
    gallery.show(["b", "c", "a", "d"]);
    expect(get("d").hangs).toBe(true);
  });

  it("shows only the last one to whoever is faster than the pictures, and does not let its neighbours hold it up", async () => {
    gallery.show(["a", "x"]);
    gallery.show(["b", "y"]);
    expect([...made.keys()]).toEqual(["a", "b"]);
    get("b").come(true);
    await turn();
    expect([get("a").dropped, get("a").fading, get("b").fading?.on]).toEqual([true, null, true]);
  });

  it("turns round when somebody goes back in the middle of it", async () => {
    await pick("a", "b");
    get("a").end();
    gallery.show(["b", "a"]);
    gallery.show(["a", "b"]);
    expect(get("b").fading?.on).toBe(false);
    expect(get("a").seen).toBe(1);
    gallery.show(["b", "a"]);
    expect(get("b").fading?.on, "and once more").toBe(true);
    get("b").end();
    expect([get("a").seen, get("b").seen]).toEqual([0, 1]);
    gallery.show(["a", "b"]);
    expect(get("a").fading?.on).toBe(true);
    expect(get("a").place).toBeGreaterThan(get("b").place);
  });

  it("stays with the one before when a picture does not come, and tries again later", async () => {
    await pick("a");
    get("a").end();
    gallery.show(["b"]);
    const lost = get("b");
    lost.come(false);
    await turn();
    expect([get("a").seen, lost.dropped]).toEqual([1, true]);
    await pick("b");
    expect(get("b")).not.toBe(lost);
    expect(get("b").fading?.on).toBe(true);
  });

  it("has two on each side hang there already, out of sight, has those behind them unpacked, and lets go of all others", async () => {
    const names = ["a", "b", "c", "d", "e", "f", "g"];
    await pick(...names);
    get("a").end();
    expect(names.map((name) => get(name).hangs)).toEqual(names.map((_, n) => n < HUNG));
    expect(names.map((name) => get(name).seen)).toEqual(names.map((_, n) => (n ? 0 : 1)));
    await pick("g", "f", "h");
    expect(get("a").dropped, "it can still be seen").toBe(false);
    get("g").end();
    expect(names.filter((name) => !get(name).dropped)).toEqual(["f", "g"]);
  });
});

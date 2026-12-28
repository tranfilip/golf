/** The pictures behind the home page: which one can be seen, and which ones are ready to come next. */
import { beforeEach, describe, expect, it } from "vitest";
import { Gallery, type Picture } from "../src/ui/gallery.ts";

class Fake implements Picture {
  hangs = false;
  seen = 0;
  place = 0;
  dropped = false;
  fading: { on: boolean; done(): void } | null = null;
  come!: (there: boolean) => void;
  readonly ready = new Promise<boolean>((done) => (this.come = done));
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

const now = async () => {};
const turn = () => new Promise((done) => setTimeout(done));

describe("the pictures behind the cards", () => {
  let made: Map<string, Fake>;
  let hero: Fake;
  let gallery: Gallery;
  beforeEach(() => {
    made = new Map();
    hero = new Fake();
    hero.hangs = true;
    hero.show(true);
    hero.come(true);
    gallery = new Gallery((name) => {
      const it = new Fake();
      made.set(name, it);
      return it;
    }, hero, now);
  });
  const get = (name: string) => made.get(name)!;
  const pick = async (name: string) => {
    void gallery.show(name);
    get(name).come(true);
    await turn();
  };

  it("shows a picture only when it has been unpacked, over the one before", async () => {
    void gallery.show("a");
    await turn();
    expect([get("a").hangs, hero.seen]).toEqual([false, 1]);
    get("a").come(true);
    await turn();
    expect(get("a").fading?.on).toBe(true);
    expect(hero.seen, "the one before stays below it").toBe(1);
    get("a").end();
    expect([get("a").seen, hero.seen]).toEqual([1, 0]);
  });

  it("shows only the last one to whoever goes through the cards quickly", async () => {
    void gallery.show("a");
    void gallery.show("b");
    get("a").come(true);
    get("b").come(true);
    await turn();
    expect([get("a").fading, get("b").fading?.on]).toEqual([null, true]);
  });

  it("turns round when somebody goes back in the middle of it", async () => {
    await pick("a");
    get("a").end();
    await pick("b");
    await gallery.show("a");
    expect(get("b").fading?.on).toBe(false);
    expect(get("a").seen).toBe(1);
    await gallery.show("b");
    expect(get("b").fading?.on, "and once more").toBe(true);
    get("b").end();
    expect([get("a").seen, get("b").seen]).toEqual([0, 1]);
    await gallery.show("a");
    expect(get("a").fading?.on).toBe(true);
    expect(get("a").place).toBeGreaterThan(get("b").place);
  });

  it("stays with the one before when a picture does not come, and tries again later", async () => {
    await pick("a");
    get("a").end();
    void gallery.show("b");
    const first = get("b");
    first.come(false);
    await turn();
    expect([get("a").seen, first.dropped]).toEqual([1, true]);
    await pick("b");
    expect(get("b")).not.toBe(first);
    expect(get("b").fading?.on).toBe(true);
  });

  it("has the next ones hang there already, out of sight, and lets go of those far away", async () => {
    const done = gallery.keep(["a", "b", "c"], now);
    for (const name of ["a", "b", "c"]) {
      await turn();
      get(name).come(true);
    }
    await done;
    expect(["a", "b", "c"].map((name) => [get(name).hangs, get(name).seen])).toEqual([[true, 0], [true, 0], [true, 0]]);
    await gallery.show("a");
    get("a").end();
    void gallery.keep(["d"], now);
    await turn();
    expect(["a", "b", "c"].map((name) => get(name).dropped), "the one that is seen stays").toEqual([false, true, true]);
  });

  it("gets one after the other, and not those that are no longer needed", async () => {
    void gallery.keep(["a", "b"], now);
    await turn();
    void gallery.keep(["c"], now);
    get("a").come(true);
    await turn();
    expect([...made.keys()]).toEqual(["a", "c"]);
    expect(get("a").hangs).toBe(false);
  });
});

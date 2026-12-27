import { describe, expect, it } from "vitest";
import { Glide, Hand, PULL, pulled, stopFor, Swipe } from "../src/ui/glide.ts";

const CARD = 330;
const END = 9 * CARD + 90;
/** Twelve cards, the last ones share the end of the strip. */
const stops = Array.from({ length: 12 }, (_, n) => Math.min(END, n * CARD));

describe("the strip of cards", () => {
  it("stops at the nearest card when it is let go without a flick, and at the next one when it has come far enough", () => {
    for (const way of [1, -1]) {
      const from = 4 * CARD;
      expect(stopFor(stops, from, from + way * 40, 0)).toBe(from);
      expect(stopFor(stops, from, from + way * 100, 0)).toBe(from + way * CARD);
      expect(stopFor(stops, from, from + way * 500, 0)).toBe(from + way * 2 * CARD);
    }
  });

  it("goes on in the direction of a flick, equally far both ways, and never turns round", () => {
    for (const speed of [0.2, 0.5, 1, 2, 3])
      for (const off of [5, 90, 300, 340]) {
        const [right, left] = [1, -1].map((way) => stopFor(stops, 4 * CARD, 4 * CARD + way * off, way * speed) - 4 * CARD);
        expect(right).toBeGreaterThanOrEqual(off);
        // On the way back the strip begins after four cards.
        expect(left).toBe(Math.max(-4 * CARD, -right));
      }
    expect(stopFor(stops, 4 * CARD, 4 * CARD + 60, 2) - 4 * CARD).toBeGreaterThanOrEqual(2 * CARD);
  });

  it("stays within its ends", () => {
    expect(stopFor(stops, 0, 0, -3)).toBe(0);
    expect(stopFor(stops, END, END, 3)).toBe(END);
    expect(stopFor([0], 0, 30, 2)).toBe(0);
    expect(pulled(0, 100, END)).toBe(100);
    expect(pulled(0, -100, END)).toBeCloseTo(-35);
    expect(pulled(END, 100, END)).toBeCloseTo(END + 35);
  });

  it.each([60, 120])("runs to its stop without a jerk, without passing it and within a second and a half, at %i Hz", (hz) => {
    for (const way of [1, -1])
      for (const speed of [0, 0.4, 1.5, 4]) {
        const glide = new Glide();
        glide.put(4 * CARD);
        const goal = stopFor(stops, 4 * CARD, 4 * CARD + way * 100, way * speed);
        glide.step(1000 - 1000 / hz);
        glide.to(goal, PULL.swipe, way * speed);
        let [t, was, step] = [1000, glide.at, 0];
        for (; glide.step(t); t += 1000 / hz) {
          const by = (glide.at - was) * way;
          expect(by).toBeGreaterThanOrEqual(-1e-6);
          // From picture to picture it never gets slower or faster by more than a quarter.
          if (step) expect(Math.abs(by - step)).toBeLessThan(Math.max(6, step / 4));
          [was, step] = [glide.at, by];
        }
        expect(glide.at).toBe(goal);
        expect(t - 1000).toBeLessThan(1500);
      }
  });

  it("takes the speed of a finger from its last moments", () => {
    const hand = new Hand();
    for (let t = 0; t <= 200; t += 10) hand.add(t < 100 ? 0 : (t - 100) * 2, t);
    expect(hand.speed(205)).toBeCloseTo(2, 1);
    expect(hand.speed(300)).toBe(0);
  });
});

describe("two fingers on a touchpad", () => {
  /** What macOS sends: the fingers get faster, leave, and it runs on by itself for a second. */
  const events = (peak: number, hz: number) => {
    const list: number[] = [];
    for (let t = 0; t < 110; t += 1000 / hz) list.push((peak * t) / 110);
    for (let v = peak; v > 0.03; v *= Math.exp(-1000 / hz / 325)) list.push(v);
    return list.map((speed) => (speed * 1000) / hz);
  };
  /** Safari puts events together when the page is busy, and they never come evenly. */
  const play = (list: number[], hz: number, busy: number) => {
    const [glide, swipe] = [new Glide(), new Swipe()];
    glide.put(5 * CARD);
    let [taken, wait, let_go, back, t] = [glide.at, 0, 0, 0, 5000];
    const way = Math.sign(list[3]);
    list.forEach((by, i) => {
      t += 1000 / hz;
      wait += by;
      const was = glide.at;
      glide.step(t);
      if (i % busy === 0) {
        const what = swipe.turn(wait, t + ((i * 7) % 5) - 2);
        if (what === "begin") taken = glide.at;
        if (what !== "ignore") glide.put(glide.at + wait);
        if (what === "let go") {
          let_go++;
          glide.to(stopFor(stops, taken, glide.at, swipe.speed), PULL.swipe, swipe.speed);
        }
        wait = 0;
      }
      if ((glide.at - was) * way < -0.01) back++;
    });
    while (glide.step((t += 1000 / hz)));
    return { cards: (glide.at - 5 * CARD) / CARD, let_go, back };
  };

  it.each([[60, 1], [60, 3], [120, 1], [120, 4]])("move the cards the same way in both directions, at %i Hz with one of %i events", (hz, busy) => {
    for (const peak of [0.5, 1, 2, 3]) {
      const [on, back] = [1, -1].map((way) => play(events(peak, hz).map((by) => by * way), hz, busy));
      expect(on).toMatchObject({ let_go: 1, back: 0 });
      expect(back).toMatchObject({ let_go: 1, back: 0 });
      expect(on.cards).toBeGreaterThanOrEqual(1);
      expect(back.cards).toBeCloseTo(-on.cards, 6);
    }
  });

  it("are heard again when they swipe once more while the first swipe still runs on", () => {
    const swipe = new Swipe();
    const first = events(2, 60).slice(0, 25);
    const said = [...first, ...events(2, 60)].map((by, i) => swipe.turn(by, 1000 + (i * 1000) / 60));
    expect(said.filter((s) => s === "begin")).toHaveLength(2);
    expect(said.filter((s) => s === "let go")).toHaveLength(2);
  });

  it("may turn round without leaving", () => {
    const swipe = new Swipe();
    const list = [...Array(30).fill(6), ...Array(30).fill(-6)];
    expect(list.map((by, i) => swipe.turn(by, 1000 + (i * 1000) / 60)).filter((s) => s === "ignore").length).toBeLessThan(5);
  });
});

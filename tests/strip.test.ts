/** The strip of cards on the home page: which card is in front, and which one a flick leads to. */
import { describe, expect, it } from "vitest";
import { around, cardAt, FLICK, flickedTo, stopsOf } from "../src/ui/strip.ts";

const CARD = 330;
const END = 9 * CARD + 90;
/** Twelve cards, the last ones share the end of the strip. */
const stops = stopsOf(12, CARD, END);

describe("the strip of cards", () => {
  it("stops at every card, and the last ones share its end", () => {
    expect(stops.slice(0, 3)).toEqual([0, CARD, 2 * CARD]);
    expect(stops.slice(9)).toEqual([9 * CARD, END, END]);
    expect(stopsOf(1, CARD, 0)).toEqual([0]);
  });

  it("has a place of its own for every card when there is room after the last one, and changes cards in the middle between two", () => {
    const all = stopsOf(12, CARD, 11 * CARD);
    expect(new Set(all).size).toBe(12);
    for (let n = 1; n < 12; n++) {
      expect(cardAt(all, (n - 0.5) * CARD - 1, n)).toBe(n - 1);
      expect(cardAt(all, (n - 0.5) * CARD + 1, n - 1)).toBe(n);
    }
  });

  it("takes the closest card for the one in front, from the middle between two of them on", () => {
    expect(cardAt(stops, 4 * CARD + CARD / 2 - 1, 4)).toBe(4);
    expect(cardAt(stops, 4 * CARD + CARD / 2 + 1, 4)).toBe(5);
    expect(cardAt(stops, 4 * CARD - CARD / 2 - 1, 4)).toBe(3);
    // Fingers can pull it beyond both ends.
    expect(cardAt(stops, -80, 0)).toBe(0);
    expect(cardAt(stops, END + 80, 9)).toBe(10);
  });

  it("leaves the picked card picked while it shares the end of the strip with others", () => {
    expect(cardAt(stops, END, 11)).toBe(11);
    expect(cardAt(stops, END, 10)).toBe(10);
    expect(cardAt(stops, 9 * CARD, 11)).toBe(9);
  });

  it("knows right away that a flick brings at least the next card", () => {
    expect(flickedTo(stops, 4 * CARD + 30, 1)).toBe(5);
    expect(flickedTo(stops, 4 * CARD - 30, -1)).toBe(3);
    expect(flickedTo(stops, 4 * CARD + 30, -1)).toBe(4);
    expect(flickedTo(stops, 4 * CARD + 30, FLICK / 2), "a finger that only lets go").toBe(null);
    expect(flickedTo(stops, 0, -2), "nothing comes before the first one").toBe(null);
    expect(flickedTo(stops, END, 2)).toBe(null);
  });

  it("looks for the neighbours of a card on both sides, the closest ones first", () => {
    expect(around(12, 5, 2)).toEqual([5, 6, 4, 7, 3]);
    expect(around(12, 0, 2)).toEqual([0, 1, 2]);
    expect(around(2, 1, 3)).toEqual([1, 0]);
  });
});

/** What there is to know about the strip of cards on the home page without a page. Places are pixels from its beginning. */

/** Where the strip stops for each card, every one at the left edge. There is room for that after the last one, see globals.css, `end` only takes care of parts of a pixel. */
export const stopsOf = (count: number, width: number, end: number): number[] => Array.from({ length: count }, (_, n) => Math.min(end, n * width));

/**
 * The card that is in front when the strip is at `place`: the one closest to its stop.
 * @param now the one in front until then. Should cards share a place, the picked one stays picked.
 */
export function cardAt(stops: readonly number[], place: number, now: number): number {
  let n = 0;
  for (let i = 1; i < stops.length; i++) if (Math.abs(place - stops[i]) < Math.abs(place - stops[n])) n = i;
  return stops[now] === stops[n] ? now : n;
}

/** Pixels in a millisecond from which on a finger that leaves has flicked the strip. */
export const FLICK = 0.25;
/**
 * The card that a finger has flicked the strip to, long before it gets there: at least the next one in that direction, browsers never turn a flick
 * round. If the strip runs further, the cards on the way tell about themselves. Null when it was no flick or there is no other card.
 */
export function flickedTo(stops: readonly number[], place: number, speed: number): number | null {
  if (Math.abs(speed) < FLICK) return null;
  if (speed > 0) {
    const n = stops.findIndex((stop) => stop > place + 1);
    return n < 0 ? null : n;
  }
  const n = stops.findLastIndex((stop) => stop < place - 1);
  return n < 0 ? null : n;
}

/** The cards around the one in front, the closest ones first, those that come next before those that have been there. */
export function around(count: number, n: number, far: number): number[] {
  const out = [n];
  for (let off = 1; off <= far; off++) out.push(n + off, n - off);
  return out.filter((i) => i >= 0 && i < count);
}

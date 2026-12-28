/**
 * Looks at a finished picture of a course the way a person would: is there anything on it, is all of it there, does nothing cover it? It knows
 * nothing about the scene, so it also finds what the scene itself did not notice, see `faultsOf` in src/scene/Studio.tsx for the other half.
 */
import sharp from "sharp";

/** The picture is looked at in tiles of so many pixels, after it has been made so many pixels long. */
const [SIDE, TILE] = [768, 16];
/**
 * Difference of brightness up to which a tile is nothing but paint, and difference of the colour up to which the one next to it is the same paint.
 * Grass, water and haze have more of both. What has not come, or a wall right in front of the lens, has less.
 */
const [FLAT, SAME] = [1.1, 1.2];
/** Largest part below the horizon that may be of one and the same paint, most of the picture that may be sky, and that may be as good as black or white. */
const MOST = { plain: 0.08, sky: 0.45, dark: 0.03, bright: 0.05 };
/** Least spread of the brightness and least number of colours of a picture with something on it. */
const LEAST = { spread: 14, colours: 90 };

/** @returns {Promise<Record<"plain" | "sky" | "dark" | "bright" | "spread" | "colours" | "width" | "height", number>>} */
export async function measure(picture) {
  const { width: w0, height: h0, hasAlpha } = await sharp(picture).metadata();
  const { data, info: { width, height } } = await sharp(picture).removeAlpha().resize(SIDE, SIDE, { fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  const [across, down] = [Math.floor(width / TILE), Math.floor(height / TILE)];
  const colours = new Set();
  let [sky, dark, bright, sum, squares, n] = [0, 0, 0, 0, 0, 0];
  /** The colour of every tile that is nothing but paint. */
  const paint = new Map();
  /** Whether the sky still goes on in this column. */
  const open = new Array(across).fill(true);
  for (let j = 0; j < down; j++)
    for (let i = 0; i < across; i++) {
      let [s, q] = [0, 0];
      const mean = [0, 0, 0];
      for (let y = j * TILE; y < (j + 1) * TILE; y++)
        for (let x = i * TILE; x < (i + 1) * TILE; x++) {
          const at = (y * width + x) * 3;
          const [r, g, b] = [data[at], data[at + 1], data[at + 2]];
          const light = 0.3 * r + 0.59 * g + 0.11 * b;
          s += light;
          q += light * light;
          mean[0] += r;
          mean[1] += g;
          mean[2] += b;
          if (light < 8) dark++;
          if (light > 250) bright++;
          if (!((x + y) & 3)) colours.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
        }
      const all = TILE * TILE;
      const rough = Math.sqrt(Math.max(0, q / all - (s / all) ** 2));
      const colour = mean.map((m) => m / all);
      // Bluish and without anything on it, from the upper edge on.
      if (open[i] && colour[2] > colour[0] + 12 && rough < 4) sky++;
      else {
        open[i] = false;
        if (rough < FLAT) paint.set(j * across + i, colour);
      }
      sum += s;
      squares += q;
      n += all;
    }
  const tiles = across * down;
  return {
    width: w0, height: h0, alpha: hasAlpha ? 1 : 0, plain: largest(paint, across) / tiles, sky: sky / tiles, dark: dark / n, bright: bright / n,
    spread: Math.sqrt(squares / n - (sum / n) ** 2), colours: colours.size,
  };
}

/** Tiles of the largest area that is of one paint. */
function largest(paint, across) {
  let most = 0;
  while (paint.size) {
    const [first] = paint;
    paint.delete(first[0]);
    const area = [first];
    for (const [at, colour] of area)
      for (const next of [at - across, at + across, ...(at % across ? [at - 1] : []), ...((at + 1) % across ? [at + 1] : [])]) {
        const other = paint.get(next);
        if (!other || other.some((c, k) => Math.abs(c - colour[k]) > SAME)) continue;
        paint.delete(next);
        area.push([next, other]);
      }
    most = Math.max(most, area.length);
  }
  return most;
}

/** What is wrong with a picture, in words. Nothing if it is fine. */
export async function faultsIn(picture, [width, height]) {
  const m = await measure(picture).catch((e) => e);
  if (m instanceof Error) return [`cannot be read: ${m.message}`];
  const share = (x) => `${(x * 100).toFixed(1)} %`;
  const faults = [];
  if (m.width !== width || m.height !== height) faults.push(`${m.width}×${m.height} pixels instead of ${width}×${height}`);
  if (m.spread < LEAST.spread || m.colours < LEAST.colours) faults.push(`almost empty: ${m.colours} colours, brightness spread by ${m.spread.toFixed(1)}`);
  if (m.plain > MOST.plain) faults.push(`${share(m.plain)} of it is one plain area`);
  if (m.sky > MOST.sky) faults.push(`${share(m.sky)} of it is sky`);
  if (m.dark > MOST.dark) faults.push(`${share(m.dark)} of it is black`);
  if (m.bright > MOST.bright) faults.push(`${share(m.bright)} of it is white`);
  return faults;
}

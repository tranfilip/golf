/**
 * Draws the icons of the installed game and the pictures that iOS shows while it starts, all from the logo.
 *
 *   node scripts/render-icons.ts
 *
 * The sizes are in src/pwa. `sharp` comes with Next.js.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { APPLE, ICONS, iconPath, MASKABLE } from "../src/pwa/icons.ts";
import { SPLASHES } from "../src/pwa/splash.ts";
import { stamp } from "./stamp.ts";

const SKY = "#bfe6ee";
const GRASS = "#6cb84c";
const YELLOW = "#ffc629";
const INK = "#17322c";

const file = (path: string) => new URL(`../public${path}`, import.meta.url);
const outline = async (path: string) => (await readFile(file(path), "utf8")).match(/<path[^>]* d="([^"]+)"/)![1];
/** The G on a grid of 64 and the whole name, which is 1127.69 wide and 100 high. */
const letter = await outline("/icon.svg");
const name = await outline("/logo.svg");
const NAME = 1127.69;

const svg = (w: number, h: number, body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);
const save = async (path: string, picture: Buffer) =>
  writeFile(file(path), await sharp(picture).png({ palette: true, colours: 64, effort: 10, compressionLevel: 9 }).toBuffer());

/** @param share how much of its usual size the letter has */
const tile = (size: number, round: number, share: number) => {
  const k = (size / 64) * share;
  const at = (size - 64 * k) / 2;
  return svg(size, size, `<rect width="${size}" height="${size}" rx="${size * round}" fill="${YELLOW}"/><path transform="translate(${at} ${at}) scale(${k})" fill="${INK}" d="${letter}"/>`);
};

/** The name of the game in the sky and a green hill below it. */
const splash = (w: number, h: number, scale: number) => {
  const wide = Math.min(w * 0.72, 520 * scale);
  const k = wide / NAME;
  const hill = h * 0.2;
  return svg(w, h, `<rect width="${w}" height="${h}" fill="${SKY}"/>
    <ellipse cx="${w * 0.62}" cy="${h + w * 0.9 - hill}" rx="${w * 1.5}" ry="${w * 0.9}" fill="${GRASS}"/>
    <path transform="translate(${(w - wide) / 2} ${h * 0.44 - 50 * k}) scale(${k})" fill="${INK}" d="${name}"/>`);
};

await Promise.all(["/icons", "/splash"].map((dir) => mkdir(file(dir), { recursive: true })));
await Promise.all([
  ...ICONS.map((size) => save(iconPath("icon", size), tile(size, 14 / 64, 1))),
  // Whatever lies outside a circle of 80 % may be cut off.
  ...MASKABLE.map((size) => save(iconPath("maskable", size), tile(size, 0, 0.82))),
  ...APPLE.map((size) => save(iconPath("apple", size), tile(size, 0, 0.94))),
  ...SPLASHES.map(({ path, width, height, scale }) => save(path, splash(width, height, scale))),
]);
await stamp();

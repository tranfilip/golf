/**
 * Writes a mark of what is in a file into its name, for everything in public/ that the game loads, and the list of all of them into
 * src/lib/files.json. Why, is in src/lib/files.ts.
 *
 *   npm run stamp
 *
 * Save a new or a changed file under its plain name, for example public/sounds/splash-1.mp3, and run this. It takes the place of the old
 * one. The scripts that make files do it on their own.
 */
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { plainOf, STAMPED, withMark } from "../src/lib/files.ts";
import { below, mark } from "../src/pwa/disk.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

export async function stamp(): Promise<void> {
  const pub = `${root}public`;
  const all = new Map<string, string[]>();
  for (const path of await below(pub)) if (STAMPED.test(path)) all.set(plainOf(path), [...(all.get(plainOf(path)) ?? []), path]);
  const list: Record<string, string> = {};
  for (const [plain, paths] of [...all].sort(([a], [b]) => (a < b ? -1 : 1))) {
    // One without a mark has just been saved.
    const newest = paths.includes(plain) ? plain : paths[0];
    if (newest !== plain && paths.length > 1) throw new Error(`Which one is right? ${paths.join(", ")}`);
    list[plain] = mark(await readFile(pub + newest));
    const name = withMark(plain, list[plain]);
    if (newest !== name) await rename(pub + newest, pub + name);
    for (const old of paths) if (old !== newest && old !== name) await rm(pub + old);
  }
  await writeFile(`${root}src/lib/files.json`, `${JSON.stringify(list, null, 2)}\n`);
  const readme = await readFile(`${root}README.md`, "utf8");
  await writeFile(`${root}README.md`, readme.replace(/\(public(\/img\/preview)[\w.]*\.webp\)/, `(public${withMark("/img/preview.webp", list["/img/preview.webp"])})`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await stamp();
  console.log("Every file has its mark.");
}

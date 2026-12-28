/** Puts the service worker together: src/pwa/worker.js with the list of all files of this build. Runs only while the game is being built. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import courses from "../game/course/index.json" with { type: "json" };
import { fileUrl, markOf, plainOf, STAMPED } from "../lib/files.ts";
import { CUTS, pictureUrl, type Cut } from "../lib/pictures.ts";
import { below, mark } from "./disk.ts";

export type Game = { version: string; pages: string[]; build: string[]; core: string[]; music: string[]; files: string[] };

/** Folder with the scripts of this very build, see `distDir` in next.config.ts. */
const BUILT = process.env.NEXT_PUBLIC_BENCH ? ".next-bench" : ".next";

/** All files that have a mark in their name. Fails when one of them does not fit: a changed file under its old name would never reach anybody who has played before. */
export async function stampedFiles(root: string): Promise<string[]> {
  const pub = join(root, "public");
  const paths = (await below(pub)).filter((path) => STAMPED.test(path));
  for (const path of paths) {
    const plain = plainOf(path);
    if (path !== fileUrl(plain) || markOf(plain) !== mark(await readFile(join(pub, path)))) throw new Error(`public${path}: the name does not fit what is in the file. Run "npm run stamp".`);
  }
  return paths;
}

/** @param root folder of the project, after its scripts have been built */
export async function listGame(root: string): Promise<Omit<Game, "version">> {
  const paths = await stampedFiles(root);
  // Icons and the pictures for the start belong to the system, it asks for them on its own.
  const files = paths.filter((path) => !/^\/(icons|splash)\//.test(path));
  // Every browser with service workers reads woff2, so the older format stays away. Pictures in there are icons.
  const build = (await below(join(root, BUILT, "static"))).filter((path) => /\.(js|css|woff2)$/.test(path) && !/\/_\w+Manifest\.js$/.test(path));
  // What the home page begins with.
  const first = (Object.keys(CUTS) as Cut[]).flatMap((cut) => [false, true].map((soft) => pictureUrl(courses[0].id, cut, soft)));
  return {
    pages: ["/", "/en", "/offline"],
    build: build.map((path) => `/_next/static${path}`),
    core: files.filter((path) => path.startsWith("/sounds/") || first.includes(path)),
    music: files.filter((path) => path.startsWith("/music/")),
    files,
  };
}

export async function makeWorker(root: string): Promise<string> {
  const code = await readFile(join(root, "src/pwa/worker.js"), "utf8");
  const list = await listGame(root);
  const game: Game = { version: mark(code + JSON.stringify(list)), ...list };
  return code.replace("__GAME__", () => JSON.stringify(game));
}

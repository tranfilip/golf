/** Puts the service worker together: src/pwa/worker.js with the list of all files of this build. Runs only while the game is being built. */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import courses from "../game/course/index.json" with { type: "json" };
import { CUTS, pictureUrl, type Cut } from "../lib/pictures.ts";

/** Paths of all files below a folder, in a fixed order. */
async function below(folder: string): Promise<string[]> {
  const all = await readdir(/* turbopackIgnore: true */ folder, { recursive: true, withFileTypes: true });
  return all.filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(folder.length).replaceAll("\\", "/")).sort();
}

const mark = (data: Buffer | string) => createHash("sha256").update(data).digest("hex").slice(0, 12);

export type Game = { version: string; pages: string[]; build: string[]; core: string[]; music: string[]; files: Record<string, string> };

/** Folder with the scripts of this very build, see `distDir` in next.config.ts. */
const BUILT = process.env.NEXT_PUBLIC_BENCH ? ".next-bench" : ".next";

/** @param root folder of the project, after its scripts have been built */
export async function listGame(root: string): Promise<Omit<Game, "version">> {
  const pub = join(root, "public");
  const files: Record<string, string> = {};
  // Icons and the pictures for the start belong to the system, it asks for them on its own.
  for (const path of await below(pub)) if (/^\/(courses|img|music|sounds)\//.test(path)) files[path] = mark(await readFile(join(pub, path)));
  // Every browser with service workers reads woff2, so the older format stays away. Pictures in there are icons.
  const build = (await below(join(root, BUILT, "static"))).filter((path) => /\.(js|css|woff2)$/.test(path) && !/\/_\w+Manifest\.js$/.test(path));
  const paths = Object.keys(files);
  // What the home page begins with.
  const first = (Object.keys(CUTS) as Cut[]).map((cut) => pictureUrl(courses[0].id, cut));
  return {
    pages: ["/", "/en", "/offline"],
    build: build.map((path) => `/_next/static${path}`),
    core: paths.filter((path) => path.startsWith("/sounds/") || first.includes(path)),
    music: paths.filter((path) => path.startsWith("/music/")),
    files,
  };
}

export async function makeWorker(root: string): Promise<string> {
  const code = await readFile(join(root, "src/pwa/worker.js"), "utf8");
  const list = await listGame(root);
  const game: Game = { version: mark(code + JSON.stringify(list)), ...list };
  return code.replace("__GAME__", () => JSON.stringify(game));
}

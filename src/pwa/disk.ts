/** Reading the files of the game from the disk, for the build and for scripts. Nothing of it gets into the game. */
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

/** Paths of all files below a folder, in a fixed order. */
export async function below(folder: string): Promise<string[]> {
  const all = await readdir(/* turbopackIgnore: true */ folder, { recursive: true, withFileTypes: true });
  // Files like .DS_Store are none of the game.
  return all.filter((f) => f.isFile() && !f.name.startsWith(".")).map((f) => join(f.parentPath, f.name).slice(folder.length).replaceAll("\\", "/")).sort();
}

/** The mark in the name of a file, see src/lib/files.ts. */
export const mark = (data: Buffer | string) => createHash("sha256").update(data).digest("hex").slice(0, 8);

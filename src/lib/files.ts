/**
 * Addresses of the files in public/. The name of each one holds a mark of what is in it: /img/karlstejn.webp is served as
 * /img/karlstejn.3fa09c1d.webp. A changed file gets a new address, so no browser and no service worker can take the old one for it, and
 * all of them may keep it for ever. scripts/stamp.ts gives the names and writes the list, and the build fails when one of them is not right.
 */
import FILES from "./files.json" with { type: "json" };

/** Folders whose files are named like that. */
export const STAMPED = /^\/(courses|icons|img|music|sounds|splash)\//;
const marks: Record<string, string> = FILES;

/** @param path without the mark. One that is not in the list yet stays as it is, so that a new file can be tried at once in development. */
export const fileUrl = (path: string): string => (marks[path] ? withMark(path, marks[path]) : path);
/** Changes with what is in the file. */
export const markOf = (path: string): string | undefined => marks[path];

export const withMark = (path: string, mark: string): string => path.replace(/\.\w+$/, (end) => `.${mark}${end}`);
/** The same path without its mark. src/pwa/worker.js does it in the same way. */
export const plainOf = (path: string): string => path.replace(/\.[0-9a-f]{8}(\.\w+)$/, "$1");

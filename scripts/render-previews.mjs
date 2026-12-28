/**
 * Takes the pictures of the courses for the home page from the game itself: three cuts of the one behind the cards into public/img/home, the one
 * on the card in two sizes into public/img, and the poster of the game for previews of links. Where the camera stands is in src/scene/album.ts.
 *
 *   npm i --no-save playwright && npm run previews                  all of them, it takes about twenty minutes
 *   npm run previews -- --new                                       only those that are missing, after a course has been added
 *   npm run previews -- karlstejn                                   only this course
 *   npm run previews -- karlstejn --cut card                        and only this cut: tall, low, wide or card
 *   npm run previews -- --check                                     takes nothing, only looks through the pictures that are there
 *
 *   npm run previews -- --soft                                      takes nothing either, only makes the blurred copies anew
 *
 * --at     address of a development server that runs already. Otherwise one is started: only there the page has a studio.
 * --jobs   so many pictures at the same time, 3 if nothing is said
 *
 * No picture is kept before it has been checked twice. The studio asks the scene whether every shader, texture, model and shadow is there and
 * whether two pictures in a row are the same, see `faultsOf` in src/scene/Studio.tsx. Then lib-picture.mjs looks at the picture itself. If
 * anything is wrong the page is opened anew and the picture taken again. After the third time the old one stays and the script fails.
 */
import { spawn } from "node:child_process";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { fileUrl, withMark } from "../src/lib/files.ts";
import { CARD, cardPath, CUTS, picturePath, SOFT } from "../src/lib/pictures.ts";
import { ALBUM, viewFor } from "../src/scene/album.ts";
import { faultsIn } from "./lib-picture.mjs";
import { stamp } from "./stamp.ts";

const args = process.argv.slice(2);
const option = (name, plain) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? plain : args.splice(at, 2)[1];
};
const [own, jobs, cut] = [option("at", null), Number(option("jobs", 3)), option("cut", null)];
const [missing, check, soft] = ["new", "check", "soft"].map((name) => args.includes(`--${name}`));
const only = args.filter((a) => !a.startsWith("--"));
const PORT = 3177;
const base = own ?? `http://localhost:${PORT}`;
const root = fileURLToPath(new URL("..", import.meta.url));
const TRIES = 3;
/** Pixels that are drawn for each one that is kept, along one side. Edges and blades of grass get as smooth as no screen could show them live. */
const FINER = { tall: 2, low: 2, wide: 1.5, card: 2 };
const POSTER = "preview";

/** The files that come out of one picture, with their sizes and how well they are kept. A new one is saved under `path`, the one that is there has a mark in its name. */
function filesOf(course, kind) {
  const file = (url, size, quality) => ({ path: `${root}public${url}`, kept: `${root}public${fileUrl(url)}`, size, quality });
  if (course === POSTER) return [file("/img/preview.webp", [1600, 900], 82)];
  if (kind === "card") return CARD.widths.map((width) => file(cardPath(course, width), [width, Math.round((width * CARD.page[1]) / CARD.page[0])], 82));
  const { page, sharp: dots } = CUTS[kind];
  return [file(picturePath(course, kind), page.map((side) => Math.round(side * dots)), 80)];
}

const courses = JSON.parse(await readFile(`${root}src/game/course/index.json`, "utf8")).map((c) => c.id);
const strange = [...only.filter((name) => ![...courses, POSTER].includes(name)), ...courses.filter((id) => !ALBUM[id])];
if (strange.length) throw new Error(`No course or no view in src/scene/album.ts: ${strange.join(", ")}`);
const there = (path) => access(path).then(() => true, () => false);

/** What is still to be done. */
const list = [];
for (const course of only.length ? only : [...courses, POSTER])
  for (const kind of course === POSTER ? ["card"] : [...Object.keys(CUTS), "card"]) {
    if (cut && kind !== cut) continue;
    const files = filesOf(course, kind);
    if (missing && (await Promise.all(files.map((f) => there(f.kept)))).every(Boolean)) continue;
    list.push({ course, kind, files, name: course === POSTER ? POSTER : `${course} ${kind}` });
  }

const failed = [];
if (check) {
  await each(8, async ({ name, files }) => {
    for (const { kept, size } of files) {
      const faults = (await there(kept)) ? await faultsIn(kept, size) : ["is missing"];
      if (faults.length) failed.push(`${name}: ${faults.join("; ")}`);
    }
  });
} else {
  if (list.length && !soft) await render().finally(stamp);
  await soften();
  await stamp();
}
if (failed.length) {
  console.error(`\n${failed.length} of the pictures are not good:\n  ${failed.join("\n  ")}`);
  process.exitCode = 1;
} else console.log(soft ? "The blurred copies are made." : check ? "All pictures are complete." : "All pictures have been taken and checked.");

/** The copies that lie behind the logo. They come from the finished pictures, and the same picture always gives the same copy. */
async function soften() {
  const marks = JSON.parse(await readFile(`${root}src/lib/files.json`, "utf8"));
  for (const [cut, { page }] of Object.entries(CUTS))
    await Promise.all(courses.map(async (course) => {
      const path = picturePath(course, cut);
      // Its picture has failed, that is said anyway.
      if (!marks[path]) return;
      const small = await sharp(`${root}public${withMark(path, marks[path])}`).resize(...page.map((side) => Math.round(side * SOFT.sharp)), { kernel: "lanczos3" }).toBuffer();
      await writeFile(`${root}public${picturePath(course, cut, true)}`, await sharp(small).blur(SOFT.blur * SOFT.sharp).webp({ quality: 95, effort: 6, smartSubsample: true }).toBuffer());
    }));
}

/** Several at a time, as long as there are some left. */
async function each(many, run) {
  await Promise.all(Array.from({ length: Math.min(many, list.length) }, async () => { while (list.length) await run(list.shift()); }));
}

async function render() {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const server = own ? null : spawn(process.execPath, [`${root}node_modules/next/dist/bin/next`, "dev", "-p", String(PORT)], { cwd: root, stdio: "ignore" });
  const browsers = [];
  try {
    for (let i = 0; ; i++) {
      const status = await fetch(base).then((r) => r.status, () => 0);
      if (status === 200) break;
      if (status >= 500) throw new Error(`${base} answers with ${status}. The page does not work, "npm run dev" tells why.`);
      if (i > 300) throw new Error(`${base} does not answer`);
      await new Promise((done) => setTimeout(done, 200));
    }
    await mkdir(`${root}public/img/home`, { recursive: true });
    await Promise.all(
      Array.from({ length: Math.min(jobs, list.length) }, async () => {
        // All pages of a browser are painted by one and the same process, so everybody gets a browser of his own.
        const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
        browsers.push(browser);
        let studio = null;
        while (list.length) {
          const job = list.shift();
          let faults = [];
          for (let n = 1; n <= TRIES; n++) {
            studio ??= await open(browser);
            const from = Date.now();
            faults = await take(studio, job).catch((e) => [e.message.split("\n")[0]]);
            console.log(`${job.name} ${((Date.now() - from) / 1000).toFixed(0)} s ${faults.length ? `NOT GOOD, try ${n}: ${faults.join("; ")}` : "ok"}`);
            if (!faults.length) break;
            await studio.page.context().close();
            studio = null;
          }
          if (faults.length) failed.push(`${job.name}: ${faults.join("; ")}`);
        }
      }),
    );
  } finally {
    for (const browser of browsers) await browser.close();
    server?.kill();
  }
}

/** A page with a studio, and everything that goes wrong on it. */
async function open(browser) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "cs" });
  const page = await context.newPage();
  const troubles = [];
  // Whatever counts the visitors does not belong to the picture.
  await page.route((url) => !url.href.startsWith(base) && url.protocol.startsWith("http"), (route) => route.abort());
  page.on("pageerror", (e) => troubles.push(`error on the page: ${e.message.split("\n")[0]}`));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("ERR_FAILED") && troubles.push(`error: ${m.text().slice(0, 200)}`));
  page.on("requestfailed", (r) => r.url().startsWith(base) && !r.url().includes("/_next/image") && troubles.push(`${r.url()} did not come`));
  // Always all details and a clear day, whatever the machine could keep up with.
  await page.addInitScript(() => localStorage.setItem("golfingers.settings", JSON.stringify({ lang: "cs", quality: "high", realWeather: false, daytime: "day", weather: "clear" })));
  await page.goto(`${base}/?studio`);
  await page.waitForFunction(() => window.golfingers?.take, null, { timeout: 120_000 });
  troubles.length = 0;
  return { page, troubles };
}

/** Takes one picture, and keeps it only if nothing is wrong with it. */
async function take({ page, troubles }, { course, kind, files }) {
  troubles.length = 0;
  const largest = files.reduce((a, b) => (b.size[0] > a.size[0] ? b : a));
  const size = course === POSTER ? largest.size : kind === "card" ? CARD.page : CUTS[kind].page;
  const dots = course === POSTER ? 2 : (largest.size[0] / size[0]) * FINER[kind];
  const order = course === POSTER
    ? await page.evaluate(([size, dots]) => ({ ...window.golfingers.poster, stand: null, size, dots }), [size, dots])
    : { course, ...viewFor(course, kind, size), size, dots };
  const late = new Promise((_, fail) => setTimeout(() => fail(new Error("nothing came for three minutes")), 180_000).unref());
  const { picture, faults, contents } = await Promise.race([page.evaluate((order) => window.golfingers.take(order), order), late]);
  if (contents && !contents.clear) faults.push("something hides the green");
  if (contents?.close > 0.04) faults.push(`${(contents.close * 100).toFixed(0)} % of it is something right in front of the lens`);
  if (contents?.house > 0.4) faults.push(`${(contents.house * 100).toFixed(0)} % of it is houses or rocks`);
  const png = Buffer.from(picture.slice(picture.indexOf(",") + 1), "base64");
  const done = [];
  for (const { path, size, quality } of files) {
    const webp = await sharp(png).resize(...size, { kernel: "lanczos3" }).webp({ quality, effort: 6, smartSubsample: true }).toBuffer();
    faults.push(...(await faultsIn(webp, size)));
    done.push([path, webp]);
  }
  faults.push(...troubles);
  if (!faults.length) for (const [path, webp] of done) await writeFile(path, webp);
  return faults;
}

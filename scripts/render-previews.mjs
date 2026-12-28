/**
 * Takes the pictures behind the home page from the game itself, three cuts for every course and for the start of the page, and
 * puts them into public/img/home. The page only fades from one to the next, see src/ui/Backdrop.tsx.
 *
 *   npm i --no-save playwright && npm run previews                  all of them, it takes a while
 *   npm run previews -- --new                                       only those that are missing, after a course has been added
 *   npm run previews -- karlstejn hero                              only these
 *
 * --at     address of a development server that runs already. Otherwise one is started: only there the page has a studio.
 */
import { spawn } from "node:child_process";
import { access, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { CUTS, HERO, pictureUrl } from "../src/lib/pictures.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const args = process.argv.slice(2);
const option = (name, plain) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? plain : args.splice(at, 2)[1];
};
const own = option("at", null);
const missing = args.includes("--new");
const only = args.filter((a) => !a.startsWith("--"));
const PORT = 3177;
const base = own ?? `http://localhost:${PORT}`;
const root = fileURLToPath(new URL("..", import.meta.url));
const fileOf = (name, cut) => `${root}public${pictureUrl(name, cut)}`;
/** Good enough for grass that lies behind the cards. */
const QUALITY = 80;

const courses = JSON.parse(await readFile(`${root}src/game/course/index.json`, "utf8")).map((c) => c.id);
const names = [HERO, ...courses];
const strange = only.filter((name) => !names.includes(name));
if (strange.length) throw new Error(`There is no course called ${strange.join(", ")}`);
const there = (path) => access(path).then(() => true, () => false);
const isWanted = async (name, cut) => !missing || !(await there(fileOf(name, cut)));

const server = own ? null : spawn(process.execPath, [`${root}node_modules/next/dist/bin/next`, "dev", "-p", String(PORT)], { cwd: root, stdio: "ignore" });
const browsers = [];
try {
  for (let i = 0; ; i++) {
    if (await fetch(base).then((r) => r.ok, () => false)) break;
    if (i > 300) throw new Error(`${base} does not answer`);
    await new Promise((done) => setTimeout(done, 200));
  }
  await mkdir(`${root}public/img/home`, { recursive: true });
  // One page for each cut: its shaders, trees and materials are needed for all courses.
  await Promise.all(Object.keys(CUTS).map(session));
} finally {
  for (const browser of browsers) await browser.close();
  server?.kill();
}

async function session(cut) {
  const wanted = [];
  for (const name of only.length ? only : names) if (await isWanted(name, cut)) wanted.push(name);
  if (!wanted.length) return;
  const { page: [width, height], sharp: dots } = CUTS[cut];
  // All pages of a browser are painted by one and the same process, which has no more than one core of the processor.
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  browsers.push(browser);
  // The scene is never sharper than two pixels for one of the page. Whatever is more than needed makes the edges smoother.
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "cs" });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(cut, e.message));
  // Always all details and a clear day, whatever the machine could keep up with.
  await page.addInitScript(() => localStorage.setItem("golfingers.settings", JSON.stringify({ lang: "cs", quality: "high", realWeather: false, daytime: "day", weather: "clear" })));
  await page.goto(`${base}/?studio=${wanted[0]}`);
  await page.addStyleTag({ content: ".home > :not(.studio) { visibility: hidden }" });
  const size = [Math.round(width * dots), Math.round(height * dots)];
  for (const name of wanted) {
    await page.evaluate((name) => window.golfingers?.studio?.(name), name);
    await page.waitForSelector(`.studio[data-ready="${name}"]`, { timeout: 300_000 });
    // The shadows and the grass find their place within the first pictures.
    await page.waitForTimeout(1500);
    const png = await page.screenshot({ type: "png", timeout: 120_000 });
    const file = fileOf(name, cut);
    await writeFile(file, await sharp(png).resize(...size).webp({ quality: QUALITY, effort: 6, smartSubsample: true }).toBuffer());
    console.log(`${name} ${cut} ${size.join("×")} ${((await stat(file)).size / 1024).toFixed(0)} kB`);
  }
  await context.close();
}

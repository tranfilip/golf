/**
 * Renders the pictures on the home screen from the game itself.
 *
 *   npm run dev -- -p 3111
 *   npm i --no-save playwright sharp && node scripts/render-images.mjs http://localhost:3111 [picture ...]
 *
 * Needs the development server: only there the page exposes its state.
 */
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const sharp = require("sharp");

const base = process.argv[2] ?? "http://localhost:3000";
const RAD = Math.PI / 180;
/** Stills of the scene behind the home page. The heroes are shown until the scene itself is ready, without the golfer, who may wear something else. The last one is for previews of links. */
const POSTERS = [
  { file: "hero", w: 1600, h: 900, empty: true },
  { file: "hero-tall", w: 360, h: 720, scale: 2, empty: true },
  { file: "preview", w: 1600, h: 900 },
];
/** Camera: focus x, y, z in the course frame, on the real land z counts from the ground there, compass-free yaw, pitch and distance. */
const SHOTS = [
  { file: "hodkovicky", course: "hodkovicky", hole: 9, w: 720, h: 440, at: [-42, 470, 0], yaw: 78, pitch: 24, dist: 118 },
  { file: "hostivar", course: "hostivar", hole: 12, w: 720, h: 440, at: [-212, -128, 0], yaw: 145, pitch: 25, dist: 92 },
  { file: "ypsilon", course: "ypsilon", hole: 17, w: 720, h: 440, at: [-120, 60, 0], yaw: -88, pitch: 20, dist: 120 },
  // Greens with the sea or a pond behind them, seen from where the coast shows best.
  ...Object.entries({
    "st-andrews": [11, 120, 20, 125], carnoustie: [18, 40, 20, 125], ballybunion: [11, -125, 20, 125], kinsale: [12, 140, 20, 145],
    "te-awanga": [15, 85, 20, 135], "matauri-bay": [7, 40, 19, 125], bandon: [16, -170, 20, 125], pariz: [15, 75, 22, 125],
  }).map(([course, [hole, yaw, pitch, dist]]) => ({ file: course, course, hole, w: 720, h: 440, yaw, pitch, dist })),
  // The rest looks at a green from the side of the fairway.
  ...Object.entries({
    albatross: 18, austerlitz: 18, beroun: 7, berovice: 16, "berovice-9": 5, "black-bridge": 18, bohdanec: 18,
    "casa-serena": 11, celadna: 18, "celadna-new": 16, greensgate: 11, "greensgate-akademie": 4, hluboka: 8,
    "hluboka-9": 9, "karlovy-vary": 13, karlstejn: 14, konopiste: 9, "konopiste-9": 4, "konopiste-radecky": 6,
    kynzvart: 14, lipiny: 7, loreta: 9, malevil: 12, "marianske-lazne": 16, mstetice: 3, oaks: 18, ostravice: 2,
    panorama: 18, ropice: 17, "ropice-akademie": 5, "ropice-ocelova": 4, silherovice: 18, "silherovice-9": 9,
    sokolov: 18, usti: 18, zbraslav: 16,
    newcastle: 9, sotogrande: 4,
    "skalni-mesto": 2, rybniky: 3, vinice: 3, "krkonose-v-zime": 1, halda: 3, "hradni-prikop": 4,
  }).map(([course, hole]) => ({ file: course, course, hole, w: 720, h: 440 })),
];
const only = process.argv.slice(3);

const lookAtGreen = async ({ course, hole }) => {
  const { holes } = JSON.parse(await readFile(new URL(`../public/courses/${course}.json`, import.meta.url), "utf8"));
  const { line, pin } = holes[hole - 1];
  const from = line[line.length - 2];
  const way = Math.atan2(pin[1] - from[1], pin[0] - from[0]);
  return { at: [pin[0] - Math.cos(way) * 14, pin[1] - Math.sin(way) * 14, 0], yaw: way / RAD + 25, pitch: 22, dist: 100 };
};

/** A few pages at a time, more of them would only wait for the processor. */
const each = async (list, run) => {
  const rest = list.filter((s) => !only.length || only.includes(s.file));
  await Promise.all(Array.from({ length: 4 }, async () => { while (rest.length) await run(rest.shift()); }));
};

const save = async (page, file) => {
  const png = await page.screenshot({ type: "png" });
  await writeFile(new URL(`../public/img/${file}.webp`, import.meta.url), await sharp(png).webp({ quality: 82 }).toBuffer());
  console.log(file);
  await page.close();
};

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
await each(SHOTS, async (s) => {
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1 });
  await page.addInitScript(([course, n]) => {
    // Always the same light, whatever the weather is like today, and all details, whatever the machine could keep up with.
    localStorage.setItem("golfingers.settings", JSON.stringify({ realWeather: false, daytime: "day", weather: "clear", quality: "high" }));
    const round = { v: 1, courseId: course, scores: Array(n - 1).fill(4), strokes: 0, ball: null };
    localStorage.setItem(`golfingers.round.${course}`, JSON.stringify(round));
  }, [s.course, s.hole]);
  await page.goto(`${base}/hra/${s.course}`);
  await page.waitForFunction(() => window.golfingers && window.golfingers.game.getState().phase !== "loading", null, { timeout: 60_000 });
  // The data is there before the picture is, until then the page shows how far it got.
  await page.waitForSelector(".loading", { state: "detached", timeout: 60_000 });
  await page.addStyleTag({ content: ".hud, .labels { display: none !important }" });
  const { at, yaw, pitch, dist } = { ...(await lookAtGreen(s)), ...s };
  await page.evaluate((still) => {
    const { world } = window.golfingers.game.getState();
    if (world.land) still.z += world.height(still.x, still.y);
    window.golfingers.live.still = still;
  }, {
    x: at[0], y: at[1], z: at[2], yaw: yaw * RAD, pitch: pitch * RAD, dist,
  });
  await page.waitForTimeout(2500);
  await save(page, s.file);
});
await each(POSTERS, async (s) => {
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: s.scale ?? 1 });
  // All details, whatever the machine that takes the picture could keep up with.
  await page.addInitScript(() => localStorage.setItem("golfingers.settings", JSON.stringify({ quality: "high", skipMoves: true })));
  await page.goto(base);
  await page.waitForFunction(() => window.golfingers, null, { timeout: 60_000 });
  await page.evaluate((empty) => Object.assign(window.golfingers.live, { still: {}, empty }), !!s.empty);
  await page.addStyleTag({ content: ".home > :not(.backdrop) { visibility: hidden } .backdrop-scene { transition: none !important }" });
  await page.waitForSelector(".backdrop.ready", { timeout: 60_000 });
  await page.waitForTimeout(1200);
  await save(page, s.file);
});
await browser.close();

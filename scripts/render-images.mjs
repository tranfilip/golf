/**
 * Renders the pictures on the home screen from the game itself.
 *
 *   npm run dev -- -p 3111
 *   npm i --no-save playwright sharp && node scripts/render-images.mjs http://localhost:3111
 *
 * Needs the development server: only there the page exposes its state.
 */
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const sharp = require("sharp");

const base = process.argv[2] ?? "http://localhost:3000";
const RAD = Math.PI / 180;
/** Camera: focus x, y, z in the course frame, compass-free yaw, pitch and distance. */
const SHOTS = [
  { file: "hero", course: "hodkovicky", hole: 2, w: 1600, h: 760, at: [74, 92, 1.5], yaw: -30, pitch: 14, dist: 104 },
  { file: "hodkovicky", course: "hodkovicky", hole: 9, w: 720, h: 440, at: [-42, 470, 0], yaw: 78, pitch: 24, dist: 118 },
  { file: "hostivar", course: "hostivar", hole: 12, w: 720, h: 440, at: [-212, -128, 0], yaw: 145, pitch: 25, dist: 92 },
  { file: "ypsilon", course: "ypsilon", hole: 17, w: 720, h: 440, at: [-120, 60, 0], yaw: -88, pitch: 20, dist: 120 },
];
const only = process.argv.slice(3);

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
await Promise.all(
  SHOTS.filter((s) => !only.length || only.includes(s.file)).map(async (s) => {
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1 });
    await page.addInitScript(([course, n]) => {
      const round = { v: 1, courseId: course, scores: Array(n - 1).fill(4), strokes: 0, ball: null };
      localStorage.setItem(`odpal.round.${course}`, JSON.stringify(round));
    }, [s.course, s.hole]);
    await page.goto(`${base}/hra/${s.course}`);
    await page.waitForFunction(() => window.odpal && window.odpal.game.getState().phase !== "loading", null, { timeout: 60_000 });
    await page.addStyleTag({ content: ".hud, .labels { display: none !important }" });
    await page.evaluate((still) => (window.odpal.live.still = still), {
      x: s.at[0], y: s.at[1], z: s.at[2], yaw: s.yaw * RAD, pitch: s.pitch * RAD, dist: s.dist,
    });
    await page.waitForTimeout(2500);
    const png = await page.screenshot({ type: "png" });
    await writeFile(new URL(`../public/img/${s.file}.webp`, import.meta.url), await sharp(png).webp({ quality: 84 }).toBuffer());
    console.log(s.file);
    await page.close();
  }),
);
await browser.close();

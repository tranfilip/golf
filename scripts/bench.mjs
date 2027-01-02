/**
 * Measures how the game runs, always with the same scenes and the same dice, and fails when it takes more than
 * perf-budget.json allows.
 *
 *   npm i --no-save playwright && npx playwright install chromium webkit && npm run bench
 *   npm run bench -- --only standrews,home --json result.json
 *
 * --browser "chromium", "webkit" or both, which it is by default. Safari and all browsers on an iPhone are WebKit, and what is
 *          slow there often costs nothing anywhere else. A scene in WebKit has "webkit" before its name.
 * --only   names of scenes, "round" is a whole round, "home" the home page and "bars" the taps on both bars of a stroke,
 *          "links" the way from a hole without trees to one with some
 * --json   file for all the numbers
 * --root   directory with the build, its own by default
 * --with   a browser other than the one that belongs to playwright, "webkit=/path/to/pw_run.sh"
 * --live   waits for the display between two pictures, and only then there are pictures a second to be counted
 * --slow   how many times slower than this machine the processor has to be, 1 by default
 * --paint  also times the painting by software, in milliseconds that only mean something next to others from the same machine
 * --no-check  only measures
 *
 * Nothing is painted while the pictures are being counted: a machine without a graphics chip would measure nothing but
 * itself. What goes to the chip is counted instead, call by call and face by face. The clock of the page goes on by a
 * sixtieth of a second with every picture, so every machine sees the same ones. Only "bars" waits for the display: there it
 * is about when a picture comes, and not about what is in it.
 */
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { watchPage } from "./bench-page.js";

const engines = createRequire(import.meta.url)("playwright");
const option = (name, plain) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? plain : (process.argv[at + 1] ?? "").startsWith("--") || at + 1 === process.argv.length ? true : process.argv[at + 1];
};
const own = fileURLToPath(new URL("..", import.meta.url));
const root = option("root", own);
const only = option("only", null)?.split(",");
const browsers = option("browser", "chromium,webkit").split(",");
const [other, path] = String(option("with", "")).split("=");
const slow = Number(option("slow", 1));
const port = Number(option("port", 3199));
const base = `http://localhost:${port}`;

/** A phone held upright. On the lower level of detail that phones begin with, see quality.ts. */
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

/** The large window of a computer, where the most can be seen at once. */
const DESK = { viewport: { width: 1470, height: 833 }, deviceScaleFactor: 2 };

/** The page of a phone in a window that has a mouse wheel. One pixel for one of the page: all of them are painted by the processor here. */
const SMALL = { viewport: PHONE.viewport, deviceScaleFactor: 1 };

/** Holes of all three kinds, at every hour and in the weather that costs the most. `hole` counts from 1. */
export const SCENES = [
  { name: "hodkovicky", course: "hodkovicky", hole: 9, daytime: "day", weather: "clear", quality: "medium" },
  { name: "karlstejn", course: "karlstejn", hole: 14, daytime: "night", weather: "clear", quality: "medium" },
  { name: "standrews", course: "st-andrews", hole: 1, daytime: "day", weather: "rain", quality: "medium" },
  { name: "matauri", course: "matauri-bay", hole: 7, daytime: "day", weather: "clear", quality: "high" },
  { name: "castle", course: "hradni-prikop", hole: 4, daytime: "night", weather: "rain", quality: "medium" },
  { name: "ponds", course: "rybniky", hole: 3, daytime: "sunset", weather: "clear", quality: "high" },
  { name: "sky", course: "nebeske-ostrovy", hole: 5, daytime: "day", weather: "clear", quality: "high" },
  { name: "volcano", course: "sopka", hole: 4, daytime: "day", weather: "clear", quality: "high" },
  { name: "desk", course: "hodkovicky", hole: 1, daytime: "day", weather: "clear", quality: "high", device: DESK },
];

/** The ones that WebKit plays as well: a clear day, and a night with rain. */
const WEBKIT = ["hodkovicky", "castle"];

const savedFor = (s) => ({
  settings: { lang: "cs", realWeather: false, daytime: s.daytime ?? "day", weather: s.weather ?? "clear", quality: s.quality ?? "medium", skipMoves: false },
  tutorial: true,
  ...(s.course && { [`round.${s.course}`]: { v: 1, courseId: s.course, scores: Array(s.hole - 1).fill(4), strokes: 1, ball: s.ball ?? null } }),
});

async function pageFor(browser, s, dry) {
  const context = await browser.newContext({ ...(s.device ?? PHONE), serviceWorkers: "block", locale: "cs" });
  const page = await context.newPage();
  await page.addInitScript(`(${watchPage.toString()})(${JSON.stringify({ dry, saved: savedFor(s), seed: 7 })})`);
  page.on("pageerror", (e) => console.error(s.name, e.message));
  if (browser.browserType().name() !== "chromium") return { page, close: () => context.close() };
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
  await cdp.send("HeapProfiler.enable");
  return { page, cdp, close: () => context.close() };
}
const live = !!option("live", false);
/** Lets time go by until the game has come to one of these phases, or for so many seconds. */
const wait = (page, seconds, name) =>
  live
    ? name ? phase(page, name) : page.waitForTimeout(seconds * 1000)
    : page.evaluate(
        async ({ seconds, names }) => {
          const { game } = window.golfingers;
          await window.bench.rush(seconds, () => !!names?.includes(game.getState().phase));
          if (names && !names.includes(game.getState().phase)) throw new Error(`still ${game.getState().phase} after ${seconds} s instead of ${names}`);
        },
        { seconds, names: name && [name].flat() },
      );
const phase = (page, name, timeout = 60_000) => page.waitForFunction((n) => n.includes(window.golfingers.game.getState().phase), [name].flat(), { timeout, polling: 30 });
const drawn = (page) => page.waitForFunction(() => window.golfingers?.game?.getState().drawn && !document.querySelector(".loading"), null, { timeout: 120_000, polling: 50 });
const place = (page) => page.evaluate(() => window.bench.pictures.length - 1);
const since = (page, from) => page.evaluate((n) => window.bench.sum(n), from);
const during = async (page, seconds, name) => {
  const from = await place(page);
  await wait(page, seconds, name);
  return since(page, from);
};
const holds = async (page, cdp) => {
  await cdp.send("HeapProfiler.collectGarbage");
  return page.evaluate(() => {
    const { memory, programs } = window.bench;
    const canvas = document.querySelector("canvas");
    // The canvas itself: four samples of colour and of depth, and two pictures without.
    const picture = canvas ? canvas.width * canvas.height * (4 * 8 + 8) : 0;
    const mb = (n) => n / 2 ** 20;
    return { heap: mb(performance.memory.usedJSHeapSize), textures: mb(memory.textures), buffers: mb(memory.buffers), targets: mb(memory.targets), picture: mb(picture), programs: programs.count, geometries: window.golfingers.chip().info.memory.geometries };
  });
};

/** Lets the ball be struck like a player would, without waiting for the gauges. */
const hit = async (page, power) => {
  await page.evaluate(() => window.golfingers.game.getState().startStroke());
  await wait(page, 5, "line");
  await page.evaluate(() => window.golfingers.game.getState().lockDirection(0));
  await wait(page, 5, "power");
  await page.evaluate((p) => window.golfingers.game.getState().hit(p), power);
};

/**
 * What only came up in the middle of the game: ways of drawing that the chip had to get ready first, and parts of the
 * page that got a layer of their own. While the camera flies in, the loading screen is still on its way out.
 */
const firsts = (page) =>
  page.evaluate(() => {
    const names = (list) => list.filter(({ phase }) => phase !== "intro").map(({ name, phase }) => `${name}, ${phase}`);
    return { ways: names(window.bench.ways.late), layers: names(window.bench.born) };
  });

/** Turns the shot to one side and back again. */
const sweep = (page) =>
  page.evaluate(() => {
    let left = 150;
    const turn = () => {
      window.golfingers.game.getState().turn(left > 75 ? 0.006 : -0.006);
      if (--left) requestAnimationFrame(turn);
    };
    // Not something that the game asks for.
    turn.ours = true;
    turn();
  });

/**
 * The same shot in WebKit. It does not tell what is in its memory, but there is something else to be looked at: whether the
 * page waits for the graphics chip, how much of it is painted anew over every picture, and how often a picture comes when
 * the display sets the pace.
 */
async function playWebKit(browser, s) {
  const { page, close } = await pageFor(browser, s, true);
  const from = Date.now();
  await page.goto(`${base}/hra/${s.course}`);
  await drawn(page);
  const out = { load: Date.now() - from };
  await page.keyboard.press("Shift");
  await page.evaluate(() => window.golfingers.game.getState().skip());
  await wait(page, 5, "aim");
  await wait(page, 1.5);
  out.aim = await during(page, 2);
  await sweep(page);
  out.turn = await during(page, 2.3);
  await wait(page, 0.3);
  const at = await place(page);
  for (let i = 0; i < 2; i++) {
    await sweep(page);
    await page.waitForTimeout(2300);
  }
  out.shown = await since(page, at);
  await hit(page, 0.93);
  await wait(page, 5, "flight");
  out.flight = await during(page, 60, "pause");
  await wait(page, 10, ["travel", "holed"]);
  await page.evaluate(() => window.golfingers.game.getState().skip());
  await wait(page, 5, ["aim", "tap"]);
  Object.assign(out, await firsts(page));
  out.late = await page.evaluate(() => window.bench.programs.late);
  await close();
  return out;
}

async function playScene(browser, s) {
  const { page, cdp, close } = await pageFor(browser, s, true);
  const from = Date.now();
  await page.goto(`${base}/hra/${s.course}`);
  await drawn(page);
  const out = { load: Date.now() - from };
  // The first key switches the sound on.
  await page.keyboard.press("Shift");
  out.intro = await during(page, 2.5);
  await page.evaluate(() => window.golfingers.game.getState().skip());
  await wait(page, 5, "aim");
  await wait(page, 1.5);
  out.holds = await holds(page, cdp);
  // Everything that can be seen in this very moment, always from the same place.
  out.aim = await during(page, 2);
  await sweep(page);
  out.turn = await during(page, 2.3);
  await wait(page, 0.3);
  await hit(page, 0.93);
  await wait(page, 5, "flight");
  out.flight = await during(page, 60, "pause");
  await wait(page, 10, ["travel", "holed"]);
  out.ride = await during(page, 6);
  await page.evaluate(() => window.golfingers.game.getState().skip());
  await wait(page, 5, ["aim", "tap"]);
  // Onto the green for a long putt.
  await page.evaluate(() => {
    const { game } = window.golfingers;
    const { world, practise } = game.getState();
    const [x, y] = world.hole.pin;
    let spot = [x + 1.5, y];
    for (let r = 9; r > 1.5; r -= 0.5)
      for (let a = 0; a < 6.28; a += 0.4) {
        const p = [x + Math.cos(a) * r, y + Math.sin(a) * r];
        if (world.surfaceAt(...p) === world.surfaceAt(x, y)) return practise(p);
      }
    practise(spot);
  });
  await wait(page, 0.7);
  await hit(page, 0.8);
  await wait(page, 5, "flight");
  out.roll = await during(page, 60, "pause");
  await page.evaluate(() => window.golfingers.game.getState().endPractice());
  await wait(page, 5, ["aim", "tap"]);
  await wait(page, 3);
  Object.assign(out, await firsts(page));
  // On to the next hole, or back to the first one.
  const at = await place(page);
  out.change = await hop(page, s.next ?? 0);
  out.change = { ms: out.change, ...(await since(page, at)) };
  // A shader that was missing until now has held up the picture, also in the moment when one hole takes the place of the other.
  out.late = await page.evaluate(() => window.bench.programs.late);
  await close();
  return out;
}

/**
 * Stops both needles with real taps while the display sets the pace. A jerk under the finger is felt more than anything else,
 * so the longest picture in the half second after each tap counts, next to those right before it.
 */
async function playBars(browser) {
  const s = { name: "bars", course: "hodkovicky", hole: 1, quality: "medium" };
  const { page, close } = await pageFor(browser, s, true);
  await page.goto(`${base}/hra/${s.course}`);
  await drawn(page);
  const { width, height } = page.viewportSize();
  const tap = () => page.touchscreen.tap(width / 2, height * 0.35);
  await page.evaluate(() => addEventListener("pointerdown", (e) => (window.bench.tapped = e.timeStamp), { capture: true }));
  await page.evaluate(() => window.golfingers.game.getState().skip());
  await phase(page, "aim");
  // The first touch wakes up the sound.
  await tap();
  const tapped = async (next) => {
    await page.waitForTimeout(1200);
    await tap();
    await phase(page, next);
    await page.waitForTimeout(600);
    return page.evaluate(() => {
      const { pictures, tapped } = window.bench;
      const gaps = pictures.slice(1).map(({ t }, i) => [t - tapped, t - pictures[i].t]);
      const most = (from, to) => Math.max(...gaps.filter(([at]) => at > from && at <= to).map(([, gap]) => gap));
      return { before: most(-500, 0), at: gaps.find(([at]) => at > 0)[1], after: most(0, 500) };
    });
  };
  const all = [];
  for (let i = 0; i < 3; i++) {
    await phase(page, "aim");
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.golfingers.game.getState().startStroke());
    all.push({ bar: "line", ...(await tapped("power")) }, { bar: "power", ...(await tapped("flight")) });
    await phase(page, ["travel", "holed"]);
    await page.evaluate(() => window.golfingers.game.getState().skip());
  }
  await close();
  // Anything can hold up a machine once. What the game itself does comes back every time.
  const half = (bar) => all.filter((t) => t.bar === bar).map((t) => t.after).sort((x, y) => x - y)[1];
  return { all, tap: Math.max(half("line"), half("power")) };
}

/** Leaves for hole `n`, counted from 0, and tells how many milliseconds it took until it could be seen. */
const hop = (page, n) =>
  page.evaluate(async (n) => {
    const { game } = window.golfingers;
    const { round, arrive } = game.getState();
    const before = game.getState().place;
    const from = performance.now();
    game.setState({ phase: "leave", curtain: false, kept: null, round: { ...round, scores: Array(n).fill(4), strokes: 0, ball: null } });
    arrive();
    await new Promise((done) => {
      const look = () => (game.getState().place !== before && game.getState().drawn ? done() : setTimeout(look, 10));
      look();
    });
    return performance.now() - from;
  }, n);

/**
 * From a hole where no tree throws a shadow to one where some do. Nothing of that may be new to the chip, and nothing of the
 * new hole may be drawn before the curtain covers it, which only shows at the pace of the display.
 */
async function playLinks(browser) {
  const { page, close } = await pageFor(browser, { name: "links", course: "matauri-bay", hole: 1 }, true);
  await page.goto(`${base}/hra/matauri-bay`);
  await drawn(page);
  for (const n of [1, 0, 2]) await hop(page, n);
  await page.waitForTimeout(500);
  const late = await page.evaluate(() => window.bench.programs.late);
  await close();
  return { late };
}

/** Whoever plays a whole round must not have more and more in memory. */
async function playRound(browser) {
  const s = { name: "round", course: "hodkovicky", hole: 1 };
  const { page, cdp, close } = await pageFor(browser, s, true);
  await page.goto(`${base}/hra/${s.course}`);
  await drawn(page);
  const all = [];
  for (const n of [1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6]) {
    await hop(page, n);
    await page.evaluate(() => window.golfingers.game.getState().skip());
    await page.waitForTimeout(200);
    all.push(await holds(page, cdp));
  }
  await close();
  // The same holes once more.
  const mean = (list, k) => list.reduce((n, h) => n + h[k], 0) / list.length;
  const grown = Object.fromEntries(["heap", "textures", "buffers", "targets", "geometries", "programs"].map((k) => [k, mean(all.slice(6), k) - mean(all.slice(0, 6), k)]));
  return { all, grown };
}

/**
 * The home page. There must not be a scene in 3D. The strip of cards is moved the way a player does it: in Chromium by a finger, in WebKit, where
 * no finger can be sent, by a mouse wheel. With every picture the page writes down how long it has been busy, whether the strip has moved, which
 * card is in front, and whether the picture behind it has begun to come up.
 */
async function visitHome(browser) {
  const device = browser.browserType().name() === "chromium" ? PHONE : SMALL;
  const { page, cdp, close } = await pageFor(browser, { name: "home", device }, true);
  await page.addInitScript(() => {
    window.bench.contexts = 0;
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, ...how) {
      if (/webgl/.test(kind)) window.bench.contexts++;
      return getContext.call(this, kind, ...how);
    };
  });
  const from = Date.now();
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector(".backdrop img")?.complete, null, { timeout: 60_000 });
  const out = { load: Date.now() - from };
  await page.waitForTimeout(2500);
  const { width, height } = device.viewport;
  const [x, y] = [width / 2, height - 130];
  if (!cdp) await page.mouse.move(x, y);
  /** One card further, or back: a short flick of 160 pixels, or a turn of the wheel. */
  const swipe = async (way) => {
    if (!cdp) return page.mouse.wheel(way * 150, 0);
    const finger = (type, step) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: x + way * (80 - step * 20), y }] });
    await finger("touchStart", 0);
    for (let step = 1; step <= 8; step++) {
      await finger("touchMove", step);
      await page.waitForTimeout(12);
    }
    await finger("touchEnd");
  };
  await page.evaluate(() => {
    const { now } = window.bench;
    const idOf = (img) => decodeURIComponent(img.currentSrc || img.src).match(/\/img\/(?:home\/)?([\w-]+?)(?:-(?:small|tall|low|wide)(?:-soft)?)?(?:\.[0-9a-f]{8})?\.webp/)?.[1];
    const front = () => idOf(document.querySelector(".course[data-active] .course-img img"));
    const log = (window.bench.swipe = { gaps: [], moving: [], work: [], fades: [], cards: 0, commits: now.commits, during: 0, on: true });
    const slot = document.querySelector(".strip li");
    let [place, before] = [slot.getBoundingClientRect().x, now.commits];
    /** The card whose picture has not begun to come up yet, and since when. */
    let [seen, since] = [front(), null];
    let last = 0;
    const { port1, port2 } = new MessageChannel();
    let began = 0;
    // It comes when everything that belongs to the picture has been done: scripts, styles, layout and painting.
    port1.onmessage = () => log.work.push(performance.now() - began);
    const picture = (t) => {
      if (!log.on) return;
      began = performance.now();
      port2.postMessage(0);
      const { x } = slot.getBoundingClientRect();
      const moved = Math.abs(x - place) > 0.05;
      if (last) log.gaps.push(t - last);
      if (last && moved) log.moving.push(t - last), (log.during += now.commits - before);
      [last, place, before] = [t, x, now.commits];
      const id = front();
      if (id !== seen) [seen, since] = [id, t], log.cards++;
      if (since !== null)
        for (const el of document.querySelectorAll(".backdrop .view"))
          if (idOf(el.querySelector("img")) === seen && +getComputedStyle(el).opacity > 0) {
            log.fades.push(t - since);
            since = null;
            break;
          }
      requestAnimationFrame(picture);
    };
    requestAnimationFrame(picture);
  });
  for (const way of [1, 1, 1, 1, -1, -1]) {
    await swipe(way);
    await page.waitForTimeout(1300);
  }
  // Somebody who goes through the cards quickly.
  for (const way of [1, 1, 1]) {
    await swipe(way);
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1300);
  out.swipe = await page.evaluate(() => {
    const { swipe: log, now } = window.bench;
    log.on = false;
    const share = (list, part) => list.toSorted((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))];
    return {
      pictures: log.gaps.length, cards: log.cards, commits: now.commits - log.commits,
      moving: log.moving.length, during: log.during, moving95: share(log.moving, 0.95), movingLate: log.moving.filter((gap) => gap > 20).length,
      gap95: share(log.gaps, 0.95), worst: Math.max(...log.gaps), late: log.gaps.filter((gap) => gap > 20).length,
      work50: share(log.work, 0.5), work95: share(log.work, 0.95), work99: share(log.work, 0.99), workMost: Math.max(...log.work), busy: log.work.reduce((n, ms) => n + ms, 0),
      fades: log.fades, fade: share(log.fades, 0.5),
    };
  });
  // The picture of the card in front has come up by now, and those of its neighbours hang there.
  await page.waitForTimeout(1500);
  out.contexts = await page.evaluate(() => window.bench.contexts);
  out.shown = await page.evaluate(() => [...document.querySelectorAll(".backdrop .view")].filter((el) => getComputedStyle(el).opacity === "1").length);
  await page.evaluate(() => document.querySelector(".course[data-active] a.btn").click());
  const at = Date.now();
  await drawn(page);
  out.start = Date.now() - at;
  await close();
  return out;
}

/** Milliseconds a software renderer needs for one picture. No phone paints like that, but more work is more work. */
async function paintScene(browser, s) {
  const { page, cdp, close } = await pageFor(browser, s, false);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await page.goto(`${base}/hra/${s.course}`);
  await drawn(page);
  await page.evaluate(() => window.golfingers.game.getState().skip());
  await page.waitForTimeout(4000);
  const ms = await page.evaluate(async () => {
    const chip = window.golfingers.chip();
    const { render } = chip;
    const view = await new Promise((done) => {
      chip.render = (scene, camera) => {
        render.call(chip, scene, camera);
        if (camera.isPerspectiveCamera) done({ scene, camera });
      };
    });
    delete chip.render;
    if (chip.render !== render) chip.render = render;
    const gl = chip.getContext();
    const pixel = new Uint8Array(4);
    const all = [];
    for (let i = 0; i < 9; i++) {
      const from = performance.now();
      chip.render(view.scene, view.camera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      all.push(performance.now() - from);
    }
    return all.sort((a, b) => a - b)[2];
  });
  await close();
  return ms;
}

const server = spawn(process.execPath, [`${root}/node_modules/next/dist/bin/next`, "start", "-p", String(port)], { cwd: root, env: { ...process.env, NEXT_PUBLIC_BENCH: "1" }, stdio: "ignore" });
const args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-precise-memory-info", "--autoplay-policy=no-user-gesture-required"];
const results = {};
const JOBS = {
  chromium: [
    ...SCENES.map((s) => [s.name, async (browser) => ({ ...(await playScene(browser, s)), ...(option("paint", false) && { paint: await paintScene(browser, s) }) })]),
    ["round", playRound],
    ["links", playLinks],
    ["home", visitHome],
    ["bars", playBars],
  ],
  webkit: [...SCENES.filter((s) => WEBKIT.includes(s.name)).map((s) => [`webkit ${s.name}`, (browser) => playWebKit(browser, s)]), ["webkit links", playLinks], ["webkit bars", playBars], ["webkit home", visitHome]],
};
let browser;
try {
  for (let i = 0; i < 100; i++) {
    if (await fetch(base).then((r) => r.ok, () => false)) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  for (const engine of browsers) {
    const jobs = JOBS[engine].filter(([name]) => !only || only.includes(name) || only.includes(name.replace("webkit ", "")));
    if (!jobs.length) continue;
    browser = await engines[engine].launch({ ...(engine === "chromium" && { args }), ...(engine === other && { executablePath: path }) });
    for (const [name, job] of jobs) {
      const from = Date.now();
      results[name] = await job(browser);
      console.error(name, `${((Date.now() - from) / 1000).toFixed(0)} s`);
    }
    await browser.close();
  }
} finally {
  await browser?.close();
  server.kill();
}
if (option("json", null)) await writeFile(option("json"), JSON.stringify(results, null, 1));

/** What is looked at, see perf-budget.json: how to find it in the numbers of a scene, and how to write it down. The highest one of all scenes counts. */
const PLAY = ["intro", "aim", "turn", "flight", "ride", "roll", "rest"];
const most = (key) => (s) => Math.max(...PLAY.filter((p) => s[p]).map((p) => s[p][key]));
/** Over all pictures of a scene. A single phase is too short for that, the browser only looks at every few KB. */
const mean = (key) => (s) => {
  const all = PLAY.filter((p) => s[p]).map((p) => s[p]);
  return all.reduce((n, p) => n + p[key] * p.pictures, 0) / all.reduce((n, p) => n + p.pictures, 0);
};
const LIMITS = {
  calls: [most("callsMost"), "draw calls in one picture", 0],
  faces: [most("facesMost"), "triangles in one picture", 0],
  cpu: [most("cpuHalf"), "ms of the processor for one picture", 2],
  garbage: [(s) => mean("garbage")(s) / 1024, "KB of garbage for one picture", 0],
  commits: [(s) => Math.max(...["aim", "turn", "flight", "roll"].filter((p) => s[p]).map((p) => s[p].commits / s[p].pictures)), "changes by React for one picture", 2],
  textures: [(s) => s.holds?.textures, "MB of textures", 1],
  buffers: [(s) => s.holds?.buffers, "MB of models", 1],
  heap: [(s) => s.holds?.heap, "MB in the memory of the page", 1],
  programs: [(s) => s.holds?.programs, "shaders", 0],
  late: [(s) => s.late, "shaders that were made in the middle of the game", 0],
  ways: [(s) => s.ways?.length, "ways of drawing that the chip got ready in the middle of the game", 0],
  cold: [most("cold"), "lists of corners that the chip had not read for a second", 0],
  made: [most("made"), "lists of corners that got new memory while playing", 0],
  lists: [most("lists"), "lists of corners that are written over for one picture", 1],
  renewed: [(s) => most("renewed")(s) / 1024, "KB that those lists take up", 0],
  works: [(s) => Math.max(...["aim", "flight", "roll"].filter((p) => s[p]).map((p) => s[p].works)), "things that ask for the next picture on their own", 0],
  torn: [most("split"), "times a picture was torn in two by something that was sent too late", 2],
  blocked: [(s) => s.change?.longest, "ms without a sign of life when the hole changes", 0],
  leftTextures: [(s) => s.grown?.textures, "MB of textures left behind after six holes", 2],
  leftBuffers: [(s) => s.grown?.buffers, "MB of models left behind after six holes", 2],
  leftModels: [(s) => s.grown?.geometries, "models left behind after six holes", 1],
  tap: [(s) => s.tap, "ms for the longest picture after a tap on a bar", 1],
  contexts: [(s) => s.contexts, "scenes in 3D on the home page", 0],
  swiped: [(s) => s.swipe?.gap95, "ms from picture to picture while the cards are swiped, 95 of 100 are quicker", 1],
  changes: [(s) => s.swipe && s.swipe.commits / s.swipe.pictures, "changes by React for one picture while the cards are swiped", 2],
  fades: [(s) => s.swipe?.fade, "ms from the card in front to the beginning of its picture behind the page", 0],
};
/** The same for WebKit, with limits of its own under "webkit". The first two do not depend on the machine at all. */
const WEBKIT_LIMITS = {
  late: LIMITS.late,
  cold: LIMITS.cold,
  made: LIMITS.made,
  lists: LIMITS.lists,
  renewed: LIMITS.renewed,
  works: LIMITS.works,
  waits: [most("waits"), "times waited for the graphics chip while playing", 0],
  painted: [most("painted"), "screens of the page painted over one picture", 2],
  layers: [(s) => s.layers?.length, "parts of the page that got a layer of their own during a stroke", 0],
  cpu: [most("cpuHalf"), "ms of the processor for one picture", 2],
  gap: [(s) => s.shown?.even, "ms from picture to picture on a display", 1],
  tap: [(s) => s.tap, "ms for the longest picture after a tap on a bar", 1],
  contexts: LIMITS.contexts,
  swiped: LIMITS.swiped,
  changes: LIMITS.changes,
  fades: LIMITS.fades,
};
const budget = JSON.parse(await readFile(new URL("../perf-budget.json", import.meta.url), "utf8"));
let over = 0;
const check = (limits, most, scenes) => {
  for (const [key, [find, what, digits]] of Object.entries(limits)) {
    const all = scenes.map(([name, s]) => ({ name, value: find(s) })).filter((s) => Number.isFinite(s.value)).sort((a, b) => b.value - a.value);
    if (!all.length) continue;
    const [{ name, value }] = all;
    const fine = value <= most[key];
    if (!fine) over++;
    const names = !fine && scenes.find(([n]) => n === name)[1][key];
    console.log(`${fine ? "  " : "✗ "}${value.toFixed(digits).padStart(8)} of ${String(most[key]).padEnd(8)} ${what} (${name})${Array.isArray(names) ? `: ${names.join("; ")}` : ""}`);
  }
};
const inWebKit = ([name]) => name.startsWith("webkit ");
check(LIMITS, budget, Object.entries(results).filter((r) => !inWebKit(r)));
check(WEBKIT_LIMITS, budget.webkit, Object.entries(results).filter(inWebKit));
if (over && !option("no-check", false)) {
  console.error(`${over} ${over > 1 ? "limits are" : "limit is"} exceeded. Find out what has made the game slower before you think of raising ${over > 1 ? "them" : "it"}.`);
  process.exitCode = 1;
}

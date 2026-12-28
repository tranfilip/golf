/**
 * Service worker: keeps the game on the device, so that it starts at once and also without a connection.
 *
 * src/app/sw.js/route.ts writes the list of files in here when the game is built. Any change of the game changes the list,
 * so the browser finds a new worker. That one gets everything ready beside the old one and takes over at once.
 *
 * Pages come from the server, and only without a connection from here. So whoever opens the game has the newest version, even
 * while the worker is still an old one. Everything else has a name or a mark that changes with what is in it, and comes from
 * here first. The kept pages and scripts always belong to one and the same version.
 *
 * @type {{
 *   version: string,
 *   pages: string[],                 pages everybody gets
 *   build: string[],                 scripts, styles and fonts, their names change with what is in them
 *   core: string[],                  files of `files` everybody gets
 *   music: string[],                 files of `files` that come after the first course has been played
 *   files: Record<string, string>,   all files of public/ with a mark that changes with what is in them
 * }}
 */
const GAME = __GAME__;

const APPS = "golfingers-app-";
/** This version of the game. */
const APP = APPS + GAME.version;
/** Courses that have been played, pictures that have been seen and the music. They stay when the game changes. */
const SAVED = "golfingers-saved";
const AT_ONCE = 6;
/** Milliseconds that a page may take before a kept one is shown. A connection that is as good as none would hold up the start for a minute. */
const PATIENCE = 5000;

const built = new Set(GAME.build);
/** A file is kept under its name and its mark, so a changed one is never mistaken for the old one. */
const keyOf = (path) => `${path}?rev=${GAME.files[path]}`;
const courseFile = (id) => `/courses/${id}.json`;
/** In all languages, the address follows the settings of the player. */
const coursePages = (id) => [`/hra/${id}`, `/en/hra/${id}`];

async function load(url, cache) {
  const answer = await fetch(url, { cache });
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  return answer;
}

async function each(list, run) {
  const rest = [...list];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (rest.length) await run(rest.shift());
  }));
}

/** Puts a page beside the scripts it needs. One that asks for others belongs to a newer game, it would not run without a connection. */
async function keepPage(path) {
  const answer = await load(path, "no-cache");
  const asked = (await answer.clone().text()).match(/\/_next\/static\/[^"'\\?\s]+\.(?:js|css)/g) ?? [];
  const strange = asked.find((file) => !built.has(file));
  if (strange) throw new Error(`${path}: ${strange} is not a part of this version`);
  await (await caches.open(APP)).put(path, answer);
}

/** Keeps a file for all versions to come, until it changes. */
async function save(path) {
  const cache = await caches.open(SAVED);
  if (!(await cache.match(keyOf(path)))) await cache.put(keyOf(path), await load(path, "no-cache"));
}

/** Everything that a course needs to be played without a connection. */
async function keepCourse(id) {
  if (!GAME.files[courseFile(id)]) return;
  await Promise.all([save(courseFile(id)), save(`/img/${id}.webp`), ...coursePages(id).map(keepPage)]);
}

/** Courses that have been played so far. */
async function played() {
  const names = (await (await caches.open(SAVED)).keys()).map(({ url }) => new URL(url).pathname.match(/^\/courses\/(.+)\.json$/)?.[1]);
  return [...new Set(names.filter(Boolean))];
}

/** Nobody waits for this and it may go wrong: the next time the course is played with a connection, it is done again. */
const renew = async () => each(await played(), (id) => keepCourse(id).catch(() => {}));

async function install() {
  const cache = await caches.open(APP);
  await each([...GAME.build, ...GAME.core.map(keyOf)], async (key) => {
    // The version before this one has most of the files already.
    await cache.put(key, (await caches.match(key)) ?? (await load(key, "default")));
  });
  await each(GAME.pages, keepPage);
  await renew();
  // Only now that everything is there. If anything has gone wrong, the version before this one stays.
  void self.skipWaiting();
}

/** Takes away what no version needs any more. */
async function tidy() {
  // A page that still runs the version before this one has loaded all of its scripts before the first stroke.
  for (const name of await caches.keys()) if (name.startsWith(APPS) && name !== APP) await caches.delete(name);
  const cache = await caches.open(SAVED);
  for (const request of await cache.keys()) {
    const url = new URL(request.url);
    const path = url.searchParams.get("url") ?? url.pathname;
    if (url.searchParams.get("rev") === GAME.files[path]) continue;
    // An older course is better than none.
    if (path.startsWith("/courses/") && GAME.files[path] && !(await cache.match(keyOf(path)))) continue;
    await cache.delete(request);
  }
}

self.addEventListener("install", (e) => e.waitUntil(install()));
self.addEventListener("activate", (e) => e.waitUntil(tidy().then(() => self.clients.claim())));

self.addEventListener("message", (e) => {
  const { type, course } = e.data ?? {};
  if (type !== "keep") return;
  e.waitUntil((async () => {
    await keepCourse(course).catch(() => {});
    // The music would come anyway, one piece after the other. Whoever saves data gets only what is really heard.
    if (!self.navigator.connection?.saveData) for (const path of GAME.music) await save(path).catch(() => {});
  })());
});

/** Keeps a copy of an answer. A full disk is no reason to fail. */
const copy = (e, key, answer) => {
  if (!answer.ok) return;
  const mine = answer.clone();
  e.waitUntil(caches.open(SAVED).then((cache) => cache.put(key, mine)).catch(() => {}));
};

async function page(e, path) {
  // Not even the browser may answer with a page that it has kept itself.
  const asked = fetch(e.request, { cache: "no-cache" });
  let timer;
  const slow = new Promise((done) => (timer = setTimeout(done, PATIENCE)));
  const answer = await Promise.race([asked, slow]).catch(() => null);
  clearTimeout(timer);
  if (answer && answer.status < 500) return answer;
  const known = await (await caches.open(APP)).match(path);
  if (known) return known;
  return asked.catch(() => Response.redirect("/offline", 302));
}

async function script(e, path) {
  const answer = (await caches.match(path)) ?? (await fetch(e.request));
  if (e.request.destination !== "worker") return answer;
  // What a worker has to do stands in its address behind the name of the script. A kept answer brings the bare address with
  // it, one without any leaves the worker the address it was asked for with.
  return new Response(answer.body, { status: answer.status, headers: answer.headers });
}

async function file(e, path) {
  const known = await caches.match(keyOf(path));
  if (known) return known;
  try {
    const answer = await fetch(e.request);
    if (GAME.music.includes(path) || path.startsWith("/img/home/")) copy(e, keyOf(path), answer);
    return answer;
  } catch (error) {
    // The same course as it was some versions ago.
    const old = await (await caches.open(SAVED)).match(path, { ignoreSearch: true });
    if (old) return old;
    throw error;
  }
}

/** Pictures on the cards, which the server makes in several sizes. */
async function picture(e, url) {
  const path = url.searchParams.get("url") ?? "";
  if (!GAME.files[path]) return fetch(e.request);
  const key = `${url.pathname}${url.search}&rev=${GAME.files[path]}`;
  const known = await caches.match(key);
  if (known) return known;
  try {
    const answer = await fetch(e.request);
    copy(e, key, answer);
    return answer;
  } catch (error) {
    const whole = await caches.match(keyOf(path));
    if (whole) return whole;
    throw error;
  }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (e.request.mode === "navigate") e.respondWith(page(e, path.replace(/(.)\/$/, "$1")));
  else if (path.startsWith("/_next/static/")) e.respondWith(script(e, path));
  else if (path === "/_next/image") e.respondWith(picture(e, url));
  else if (GAME.files[path]) e.respondWith(file(e, path));
});

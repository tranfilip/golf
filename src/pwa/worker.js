/**
 * Service worker: keeps the game on the device, so that it starts at once and also without a connection.
 *
 * src/app/sw.js/route.ts writes the list of files in here when the game is built. Any change of the game changes the list,
 * so the browser finds a new worker. That one gets everything ready beside the old one and takes over at once.
 *
 * Pages come from the server, and only without a connection from here. So whoever opens the game has the newest version, even
 * while the worker is still an old one. Everything else has a name that changes with what is in it, see src/lib/files.ts, and comes
 * from here first. A file that this worker does not know by its full name is none of its business, the browser gets it. The kept pages and scripts always belong to one and the same version.
 *
 * @type {{
 *   version: string,
 *   pages: string[],                 pages everybody gets
 *   build: string[],                 scripts, styles and fonts, their names change with what is in them
 *   core: string[],                  files of `files` everybody gets
 *   music: string[],                 files of `files` that come after the first course has been played
 *   files: string[],                 courses, pictures, sounds and music of this version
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
const files = new Set(GAME.files);
/** The name of a file without the mark of what is in it, the same as in src/lib/files.ts. */
const plainOf = (path) => path.replace(/\.[0-9a-f]{8}(\.\w+)$/, "$1");
/** The names in this version. */
const names = new Map(GAME.files.map((path) => [plainOf(path), path]));
const courseFile = (id) => names.get(`/courses/${id}.json`);
/** The picture on its card, see CARD in src/lib/pictures.ts. Every screen takes one of both. */
const cardFiles = (id) => [`/img/${id}-small.webp`, `/img/${id}.webp`].map((path) => names.get(path)).filter(Boolean);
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
  if (!(await cache.match(path))) await cache.put(path, await load(path, "default"));
}

/** Everything that a course needs to be played without a connection. */
async function keepCourse(id) {
  if (!courseFile(id)) return;
  await Promise.all([save(courseFile(id)), ...cardFiles(id).map(save), ...coursePages(id).map(keepPage)]);
}

/** Courses that have been played so far. */
async function played() {
  const ids = (await (await caches.open(SAVED)).keys()).map(({ url }) => plainOf(new URL(url).pathname).match(/^\/courses\/(.+)\.json$/)?.[1]);
  return [...new Set(ids.filter(Boolean))];
}

/** Nobody waits for this and it may go wrong: the next time the course is played with a connection, it is done again. */
const renew = async () => each(await played(), (id) => keepCourse(id).catch(() => {}));

async function install() {
  const cache = await caches.open(APP);
  await each([...GAME.build, ...GAME.core], async (path) => {
    // The version before this one has most of the files already.
    await cache.put(path, (await caches.match(path)) ?? (await load(path, "default")));
  });
  await each(GAME.pages, keepPage);
  await renew();
  // Only now that everything is there. If anything has gone wrong, the version before this one stays.
  void self.skipWaiting();
}

/** Takes away what no version needs any more, above all the pictures and sounds of the versions before. */
async function tidy() {
  // A page that still runs the version before this one has loaded all of its scripts before the first stroke.
  for (const name of await caches.keys()) if (name.startsWith(APPS) && name !== APP) await caches.delete(name);
  const cache = await caches.open(SAVED);
  for (const request of await cache.keys()) {
    const { pathname: path, searchParams } = new URL(request.url);
    // Up to December 2026 the mark stood behind the name, as ?rev=. What was kept like that may be older than its mark says.
    if (files.has(path) && !searchParams.has("rev")) continue;
    // An older course is better than none. Nobody gets it as long as there is a connection.
    const now = names.get(plainOf(path));
    if (path.startsWith("/courses/") && now && !(await cache.match(now))) continue;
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
  const known = await caches.match(path);
  if (known) return known;
  try {
    const answer = await fetch(e.request);
    if (GAME.music.includes(path) || path.startsWith("/img/")) copy(e, path, answer);
    return answer;
  } catch (error) {
    // The same course as it was some versions ago.
    const cache = await caches.open(SAVED);
    const old = path.startsWith("/courses/") && (await cache.keys()).find(({ url }) => plainOf(new URL(url).pathname) === plainOf(path));
    const course = old && (await cache.match(old));
    if (course) return course;
    throw error;
  }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (e.request.mode === "navigate") e.respondWith(page(e, path.replace(/(.)\/$/, "$1")));
  else if (path.startsWith("/_next/static/")) e.respondWith(script(e, path));
  else if (files.has(path)) e.respondWith(file(e, path));
});

/** The game as an installed application: its pictures and the service worker, which runs here with a pretended network. */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";
import manifest from "../src/app/manifest.ts";
import { fileUrl, withMark } from "../src/lib/files.ts";
import FILES from "../src/lib/files.json" with { type: "json" };
import { stampedFiles, type Game } from "../src/pwa/build.ts";
import { APPLE, iconUrl } from "../src/pwa/icons.ts";
import { SPLASHES } from "../src/pwa/splash.ts";

const file = (path: string) => new URL(`../public${path}`, import.meta.url);
/** Width and height of a png are written in its first bytes. */
const sizeOf = (path: string) => {
  const data = readFileSync(file(path));
  expect(data.subarray(1, 4).toString(), path).toBe("PNG");
  return `${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`;
};

describe("pictures of the installed game", () => {
  it("have the sizes the manifest promises", () => {
    const { icons = [], display, orientation, name, short_name } = manifest();
    expect({ display, orientation, name, short_name }).toEqual({ display: "standalone", orientation: "any", name: "Golfingers", short_name: "Golfingers" });
    for (const { src, sizes, type } of icons) {
      if (type === "image/png") expect(sizeOf(src), src).toBe(sizes);
      else expect(existsSync(file(src)), src).toBe(true);
    }
    for (const purpose of ["any", "maskable"]) for (const size of ["192x192", "512x512"])
      expect(icons.some((i) => i.purpose === purpose && i.sizes === size), `${purpose} ${size}`).toBe(true);
  });
  it("are there for the home screen and the start on iOS", () => {
    for (const size of APPLE) expect(sizeOf(iconUrl("apple", size))).toBe(`${size}x${size}`);
    for (const { url, width, height } of SPLASHES) expect(sizeOf(url)).toBe(`${width}x${height}`);
    expect(new Set(SPLASHES.map((s) => s.media)).size).toBe(SPLASHES.length);
  });
});

const HOST = "https://game.test";
const code = readFileSync(new URL("../src/pwa/worker.js", import.meta.url), "utf8");
const full = (key: string | { url: string }) => new URL(typeof key === "string" ? key : key.url, HOST).href;

/** An answer from the network knows its address, and so does every copy of it. */
const named = (answer: Response, url: string) => Object.defineProperty(answer, "url", { value: url.split("#")[0] });

/** The part of the caches in a browser that the worker uses. */
class Store {
  readonly all = new Map<string, Response>();
  async match(key: string | { url: string }, { ignoreSearch = false } = {}) {
    const want = full(key);
    const hit = ignoreSearch ? [...this.all.keys()].find((k) => k.split("?")[0] === want.split("?")[0]) : want;
    const answer = hit && this.all.get(hit);
    return answer ? named(answer.clone(), answer.url) : undefined;
  }
  async put(key: string | { url: string }, answer: Response) { this.all.set(full(key), answer); }
  async delete(key: string | { url: string }) { return this.all.delete(full(key)); }
  async keys() { return [...this.all.keys()].map((url) => ({ url })); }
}

/** One device: its caches stay while versions of the game come and go. */
class Device {
  readonly stores = new Map<string, Store>();
  /** What the server has. A path that is missing answers with 404. */
  server: Record<string, string> = {};
  online = true;
  /** The server takes for ever, or has trouble of its own. */
  stuck = false;
  broken = false;
  skipped = 0;
  asked: string[] = [];

  readonly fetch = async (what: string | { url: string }) => {
    if (!this.online) throw new TypeError("Failed to fetch");
    if (this.stuck) return new Promise<Response>(() => {});
    if (this.broken) return new Response("", { status: 503 });
    const { pathname, search } = new URL(full(what));
    this.asked.push(pathname + search);
    const body = this.server[pathname];
    return named(new Response(body ?? "", { status: body === undefined ? 404 : 200 }), full(what));
  };
  private readonly caches = {
    open: async (name: string) => this.stores.get(name) ?? this.stores.set(name, new Store()).get(name)!,
    keys: async () => [...this.stores.keys()],
    delete: async (name: string) => this.stores.delete(name),
    match: async (key: string) => {
      for (const store of this.stores.values()) {
        const hit = await store.match(key);
        if (hit) return hit;
      }
    },
  };

  /** The worker of this version, as the build would write it. */
  run(game: Game) {
    const heard: Record<string, (e: object) => void> = {};
    const self = {
      location: { origin: HOST }, navigator: {},
      clients: { claim: async () => {} },
      addEventListener: (type: string, f: (e: object) => void) => void (heard[type] = f),
      skipWaiting: async () => void this.skipped++,
    };
    // The one of Node wants whole addresses.
    class Answer extends Response {
      static override redirect(to: string | URL, status?: number) { return new Response(null, { status, headers: { location: String(to) } }); }
    }
    vm.runInNewContext(code.replace("__GAME__", () => JSON.stringify(game)), { self, caches: this.caches, fetch: this.fetch, URL, Response: Answer, setTimeout: (f: () => void) => setTimeout(f), clearTimeout });
    const send = async (type: string, e: object = {}) => {
      const jobs: Promise<unknown>[] = [];
      let answer: Promise<Response> | undefined;
      heard[type]({ ...e, waitUntil: (p: Promise<unknown>) => void jobs.push(p), respondWith: (p: Promise<Response>) => void (answer = p) });
      const got = await answer;
      await Promise.all(jobs);
      return got;
    };
    return {
      install: () => send("install"),
      activate: () => send("activate"),
      play: (course: string) => send("message", { data: { type: "keep", course } }),
      get: (path: string, mode = "cors", destination = "") => send("fetch", { request: { url: HOST + path, method: "GET", mode, destination } }),
    };
  }
}

/** What is in a file stands in its name. */
const [A, B] = ["aaaaaaaa", "bbbbbbbb"];
const a = (path: string) => withMark(path, A);
const b = (path: string) => withMark(path, B);

/** Two courses, one piece of music. `n` changes with every version, `marks` are files that are different in it. */
const version = (n: number, marks: Record<string, string> = {}): Game => ({
  version: `v${n}`, pages: ["/", "/en", "/offline"], build: ["/_next/static/chunks/same.js", `/_next/static/chunks/app${n}.js`],
  core: [a("/sounds/birds.mp3")], music: [a("/music/theme.mp3")],
  files: ["/courses/one.json", "/courses/two.json", "/img/one.webp", "/img/one-small.webp", "/img/two.webp", "/sounds/birds.mp3", "/music/theme.mp3"].map((path) => withMark(path, marks[path] ?? A)),
});
const site = (n: number, more: Record<string, string> = {}): Record<string, string> => ({
  ...Object.fromEntries(["/", "/en", "/offline", "/hra/one", "/hra/two", "/en/hra/one", "/en/hra/two"].map((path) => [path, `${path} ${n} <script src="/_next/static/chunks/app${n}.js"></script>`])),
  "/_next/static/chunks/same.js": "same", [`/_next/static/chunks/app${n}.js`]: `app ${n}`,
  [a("/courses/one.json")]: "course one", [a("/courses/two.json")]: "course two", [a("/img/one.webp")]: "picture one", [a("/img/one-small.webp")]: "small picture one", [a("/img/two.webp")]: "picture two",
  [a("/sounds/birds.mp3")]: "birds", [a("/music/theme.mp3")]: "theme", ...more,
});

describe("the service worker", () => {
  let device: Device;
  beforeEach(() => {
    device = new Device();
    device.server = site(1);
  });
  const text = async (answer: Response | undefined) => (answer ? answer.text() : null);

  it("starts the game and a played course without a connection", async () => {
    const sw = device.run(version(1));
    await sw.install();
    await sw.activate();
    await sw.play("one");
    device.online = false;
    expect(await text(await sw.get("/", "navigate"))).toContain("/ 1");
    expect(await text(await sw.get("/hra/one", "navigate"))).toContain("/hra/one 1");
    expect(await text(await sw.get("/en/hra/one", "navigate"))).toContain("/en/hra/one 1");
    expect(await text(await sw.get(a("/courses/one.json")))).toBe("course one");
    expect(await text(await sw.get("/_next/static/chunks/app1.js"))).toBe("app 1");
    expect(await text(await sw.get(a("/sounds/birds.mp3")))).toBe("birds");
    expect(await text(await sw.get(a("/music/theme.mp3")))).toBe("theme");
    // The picture on its card, whichever size the screen asks for.
    expect(await text(await sw.get(a("/img/one.webp")))).toBe("picture one");
    expect(await text(await sw.get(a("/img/one-small.webp")))).toBe("small picture one");
  });

  it("says so where a course has not been played yet", async () => {
    const sw = device.run(version(1));
    await sw.install();
    device.online = false;
    const answer = await sw.get("/hra/two", "navigate");
    expect([answer!.status, answer!.headers.get("location")]).toEqual([302, "/offline"]);
    await expect(sw.get(a("/courses/two.json"))).rejects.toThrow();
  });

  it("shows the newest page as long as there is a connection, even before the new worker is there", async () => {
    const sw = device.run(version(1));
    await sw.install();
    await sw.play("one");
    device.server = site(2);
    for (const path of ["/", "/hra/one"]) expect(await text(await sw.get(path, "navigate"))).toContain(`${path} 2`);
    expect(await text(await sw.get("/_next/static/chunks/app2.js"))).toBe("app 2");
    // What is kept still belongs together.
    device.online = false;
    expect(await text(await sw.get("/", "navigate"))).toContain("/ 1");
    expect(await text(await sw.get("/_next/static/chunks/app1.js"))).toBe("app 1");
  });

  it("shows the kept page where the server does not answer or cannot", async () => {
    const sw = device.run(version(1));
    await sw.install();
    device.stuck = true;
    expect(await text(await sw.get("/", "navigate"))).toContain("/ 1");
    device.stuck = false;
    device.broken = true;
    expect(await text(await sw.get("/", "navigate"))).toContain("/ 1");
    expect((await sw.get("/hra/two", "navigate"))!.status).toBe(503);
  });

  it("takes over at once, but only when it has everything", async () => {
    device.server = { ...site(1), "/": site(2)["/"] };
    await expect(device.run(version(1)).install()).rejects.toThrow();
    expect(device.skipped).toBe(0);
    device.server = site(1);
    await device.run(version(1)).install();
    expect(device.skipped).toBe(1);
  });

  it("asks the server for no file the second time", async () => {
    const sw = device.run(version(1));
    await sw.install();
    await sw.play("one");
    await sw.get(a("/img/two.webp"));
    device.asked = [];
    for (const path of ["/_next/static/chunks/same.js", ...["/courses/one.json", "/sounds/birds.mp3", "/music/theme.mp3", "/img/one.webp", "/img/two.webp"].map(a)]) await sw.get(path);
    expect(device.asked).toEqual([]);
  });

  it("keeps the pictures behind the home page that have been seen", async () => {
    const path = a("/img/home/one-tall.webp");
    const game = version(1);
    game.files.push(path);
    device.server[path] = "large picture one";
    const sw = device.run(game);
    await sw.install();
    expect(device.asked).not.toContain(path);
    await sw.get(path);
    device.online = false;
    expect(await text(await sw.get(path))).toBe("large picture one");
  });

  it("leaves a web worker the address with its orders", async () => {
    const sw = device.run(version(1));
    await sw.install();
    const path = "/_next/static/chunks/same.js";
    expect((await sw.get(path, "same-origin", "script"))!.url).toBe(HOST + path);
    const answer = await sw.get(`${path}#params=abc`, "same-origin", "worker");
    expect(answer!.url).toBe("");
    expect(await text(answer)).toBe("same");
  });

  it("leaves everything else to the browser", async () => {
    const sw = device.run(version(1));
    await sw.install();
    expect(await sw.get("/sw.js")).toBe(undefined);
    expect(await sw.get("/version.json")).toBe(undefined);
    expect(await sw.get("/manifest.webmanifest")).toBe(undefined);
  });

  it("keeps the old version whole until the new one takes over", async () => {
    const old = device.run(version(1));
    await old.install();
    await old.activate();
    await old.play("one");
    device.server = site(2, { [b("/courses/one.json")]: "better course one" });
    device.asked = [];
    const now = device.run(version(2, { "/courses/one.json": B }));
    await now.install();
    expect(device.asked, "only what has changed is loaded").not.toContain("/_next/static/chunks/same.js");
    expect(await text(await old.get("/_next/static/chunks/app1.js"))).toBe("app 1");
    expect(await text(await old.get(a("/courses/one.json")))).toBe("course one");

    await now.activate();
    device.online = false;
    expect(await text(await now.get("/", "navigate"))).toContain("/ 2");
    expect(await text(await now.get("/hra/one", "navigate"))).toContain("/hra/one 2");
    expect(await text(await now.get(b("/courses/one.json")))).toBe("better course one");
    expect([...device.stores.keys()].sort()).toEqual(["golfingers-app-v2", "golfingers-saved"]);
    const names = [...device.stores.get("golfingers-saved")!.all.keys()];
    expect(names.filter((n) => n.includes("/one."))).toEqual([HOST + a("/img/one.webp"), HOST + b("/courses/one.json")]);
  });

  it("never mixes two versions while the server changes from one to the other", async () => {
    device.server = { ...site(1), "/": site(2)["/"] };
    await expect(device.run(version(1)).install()).rejects.toThrow("not a part of this version");
  });

  it("still plays an older course when the new one could not be loaded", async () => {
    const old = device.run(version(1));
    await old.install();
    await old.play("one");
    device.server = site(2);
    delete device.server[a("/courses/one.json")];
    const now = device.run(version(2, { "/courses/one.json": B }));
    await now.install();
    await now.activate();
    device.online = false;
    expect(await text(await now.get(b("/courses/one.json")))).toBe("course one");
  });

  it("goes on when a course cannot be kept", async () => {
    const sw = device.run(version(1));
    await sw.install();
    device.online = false;
    await expect(sw.play("one")).resolves.toBe(undefined);
    await expect(sw.play("nowhere")).resolves.toBe(undefined);
  });

  it("leaves new pictures to the browser while the old worker is still there, and takes the old ones away afterwards", async () => {
    const [picture, more] = ["/img/two.webp", { [b("/img/two.webp")]: "new picture two" }];
    const old = device.run(version(1));
    await old.install();
    await old.activate();
    await old.get(a(picture));
    device.server = site(2, more);
    // The page is new already and asks for the new name. The old worker does not know it and must not have an answer.
    expect(await old.get(b(picture))).toBe(undefined);
    const now = device.run(version(2, { [picture]: B }));
    await now.install();
    await now.activate();
    expect(await text(await now.get(b(picture)))).toBe("new picture two");
    const kept = [...device.stores.get("golfingers-saved")!.all.keys()];
    expect(kept).toContain(HOST + b(picture));
    expect(kept).not.toContain(HOST + a(picture));
  });

  it("throws away what older versions have kept with ?rev=, but not a course that is still to come", async () => {
    const saved = new Store();
    device.stores.set("golfingers-saved", saved);
    device.stores.set("golfingers-app-v0", new Store());
    for (const path of ["/img/one.webp", "/img/home/one-tall.webp", "/music/theme.mp3", "/courses/one.json", "/courses/two.json"]) await saved.put(`${path}?rev=0123456789ab`, new Response(`old ${path}`));
    delete device.server[a("/courses/two.json")];
    const sw = device.run(version(1));
    await sw.install();
    await sw.activate();
    expect([...device.stores.keys()].sort()).toEqual(["golfingers-app-v1", "golfingers-saved"]);
    // The course that has been played comes anew with the picture on its card.
    expect([...saved.all.keys()].filter((key) => key.includes("rev="))).toEqual([`${HOST}/courses/two.json?rev=0123456789ab`]);
    expect(await text(await sw.get(a("/img/one.webp")))).toBe("picture one");
    device.online = false;
    expect(await text(await sw.get(a("/courses/one.json")))).toBe("course one");
    expect(await text(await sw.get(a("/courses/two.json")))).toBe("old /courses/two.json");
  });
});

describe("the names of the files", () => {
  it("hold a mark of what is in them, npm run stamp puts it there", async () => {
    // Throws when a name does not fit.
    expect((await stampedFiles(fileURLToPath(new URL("..", import.meta.url)))).sort()).toEqual(Object.keys(FILES).map(fileUrl).sort());
  });
});

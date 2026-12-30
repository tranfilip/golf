/** Mistakes that go to Sentry: nothing personal in them, nothing during a hole, nothing at all without a DSN. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clean, scrub } from "../src/lib/report/clean.ts";
import { usableDsn } from "../src/lib/report/dsn.ts";

const sent: { message: string; hole: boolean }[][] = [];
vi.mock("../src/lib/report/send.ts", () => ({ send: async (all: never) => void sent.push(all), sendTimes: async () => {} }));
vi.mock("@/lib/quiet", () => ({ quiet: async () => {} }));

const disk = new Map<string, string>();
const heard = new Map<string, (e: unknown) => void>();
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  sent.length = 0;
  disk.clear();
  heard.clear();
  const localStorage = { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) };
  const addEventListener = (name: string, run: (e: unknown) => void) => void heard.set(name, run);
  vi.stubGlobal("window", { localStorage, addEventListener });
  vi.stubGlobal("document", { addEventListener, hidden: false, readyState: "complete" });
  vi.stubGlobal("location", { pathname: "/hra/usti", origin: "https://golfingers.app", search: "" });
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
async function start(dsn = "https://key@o1.ingest.de.sentry.io/2") {
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", dsn);
  const { gate } = await import("@/lib/account/gate");
  const trap = await import("@/lib/report/trap");
  trap.setTrap();
  return { gate, ...trap };
}
const later = () => vi.advanceTimersByTimeAsync(5000);

describe("mistakes", () => {
  it("wait until the ball is in the hole", async () => {
    const { gate, report } = await start();
    gate.lock();
    report(new Error("a"));
    report(new Error("a"));
    expect(vi.getTimerCount()).toBe(0);
    await later();
    expect(sent).toEqual([]);
    gate.unlock();
    await later();
    expect(sent.map((all) => all.map((s) => [s.message, s.hole]))).toEqual([[["a", true]]]);
    for (let i = 0; i < 20; i++) report(new Error(`b${i}`));
    await later();
    expect(sent[1]).toHaveLength(4);
  });

  it("are sent the next time when the page is closed before", async () => {
    const one = await start();
    one.gate.lock();
    heard.get("error")!({ error: new Error("last words") });
    heard.get("pagehide")!({});
    expect(disk.size).toBe(1);
    vi.resetModules();
    await start();
    await later();
    expect(sent.map((all) => all.map((s) => s.message))).toEqual([["last words"]]);
    expect(disk.size).toBe(0);
  });

  it("can be made on purpose with an address", async () => {
    vi.stubGlobal("location", { pathname: "/", origin: "https://golfingers.app", search: "?sentry-test" });
    await start();
    await later();
    expect(sent.map((all) => all.map((s) => s.message))).toEqual([["Golfingers Sentry test"]]);
  });

  it("leave out what the game cannot help", async () => {
    const { report } = await start();
    for (const e of [new TypeError("Failed to fetch"), "Script error.", Object.assign(new Error("x"), { stack: "at chrome-extension://abc/a.js" })]) report(e);
    await later();
    expect(sent).toEqual([]);
  });

  it("are nobody's business without a DSN", async () => {
    const { report, gate } = await start("");
    report(new Error("a"));
    await later();
    expect([sent.length, heard.size, gate.opened]).toEqual([0, 0, null]);
  });

  it("need a real DSN, and the log of the build says when it is none", () => {
    const good = "https://0a1b2c@o45.ingest.de.sentry.io/678";
    const said: string[] = [];
    const read = (v?: string) => usableDsn(v, (what) => said.push(what));
    expect([read(good), read(` ${good}\n`), read(), read("")]).toEqual([good, good, "", ""]);
    expect(said).toEqual([]);
    expect([read("DSN"), read(`"${good}"`), read("sntrys_secret")]).toEqual(["", "", ""]);
    expect(said).toHaveLength(3);
    expect(said.join()).not.toContain("secret");
    expect(read(good.replace(".de.", ".us."))).toContain(".us.");
    expect(said[3]).toContain("EU");
  });

  it("carry nothing personal", () => {
    expect(clean("GET https://x.supabase.co/rest/v1/profiles?id=eq.1&a=b failed for anna.b+c@example.com, eyJhbGci.eyJzdWIi.abc-_ Why? No")).toBe(
      "GET https://x.supabase.co/rest/v1/profiles failed for [e-mail], [key] Why? No");
    const event = scrub({
      type: undefined, exception: { values: [{ value: "for anna@example.com" }] }, user: { id: "abc", email: "anna@example.com", ip_address: "1.2.3.4" }, server_name: "host", extra: { a: 1 }, breadcrumbs: [{}],
      request: { url: "https://golfingers.app/?token_hash=1#x", method: "GET", cookies: { a: "b" }, query_string: "a=b", headers: { cookie: "a", "User-Agent": "Safari", "x-forwarded-for": "1.2.3.4" } },
    });
    expect(event).toEqual({
      type: undefined, exception: { values: [{ value: "for [e-mail]" }] }, user: { id: "abc" }, request: { url: "https://golfingers.app/", method: "GET", headers: { "User-Agent": "Safari" } },
    });
  });
});

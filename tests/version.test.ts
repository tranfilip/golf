/** An open game that moves on to a newer version, with a pretended server and page. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let there = "one";
let online = true;
let reload: ReturnType<typeof vi.fn>;
let game: typeof import("../src/lib/version.ts");
const yes = () => true;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_VERSION", "one");
  vi.resetModules();
  [there, online, reload] = ["one", true, vi.fn()];
  const kept = new Map<string, string>();
  vi.stubGlobal("location", { reload });
  vi.stubGlobal("window", { sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
  vi.stubGlobal("fetch", async () => {
    if (!online) throw new TypeError("Failed to fetch");
    return Response.json({ version: there });
  });
  game = await import("../src/lib/version.ts");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const take = async (still = yes) => {
  const done = game.takeNew(still);
  await vi.runAllTimersAsync();
  await done;
};

describe("a newer version", () => {
  it("is taken once it is on the server", async () => {
    await game.lookForNew();
    await take();
    expect([game.isStale(), reload.mock.calls.length]).toEqual([false, 0]);
    there = "two";
    await game.lookForNew();
    expect([game.isStale(), game.versionOnServer()]).toEqual([true, "two"]);
    await take();
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("waits when somebody has begun to play in the meantime", async () => {
    there = "two";
    await game.lookForNew();
    await take(() => false);
    expect(reload).not.toHaveBeenCalled();
    await take();
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("is not tried over and over again when the old page comes back", async () => {
    there = "two";
    await game.lookForNew();
    await take();
    await take();
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(11 * 60_000);
    await take();
    expect(reload).toHaveBeenCalledTimes(2);
  });
  it("is left alone when the connection has gone since", async () => {
    there = "two";
    await game.lookForNew();
    online = false;
    vi.advanceTimersByTime(60_000);
    await take();
    expect(reload).not.toHaveBeenCalled();
  });
});

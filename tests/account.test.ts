/** Accounts: what wins when a device and the account differ, whose things are on a device, and that nothing is sent during a hole. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readBack } from "../src/lib/account/back.ts";
import { gate } from "../src/lib/account/gate.ts";
import { adopt, disown, markSent, readKept, saveOwner, writeKept } from "../src/lib/account/kept.ts";
import { merge, type Kept, type OnDevice } from "../src/lib/account/merge.ts";
import { firstName, nicknameKey, nicknameTrouble, proposeNickname } from "../src/lib/account/nickname.ts";
import { CLASSIC } from "../src/game/outfit.ts";
import { newRound } from "../src/game/rules.ts";
import { clearRound, loadBest, loadHistory, loadOutfit, loadRound, loadSettings, recordBest, recordRound, saveOutfit, saveAway, saveRound, saveSettings, takeAway, type Finished } from "../src/lib/storage.ts";

const disk = new Map<string, string>();
const localStorage = {
  getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k),
  key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; },
};
beforeEach(() => {
  disk.clear();
  vi.stubGlobal("window", { localStorage });
  vi.stubGlobal("navigator", { language: "cs", userAgent: "" });
});

const ANNA = { id: "anna", email: "anna@example.com" };
const BEN = { id: "ben", email: "ben@example.com" };
const NOW = 1_800_000_000_000;
const nothing: Kept = { best: {}, rounds: {}, belongings: {} };
const device = (part: Partial<OnDevice> = {}): OnDevice => ({ ...nothing, history: [], awards: {}, ...part });
const round = (holes: number, strokes = 1) => ({ v: 1, courseId: "a", scores: Array(holes).fill(4), strokes, ball: null });
const best = (strokes: number) => ({ strokes, date: "2026-12-01" });

describe("a device and the account", () => {
  it("keep the better score of both", () => {
    const { kept, missing, changed } = merge(device({ best: { a: best(70), b: best(80), c: best(36) } }), { ...nothing, best: { a: best(75), b: best(72), d: best(40) } }, true, NOW);
    expect(kept.best).toEqual({ a: best(70), b: best(72), c: best(36), d: best(40) });
    expect(missing.best).toEqual({ a: best(70), c: best(36) });
    expect(changed).toBe(true);
  });

  it("have nothing to do when they are the same", () => {
    const same: Kept = { best: { a: best(70) }, rounds: { a: { value: round(3), at: 5 }, b: { value: null, at: 6 } }, belongings: { outfit: { value: { body: "man" }, at: 7 } } };
    const { missing, changed } = merge(device(same), structuredClone(same), false, NOW);
    expect(missing).toEqual(device());
    expect(changed).toBe(false);
  });

  it("go on with the round that was played last, also when that one is over", () => {
    const own = { a: { value: round(3), at: 10 }, b: { value: round(3), at: 10 }, c: { value: round(3), at: 10 }, d: { value: null, at: 30 } };
    const theirs = { a: { value: round(5), at: 20 }, b: { value: round(2), at: 5 }, c: { value: null, at: 20 }, d: { value: round(5), at: 20 }, e: { value: round(1), at: 1 }, f: { value: null, at: 1 } };
    const { kept, missing } = merge(device({ rounds: own }), { ...nothing, rounds: theirs }, false, NOW);
    expect(kept.rounds).toEqual({ a: theirs.a, b: own.b, c: theirs.c, d: own.d, e: theirs.e });
    expect(missing.rounds).toEqual({ b: own.b, d: own.d });
  });

  it("lose no round when they meet for the first time", () => {
    // From before there were accounts, without a time.
    const own = { a: { value: round(9), at: 0 }, b: { value: round(2), at: 0 }, c: { value: round(4), at: 0 }, d: { value: round(4), at: 10 } };
    const theirs = { a: { value: round(3), at: 20 }, b: { value: round(6), at: 20 }, c: { value: null, at: 20 }, d: { value: null, at: 20 } };
    const { kept, missing } = merge(device({ rounds: own }), { ...nothing, rounds: theirs }, true, NOW);
    expect(kept.rounds).toEqual({ a: { ...own.a, at: NOW }, b: theirs.b, c: { ...own.c, at: NOW }, d: { ...own.d, at: NOW } });
    expect(Object.keys(missing.rounds)).toEqual(["a", "c", "d"]);
  });

  it("take the newer clothes and settings, but every device keeps its own graphics", () => {
    const own = device({ belongings: { outfit: { value: { body: "woman" }, at: 0 }, settings: { value: { lang: "cs", quality: "low" }, at: 10 } } });
    const { kept, missing } = merge(own, { ...nothing, belongings: { outfit: { value: { body: "man" }, at: 5 }, settings: { value: { lang: "en" }, at: 20 } } }, true, NOW);
    expect(kept.belongings).toEqual({ outfit: { value: { body: "man" }, at: 5 }, settings: { value: { lang: "en", quality: "low" }, at: 20 } });
    expect(missing.belongings).toEqual({});
    expect(merge(own, nothing, true, NOW).missing.belongings.settings).toEqual({ value: { lang: "cs" }, at: 10 });
  });

  it("send every finished round once", () => {
    const r = (id: string, sent?: true): Finished => ({ id, courseId: "a", scores: [4], pars: [4], at: 1, ...(sent && { sent }) });
    expect(merge(device({ history: [r("x", true), r("y")] }), nothing, false, NOW).missing.history).toEqual([r("y")]);
  });

  it("have all finished rounds together, each of them once", () => {
    const r = (id: string, at: number, sent?: true): Finished => ({ id, courseId: "a", scores: [4], pars: [4], at, ...(sent && { sent }) });
    const own = device({ history: [r("x", 1), r("y", 4)] });
    const { kept, missing, changed } = merge(own, { ...nothing, history: [r("z", 2, true), r("x", 1, true)] }, true, NOW);
    expect(kept.history).toEqual([r("x", 1, true), r("z", 2, true), r("y", 4)]);
    expect(missing.history).toEqual([r("y", 4)]);
    expect(changed).toBe(true);
    // A database that cannot give them yet takes nothing away.
    expect(merge(own, nothing, false, NOW).kept.history).toBe(own.history);
  });

  it("put their achievements together, and the first day counts", () => {
    const own = device({ awards: { par: { at: 5 }, birdie: { at: 9 }, ace: { at: 3, sent: true }, eagle: { at: 1 } } });
    const { kept, missing } = merge(own, { ...nothing, awards: { par: { at: 7, sent: true }, birdie: { at: 2, sent: true }, ace: { at: 3, sent: true }, round: { at: 4, sent: true } } }, true, NOW);
    expect(kept.awards).toEqual({ par: { at: 5 }, birdie: { at: 2, sent: true }, ace: { at: 3, sent: true }, eagle: { at: 1 }, round: { at: 4, sent: true } });
    expect(missing.awards).toEqual({ par: { at: 5 }, eagle: { at: 1 } });
    expect(merge(device({ awards: kept.awards }), { ...nothing, awards: { ace: { at: 3, sent: true } } }, false, NOW).changed).toBe(false);
  });
});

describe("what is on the device", () => {
  const play = () => {
    saveRound({ ...newRound("a"), strokes: 2 });
    recordBest("b", 71);
    recordRound("b", [4, 5], [4, 4]);
    saveOutfit({ ...CLASSIC, body: "woman" });
    saveSettings({ ...loadSettings(), units: "yd", quality: "low" });
  };

  it("carries the time of its change, and the game does not notice", () => {
    const r = { ...newRound("a"), strokes: 2 };
    saveRound(r);
    expect(loadRound("a", 9)).toEqual(r);
    expect(readKept().rounds.a.at).toBeGreaterThan(NOW / 2);
    clearRound("a");
    expect(loadRound("a", 9)).toBeNull();
    expect(readKept().rounds.a.value).toBeNull();
    // Nothing is left behind where nothing has been.
    clearRound("z");
    expect(readKept().rounds.z).toBeUndefined();
  });

  it("is found under the old name of the game too", () => {
    disk.set("odpal.round.a", JSON.stringify({ ...newRound("a"), strokes: 2 }));
    expect(readKept().rounds.a).toMatchObject({ at: 0, value: { strokes: 2 } });
  });

  it("comes back the same from the account", () => {
    play();
    const all = readKept();
    disk.clear();
    writeKept(structuredClone(all));
    expect(readKept()).toEqual(all);
    expect(loadSettings()).toMatchObject({ units: "yd", quality: "low" });
    expect(loadOutfit().body).toBe("woman");
  });

  it("knows the settings also when nobody has changed the clothes", () => {
    saveSettings({ ...loadSettings(), units: "yd" });
    expect(readKept().belongings.outfit).toBeUndefined();
    expect(readKept().belongings.settings?.value).toMatchObject({ units: "yd" });
  });

  it("never gets from one player to another, and is there again when the first one comes back", () => {
    play();
    expect(adopt(ANNA)).toBe(true);
    saveOwner({ ...ANNA, nickname: null, at: 1 });
    const annas = readKept();
    expect(adopt(ANNA)).toBe(false);
    expect(readKept()).toEqual(annas);

    expect(adopt(BEN)).toBe(false);
    expect(loadBest()).toEqual({});
    expect(loadHistory()).toEqual([]);
    expect(loadRound("a", 9)).toBeNull();
    expect(loadOutfit().body).toBe("man");
    recordBest("b", 99);

    adopt(ANNA);
    expect(loadBest().b.strokes).toBe(71);
    expect(loadHistory()).toHaveLength(1);
    expect(loadRound("a", 9)?.strokes).toBe(2);
    expect(loadOutfit().body).toBe("woman");
  });

  it("goes into a new account after the old one has been deleted", () => {
    play();
    saveOwner({ ...ANNA, nickname: null, at: 1 });
    markSent(new Set(loadHistory().map((r) => r.id)));
    expect(loadHistory()[0].sent).toBe(true);
    disown("anna");
    expect(loadHistory()[0].sent).toBeUndefined();
    expect(adopt(BEN)).toBe(true);
    expect(loadBest().b.strokes).toBe(71);
  });
});

describe("a player whose account has been deleted elsewhere", () => {
  it("finds everything again in a new one with the same address", () => {
    recordBest("b", 71);
    recordRound("b", [4, 5], [4, 4]);
    markSent(new Set(loadHistory().map((r) => r.id)));
    saveOwner({ ...ANNA, nickname: null, at: 1 });
    expect(adopt({ ...ANNA, id: "anna-2" })).toBe(true);
    expect(loadBest().b.strokes).toBe(71);
    expect(loadHistory()[0].sent).toBeUndefined();
  });
});

describe("a nickname made of the name at Google", () => {
  it("is the first name, as far as it may be one", () => {
    expect(firstName({ given_name: "Jiří", full_name: "Novák Jiří" })).toBe("Jiří");
    expect(firstName({ full_name: "  Jean-Luc Picard", name: "x" })).toBe("Jean-Luc");
    expect(firstName({ name: "J. R. Ewing" })).toBe("J");
    expect(firstName({ name: "Иван Петров" })).toBe("");
    expect(firstName({ full_name: 5 })).toBe("");
    expect(firstName(undefined)).toBe("");
    expect(firstName({ name: "Wolfeschlegelsteinhausen" })).toBe("Wolfeschlegelste");
  });

  it("gets a number when somebody has it already, and never more than 16 characters", () => {
    expect(proposeNickname("Jiří", [])).toBe("Jiří");
    expect(proposeNickname("Jiří", ["jiri", "JIRI 2", "Jiřina"])).toBe("Jiří3");
    const long = proposeNickname("Wolfeschlegelste", ["Wolfeschlegelste"])!;
    expect(long).toBe("Wolfeschlegelst2");
    expect(nicknameTrouble(long)).toBeNull();
    expect(nicknameKey("Žlutý Míček")).toBe("zlutymicek");
  });

  it("is left to the player when the name is not allowed", () => {
    expect(proposeNickname("Kokot", [])).toBeNull();
    expect(proposeNickname("Admin", [])).toBeNull();
    expect(proposeNickname("", [])).toBeNull();
  });
});

describe("the way to the account", () => {
  it("is closed while a hole is being played, and what was on its way is dropped", () => {
    const { signal } = gate;
    gate.lock();
    expect(gate.open).toBe(false);
    expect(signal.aborted).toBe(true);
    gate.unlock();
    expect(gate.open).toBe(true);
    expect(gate.signal.aborted).toBe(false);
  });

  it("lets nothing out, whoever asks", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co/");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "sb_publishable_x");
    vi.resetModules();
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (address: string) => (asked.push(String(address)), new Response("[]", { status: 200, headers: { "content-type": "application/json" } })));
    const { gate } = await import("../src/lib/account/gate.ts");
    const { db } = await import("../src/lib/account/client.ts");
    await db.from("bests").select("course_id");
    expect(asked).toEqual(["https://example.supabase.co/rest/v1/bests?select=course_id"]);
    gate.lock();
    expect((await db.from("bests").select("course_id")).error).toBeTruthy();
    expect((await db.auth.signInWithOtp({ email: "a@example.com" })).error).toBeTruthy();
    expect(asked).toHaveLength(1);
    vi.unstubAllEnvs();
  });

  it("begins with what a link from an e-mail brings", () => {
    const read = (path: string) => readBack(new URL(path, "https://golfingers.app"));
    expect(read("/#token_hash=pkce_abc&type=email")).toEqual({ hash: "pkce_abc" });
    expect(read("/en?code=123")).toEqual({ code: "123" });
    expect(read("/?error=access_denied&error_code=otp_expired&error_description=x")).toEqual({ failed: "otp_expired" });
    expect(read("/?perf")).toBeNull();
    // Somebody has said no at Google.
    expect(read("/?perf=&error=access_denied&error_description=x#error=access_denied&sb=")).toEqual({ failed: "access_denied" });
  });

  it("remembers once which card was in front", () => {
    saveAway("karlstejn");
    expect(takeAway()).toBe("karlstejn");
    expect(takeAway()).toBeNull();
  });
});
